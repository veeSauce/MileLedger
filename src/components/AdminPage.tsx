import { useEffect, useMemo, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import {
  adminLogin,
  adminLogout,
  fetchAdminStats,
  formatAdminDate,
  roleLabel,
  runExpiryReminders,
  type AdminStats,
  type AdminUserRow,
  type ReminderSummary,
} from '../lib/admin'

const PROMO_CODE = 'FREE30'

function promoLink() {
  const url = new URL('/login', window.location.origin)
  url.searchParams.set('promo', PROMO_CODE)
  return url.toString()
}

function UserTable({ users, empty }: { users: AdminUserRow[]; empty: string }) {
  if (!users.length) return <p className="text-sm text-[#5d6b7a]">{empty}</p>
  return (
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Email / phone</th>
            <th>Role</th>
            <th>Started</th>
            <th>Expires</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id || user.contact}>
              <td>{user.contact}</td>
              <td>{roleLabel(user.role)}</td>
              <td>{formatAdminDate(user.trialStartedAt || user.paidAt)}</td>
              <td>{formatAdminDate(user.accessExpiresAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function AdminPage() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [busy, setBusy] = useState(false)
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [includeDemo, setIncludeDemo] = useState(false)
  const [qrSvg, setQrSvg] = useState('')
  const [qrPng, setQrPng] = useState('')
  const [reminder, setReminder] = useState<ReminderSummary | null>(null)
  const link = useMemo(() => promoLink(), [])

  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    const previousTitle = document.title
    document.title = 'MileLedger'
    return () => {
      meta.remove()
      document.title = previousTitle
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void fetchAdminStats(false).then((result) => {
      if (!cancelled && result.ok && result.stats) setStats(result.stats)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!stats) return
    let cancelled = false
    void Promise.all([
      QRCode.toString(link, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f1c2e', light: '#fffdf8' },
      }),
      QRCode.toDataURL(link, { margin: 1, errorCorrectionLevel: 'M', width: 512 }),
    ]).then(([svg, png]) => {
      if (cancelled) return
      setQrSvg(svg)
      setQrPng(png)
    })
    return () => {
      cancelled = true
    }
  }, [stats, link])

  async function refresh(nextIncludeDemo = includeDemo) {
    const result = await fetchAdminStats(nextIncludeDemo)
    if (result.ok && result.stats) setStats(result.stats)
    else {
      setStats(null)
      setLoginError(result.error || 'Admin login required.')
    }
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setLoginError('')
    const result = await adminLogin(username, password)
    setBusy(false)
    if (!result.ok) {
      setLoginError(result.error || 'Incorrect admin credentials')
      return
    }
    setPassword('')
    await refresh(includeDemo)
  }

  async function handleLogout() {
    await adminLogout()
    setStats(null)
    setReminder(null)
  }

  async function handleReminders() {
    setBusy(true)
    const summary = await runExpiryReminders()
    setBusy(false)
    setReminder(summary)
  }

  function download(filename: string, href: string) {
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.download = filename
    anchor.click()
  }

  if (!stats) {
    return (
      <div className="paywall-shell">
        <section className="ledger-card paywall-card" aria-labelledby="admin-login-title">
          <p className="paywall-kicker">MileLedger</p>
          <h1 id="admin-login-title" className="display text-4xl">
            Admin sign in
          </h1>
          <form className="mt-5 grid gap-4" onSubmit={(event) => void handleLogin(event)}>
            <label className="grid gap-1 text-sm font-semibold">
              Username
              <input
                className="field"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Password
              <input
                className="field"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
              />
            </label>
            {loginError && (
              <p className="text-sm text-red-700" role="alert">
                {loginError}
              </p>
            )}
            <button type="submit" className="btn-block btn-primary w-full" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </section>
      </div>
    )
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div>
          <p className="paywall-kicker">MileLedger admin</p>
          <h1 className="display text-4xl">Account overview</h1>
        </div>
        <div className="admin-header-actions">
          <label className="admin-toggle">
            <input
              type="checkbox"
              checked={includeDemo}
              onChange={(event) => {
                const next = event.target.checked
                setIncludeDemo(next)
                void refresh(next)
              }}
            />
            Include demo accounts
          </label>
          <button type="button" className="btn-block btn-ghost" onClick={() => void handleLogout()}>
            Log out
          </button>
        </div>
      </header>

      <section className="admin-grid">
        <article className="ledger-card admin-card">
          <p className="paywall-kicker">Users by role</p>
          <p className="display text-4xl">{stats.roles.total}</p>
          <p className="text-sm text-[#5d6b7a]">Total users</p>
          <dl className="admin-role-list">
            <div>
              <dt>Company Driver</dt>
              <dd>{stats.roles.company_driver}</dd>
            </div>
            <div>
              <dt>Owner-Driver</dt>
              <dd>{stats.roles.owner_driver}</dd>
            </div>
            <div>
              <dt>Fleet Owner / Owner-Operator</dt>
              <dd>{stats.roles.fleet_owner}</dd>
            </div>
          </dl>
        </article>
        <article className="ledger-card admin-card">
          <p className="paywall-kicker">Active trial users</p>
          <p className="display text-4xl">{stats.activeTrials.count}</p>
          <p className="text-sm text-[#5d6b7a]">On a 30-day free promo / QR pass</p>
        </article>
        <article className="ledger-card admin-card">
          <p className="paywall-kicker">Active paid subscribers</p>
          <p className="display text-4xl">{stats.activePaid.count}</p>
          <p className="text-sm text-[#5d6b7a]">$10 / 30-day subscription</p>
        </article>
        <article className="ledger-card admin-card">
          <p className="paywall-kicker">Did not subscribe past trial</p>
          <p className="display text-4xl">{stats.lapsedTrials.count}</p>
          <p className="text-sm text-[#5d6b7a]">Trial expired and never paid</p>
        </article>
      </section>

      <section className="ledger-card admin-card">
        <h2 className="display text-3xl">Active trial users</h2>
        <UserTable users={stats.activeTrials.users} empty="No accounts are currently on a free pass." />
      </section>

      <section className="ledger-card admin-card">
        <h2 className="display text-3xl">Active paid subscribers</h2>
        <UserTable users={stats.activePaid.users} empty="No active paid subscribers yet." />
      </section>

      <section className="ledger-card admin-card">
        <h2 className="display text-3xl">Did not subscribe past trial</h2>
        <UserTable users={stats.lapsedTrials.users} empty="No expired trials without a later subscription." />
      </section>

      <section className="ledger-card admin-card">
        <h2 className="display text-3xl">30-day free pass QR code</h2>
        <p className="mt-2 text-[#5d6b7a]">
          Scanning this code opens the login page with promo {PROMO_CODE}. Each account can redeem the free pass once.
        </p>
        <div className="admin-qr">
          {qrSvg ? (
            <img alt="30-day free pass QR code" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`} />
          ) : (
            <span className="promo-sample-placeholder" />
          )}
          <div className="grid gap-3">
            <p className="break-all text-sm">{link}</p>
            <button
              type="button"
              className="btn-block btn-primary"
              disabled={!qrPng}
              onClick={() => download('mileledger-free30.png', qrPng)}
            >
              Download PNG
            </button>
            <button
              type="button"
              className="btn-block btn-ghost"
              disabled={!qrSvg}
              onClick={() => download('mileledger-free30.svg', `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`)}
            >
              Download SVG
            </button>
          </div>
        </div>
      </section>

      <section className="ledger-card admin-card">
        <h2 className="display text-3xl">Expiry reminders</h2>
        <p className="mt-2 text-[#5d6b7a]">
          Send the 10-day warning and expiration-day renewal emails now. The daily cron also runs this check.
        </p>
        <button type="button" className="btn-block btn-amber mt-4" disabled={busy} onClick={() => void handleReminders()}>
          {busy ? 'Running…' : 'Run Expiry Reminder Check'}
        </button>
        {reminder && (
          <p className="mt-3 text-sm" role="status">
            {reminder.ok
              ? `${reminder.dryRun ? 'Dry run: ' : ''}${reminder.sent10d || 0} ten-day emails, ${reminder.sent0d || 0} expiration-day emails, ${reminder.skipped || 0} skipped, ${reminder.failed || 0} failed.`
              : reminder.error}
          </p>
        )}
      </section>
    </div>
  )
}
