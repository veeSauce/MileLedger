import { useState } from 'react'
import type { UserAccount } from '../types'
import { formatAccessDate, startCheckout, type AccessState } from '../lib/billing'

interface PaywallProps {
  user: UserAccount
  access: AccessState | null
  notice?: string
  onLogout: () => void
}

export function Paywall({ user, access, notice, onLogout }: PaywallProps) {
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
      <section className="ledger-card paywall-card" aria-labelledby="paywall-title">
        <p className="paywall-kicker">MileLedger</p>
        <h1 id="paywall-title" className="display text-4xl">
          MileLedger 30-Day Access ($10)
        </h1>
        <p className="mt-3 text-base">
          $10.00 for 30 days of MileLedger access. This is a one-time payment, with no auto-renewal.
        </p>
        {expired && access?.accessExpiresAt && (
          <p className="mt-3 text-sm font-semibold text-[#9a3412]">
            Your 30-day access expired on {formatAccessDate(access.accessExpiresAt)}. All your saved trips and defaults are safely preserved — pay $10 to renew for 30 days.
          </p>
        )}
        {access?.promoRedeemed && !access.hasActiveAccess && (
          <p className="mt-3 text-sm text-[#5d6b7a]">
            Your account has already used its one-time 30-day free pass. Please subscribe to continue.
          </p>
        )}
        {notice && <p className="mt-3 text-sm text-[#5d6b7a]">{notice}</p>}
        {error && (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
        <p className="mt-3 text-sm text-[#5d6b7a]">{user.contact}</p>
        <div className="mt-5 grid gap-3">
          <button type="button" className="btn-block btn-amber w-full" onClick={() => void pay()} disabled={busy}>
            {busy ? 'Opening Stripe…' : 'Pay $10 with Stripe'}
          </button>
          <button type="button" className="btn-block btn-ghost w-full" onClick={onLogout}>
            Log Out
          </button>
        </div>
      </section>
    </div>
  )
}
