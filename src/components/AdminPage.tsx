import { useEffect, useMemo, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { useLanguage } from '../i18n'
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
import { AppBanner } from './AppBanner'

const PROMO_CODE = 'FREE30'

function promoLink() {
  const url = new URL('/login', window.location.origin)
  url.searchParams.set('promo', PROMO_CODE)
  return url.toString()
}

function UserTable({ users, empty }: { users: AdminUserRow[]; empty: string }) {
  const { t } = useLanguage()
  if (!users.length) return <p className="text-sm text-[#5d6b7a]">{empty}</p>
  return (
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th>{t('admin.emailPhone')}</th>
            <th>{t('admin.role')}</th>
            <th>{t('admin.started')}</th>
            <th>{t('admin.expires')}</th>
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
  const { t, te } = useLanguage()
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
        <AppBanner />
        <div className="paywall-shell-body">
          <section className="ledger-card paywall-card" aria-labelledby="admin-login-title">
            <p className="paywall-kicker">MileLedger</p>
            <h1 id="admin-login-title" className="display text-4xl">
              {t('admin.signIn')}
            </h1>
            <form className="mt-5 grid gap-4" onSubmit={(event) => void handleLogin(event)}>
              <label className="grid gap-1 text-sm font-semibold">
                {t('admin.username')}
                <input
                  className="field"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                />
              </label>
              <label className="grid gap-1 text-sm font-semibold">
                {t('admin.password')}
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
                  {te(loginError)}
                </p>
              )}
              <button type="submit" className="btn-block btn-primary w-full" disabled={busy}>
                {busy ? t('admin.signingIn') : t('admin.signInBtn')}
              </button>
            </form>
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className="admin-page">
      <AppBanner>
        <p className="app-banner-name">MileLedger</p>
      </AppBanner>
      <div className="admin-shell">
        <header className="admin-header">
          <div>
            <p className="paywall-kicker">{t('admin.kicker')}</p>
            <h1 className="display text-4xl">{t('admin.overview')}</h1>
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
              {t('admin.includeDemo')}
            </label>
            <button type="button" className="btn-block btn-ghost" onClick={() => void handleLogout()}>
              {t('admin.logOut')}
            </button>
          </div>
        </header>

        <section className="admin-grid">
          <article className="ledger-card admin-card">
            <p className="paywall-kicker">{t('admin.usersByRole')}</p>
            <p className="display text-4xl">{stats.roles.total}</p>
            <p className="text-sm text-[#5d6b7a]">{t('admin.totalUsers')}</p>
            <dl className="admin-role-list">
              <div>
                <dt>{t('role.companyDriver')}</dt>
                <dd>{stats.roles.company_driver}</dd>
              </div>
              <div>
                <dt>{t('role.ownerDriver')}</dt>
                <dd>{stats.roles.owner_driver}</dd>
              </div>
              <div>
                <dt>{t('role.fleetOwnerOperator')}</dt>
                <dd>{stats.roles.fleet_owner}</dd>
              </div>
            </dl>
          </article>
          <article className="ledger-card admin-card">
            <p className="paywall-kicker">{t('admin.activeTrials')}</p>
            <p className="display text-4xl">{stats.activeTrials.count}</p>
            <p className="text-sm text-[#5d6b7a]">{t('admin.trialHint')}</p>
          </article>
          <article className="ledger-card admin-card">
            <p className="paywall-kicker">{t('admin.activePaid')}</p>
            <p className="display text-4xl">{stats.activePaid.count}</p>
            <p className="text-sm text-[#5d6b7a]">{t('admin.paidHint')}</p>
          </article>
          <article className="ledger-card admin-card">
            <p className="paywall-kicker">{t('admin.lapsed')}</p>
            <p className="display text-4xl">{stats.lapsedTrials.count}</p>
            <p className="text-sm text-[#5d6b7a]">{t('admin.lapsedHint')}</p>
          </article>
        </section>

        <section className="ledger-card admin-card">
          <h2 className="display text-3xl">{t('admin.activeTrials')}</h2>
          <UserTable users={stats.activeTrials.users} empty={t('admin.noTrials')} />
        </section>

        <section className="ledger-card admin-card">
          <h2 className="display text-3xl">{t('admin.activePaid')}</h2>
          <UserTable users={stats.activePaid.users} empty={t('admin.noPaid')} />
        </section>

        <section className="ledger-card admin-card">
          <h2 className="display text-3xl">{t('admin.lapsed')}</h2>
          <UserTable users={stats.lapsedTrials.users} empty={t('admin.noLapsed')} />
        </section>

        <section className="ledger-card admin-card">
          <h2 className="display text-3xl">{t('admin.qrTitle')}</h2>
          <p className="mt-2 text-[#5d6b7a]">{t('admin.qrBody', { code: PROMO_CODE })}</p>
          <div className="admin-qr">
            {qrSvg ? (
              <img alt={t('admin.qrAlt')} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`} />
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
                {t('admin.downloadPng')}
              </button>
              <button
                type="button"
                className="btn-block btn-ghost"
                disabled={!qrSvg}
                onClick={() => download('mileledger-free30.svg', `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`)}
              >
                {t('admin.downloadSvg')}
              </button>
            </div>
          </div>
        </section>

        <section className="ledger-card admin-card">
          <h2 className="display text-3xl">{t('admin.reminders')}</h2>
          <p className="mt-2 text-[#5d6b7a]">{t('admin.remindersBody')}</p>
          <button type="button" className="btn-block btn-amber mt-4" disabled={busy} onClick={() => void handleReminders()}>
            {busy ? t('admin.running') : t('admin.runReminders')}
          </button>
          {reminder && (
            <p className="mt-3 text-sm" role="status">
              {reminder.ok
                ? t('admin.reminderResult', {
                    dry: reminder.dryRun ? t('admin.dryRun') : '',
                    sent10: reminder.sent10d || 0,
                    sent0: reminder.sent0d || 0,
                    skipped: reminder.skipped || 0,
                    failed: reminder.failed || 0,
                  })
                : te(reminder.error)}
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
