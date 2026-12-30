import { useState } from 'react'
import type { UserAccount } from '../types'
import { useLanguage } from '../i18n'
import { formatAccessDate, startCheckout, type AccessState } from '../lib/billing'
import { AppBanner } from './AppBanner'

interface PaywallProps {
  user: UserAccount
  access: AccessState | null
  notice?: string
  onLogout: () => void
}

export function Paywall({ user, access, notice, onLogout }: PaywallProps) {
  const { t, te } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const expired = Boolean(access?.paidAt && access.accessExpiresAt && !access.hasActiveAccess)

  async function pay() {
    setBusy(true)
    setError('')
    const started = await startCheckout()
    if (started.url) {
      window.location.assign(started.url)
      return
    }
    setError(started.error || 'Could not start Stripe checkout.')
    setBusy(false)
  }

  return (
    <div className="paywall-shell">
      <AppBanner />
      <div className="paywall-shell-body">
        <section className="ledger-card paywall-card" aria-labelledby="paywall-title">
          <p className="paywall-kicker">MileLedger</p>
          <h1 id="paywall-title" className="display text-4xl">
            {t('paywall.title')}
          </h1>
          <p className="mt-3 text-base">{t('paywall.body')}</p>
          {expired && access?.accessExpiresAt && (
            <p className="mt-3 text-sm font-semibold text-[#9a3412]">
              {t('paywall.expired', { date: formatAccessDate(access.accessExpiresAt) })}
            </p>
          )}
          {access?.promoRedeemed && !access.hasActiveAccess && (
            <p className="mt-3 text-sm text-[#5d6b7a]">{t('paywall.freePassUsed')}</p>
          )}
          {notice && <p className="mt-3 text-sm text-[#5d6b7a]">{te(notice)}</p>}
          {error && (
            <p className="mt-3 text-sm text-red-700" role="alert">
              {te(error)}
            </p>
          )}
          <p className="mt-3 text-sm text-[#5d6b7a]">{user.contact}</p>
          <div className="mt-5 grid gap-3">
            <button type="button" className="btn-block btn-amber w-full" onClick={() => void pay()} disabled={busy}>
              {busy ? t('paywall.openingStripe') : t('paywall.payStripe')}
            </button>
            <button type="button" className="btn-block btn-ghost w-full" onClick={onLogout}>
              {t('paywall.logOut')}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
