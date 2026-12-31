import { useEffect, useLayoutEffect, useState } from 'react'
import type { UserAccount } from './types'
import { AppBanner } from './components/AppBanner'
import { Dashboard } from './components/Dashboard'
import { LoginPage } from './components/LoginPage'
import { Paywall } from './components/Paywall'
import { useLanguage } from './i18n'
import { hydrateAccountLedger } from './lib/accountData'
import {
  allowSessionRestore,
  beginSessionRestore,
  completeClientLogout,
  currentAuthGeneration,
  requestServerLogout,
  sessionRestoreBlocked,
  sessionRestoreIsCurrent,
} from './lib/authSession'
import { fetchAccess, verifyCheckout, type AccessState } from './lib/billing'
import { promoCodeFromSearch, redeemPromoForSession } from './lib/promo'
import { closeScanSession, openScanSession } from './lib/scanSession'
import { createUser, ensureDemoUsers, findUser, getSession, getUsers, setSession } from './lib/storage'

function jumpToTop() {
  const html = document.documentElement
  const previous = html.style.scrollBehavior
  html.style.scrollBehavior = 'auto'
  window.scrollTo(0, 0)
  html.style.scrollBehavior = previous
}

function readInitialSession(): { user: UserAccount | null } {
  ensureDemoUsers()
  if (sessionRestoreBlocked()) {
    setSession(null)
    return { user: null }
  }
  const session = getSession()
  if (!session) return { user: null }
  const found = getUsers().find((account) => account.id === session.userId) ?? null
  return { user: found }
}

function checkoutParams() {
  const params = new URLSearchParams(window.location.search)
  return {
    status: params.get('checkout'),
    sessionId: params.get('session_id'),
  }
}

function clearCheckoutParams() {
  const url = new URL(window.location.href)
  url.searchParams.delete('checkout')
  url.searchParams.delete('session_id')
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

export default function App() {
  const { t, te } = useLanguage()
  const initial = readInitialSession()
  const [user, setUser] = useState<UserAccount | null>(initial.user)
  const [access, setAccess] = useState<AccessState | null>(null)
  const [accessReady, setAccessReady] = useState(!initial.user)
  const [paywallNotice, setPaywallNotice] = useState('')
  const [ledgerReady, setLedgerReady] = useState(!initial.user)

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  }, [])

  useEffect(() => {
    if (user) return
    const oauth = new URLSearchParams(window.location.search).get('oauth')
    if (oauth === 'role') return
    if (sessionRestoreBlocked()) {
      void requestServerLogout()
      return
    }
    const restore = beginSessionRestore()
    let cancelled = false
    void fetchAccess({ signal: restore.signal }).then(async (current) => {
      if (cancelled || !sessionRestoreIsCurrent(restore.generation) || !current?.contact) return
      const existing = findUser(current.contact)
      if (existing) {
        enter(existing, restore.generation)
        return
      }
      const nextRole =
        current.role === 'company_driver' || current.role === 'owner_driver' || current.role === 'fleet_owner'
          ? current.role
          : 'owner_driver'
      const created = await createUser({
        contact: current.contact,
        password: crypto.randomUUID(),
        role: nextRole,
      })
      if (!cancelled) enter(created, restore.generation)
    })
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    if (!user?.demo) return
    const generation = currentAuthGeneration()
    void openScanSession({ contact: user.contact, demo: true }).then(() => {
      if (!sessionRestoreIsCurrent(generation) || sessionRestoreBlocked()) {
        void requestServerLogout()
      }
    })
  }, [user])

  useEffect(() => {
    if (!user) {
      setAccess(null)
      setAccessReady(true)
      return
    }
    let cancelled = false
    const restore = beginSessionRestore()
    setAccessReady(false)
    void (async () => {
      const checkout = checkoutParams()
      if (checkout.status === 'canceled') {
        setPaywallNotice('paywall.checkoutCanceled')
        clearCheckoutParams()
      }
      if (checkout.status === 'success' && checkout.sessionId) {
        const verified = await verifyCheckout(checkout.sessionId)
        if (!cancelled && sessionRestoreIsCurrent(restore.generation)) {
          if (verified.ok) setAccess(verified)
          else setPaywallNotice(verified.error || 'error.stripeVerify')
          clearCheckoutParams()
        }
      }
      const promo = promoCodeFromSearch()
      if (promo && !user.demo) {
        const redeemed = await redeemPromoForSession(promo)
        if (!cancelled && sessionRestoreIsCurrent(restore.generation) && !redeemed.ok && redeemed.error) {
          setPaywallNotice(redeemed.error)
        }
      }
      const current = await fetchAccess({ signal: restore.signal })
      if (cancelled || !sessionRestoreIsCurrent(restore.generation)) return
      if (current) {
        setAccess(current)
        if (!current.demo && !current.hasActiveAccess && !current.paidAt && !promo) {
          setPaywallNotice('paywall.accountReady')
        }
      }
      else if (user.demo) {
        setAccess({
          id: user.id,
          contact: user.contact,
          hasActiveAccess: true,
          paidAt: null,
          accessExpiresAt: null,
          demo: true,
        })
      }
      setAccessReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    if (!user || !accessReady) {
      setLedgerReady(!user)
      return
    }
    if (!user.demo && !access?.hasActiveAccess) {
      setLedgerReady(true)
      return
    }
    let cancelled = false
    const restore = beginSessionRestore()
    setLedgerReady(false)
    void hydrateAccountLedger(user, user.role, { signal: restore.signal }).finally(() => {
      if (!cancelled && sessionRestoreIsCurrent(restore.generation)) setLedgerReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [user, access, accessReady])

  useLayoutEffect(() => {
    jumpToTop()
  }, [user])

  function enter(nextUser: UserAccount, restoreGeneration?: number) {
    if (restoreGeneration != null && !sessionRestoreIsCurrent(restoreGeneration)) return
    allowSessionRestore()
    jumpToTop()
    setUser(nextUser)
    setSession({ userId: nextUser.id, role: nextUser.role })
    setPaywallNotice('')
    const url = new URL(window.location.href)
    url.searchParams.delete('promo')
    url.searchParams.delete('oauth')
    url.searchParams.delete('oauth_error')
    url.searchParams.delete('provider')
    if (url.pathname === '/login' || url.pathname === '/login/') url.pathname = '/'
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }

  function logout() {
    completeClientLogout()
    setUser(null)
    setAccess(null)
    setAccessReady(true)
    setLedgerReady(true)
    setPaywallNotice('')
    jumpToTop()
    void closeScanSession()
  }

  if (!user) return <LoginPage onEnter={enter} />
  if (!accessReady) {
    return (
      <div className="paywall-shell">
        <AppBanner />
        <div className="paywall-shell-body">
          <p className="text-sm text-[#5d6b7a]">{t('auth.checkingAccess')}</p>
        </div>
      </div>
    )
  }
  if (!user.demo && !access?.hasActiveAccess) {
    return (
      <Paywall
        user={user}
        access={access}
        notice={te(paywallNotice)}
        onLogout={logout}
      />
    )
  }
  if (!ledgerReady) {
    return (
      <div className="paywall-shell">
        <AppBanner />
        <div className="paywall-shell-body">
          <p className="text-sm text-[#5d6b7a]">{t('auth.loadingLedger')}</p>
        </div>
      </div>
    )
  }
  return <Dashboard user={user} role={user.role} access={access} onLogout={logout} />
}
