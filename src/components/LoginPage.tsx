import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { Role, UserAccount } from '../types'
import { money } from '../lib/format'
import { buildExpenses, defaultProfile, expenseTotal, netIncome } from '../lib/calc'
import { isValidContact } from '../lib/contact'
import {
  DEMO_ACCOUNTS,
  createUser,
  ensureDemoUsers,
  findUser,
  verifyPassword,
} from '../lib/storage'
import { openScanSession } from '../lib/scanSession'
import {
  completeOauthRole,
  fetchOauthPending,
  fetchOauthProviders,
  oauthStartUrl,
  OAUTH_UNCONFIGURED_NOTICE,
  promoCodeFromSearch,
} from '../lib/promo'
import { AppleIcon, GoogleIcon, QrIcon } from './AuthIcons'
import { CountUp } from './CountUp'
import { PromoPass } from './PromoPass'
import { StoreQrCodes } from './StoreQrCodes'

interface LoginPageProps {
  onEnter: (user: UserAccount) => void
}

type AuthMode = 'idle' | 'login' | 'signup' | 'promo' | 'oauth-role'

const SAMPLE_PROFILE = defaultProfile('owner_driver')
const SAMPLE_MILES = 967
const SAMPLE_GROSS = 3120
const SAMPLE_EXPENSES = buildExpenses(SAMPLE_PROFILE, SAMPLE_MILES, SAMPLE_GROSS, {
  tolls: 86,
  equipmentMode: 'new',
})
const SAMPLE_TRIP_COST = expenseTotal(SAMPLE_EXPENSES)
const SAMPLE_NET = netIncome(SAMPLE_GROSS, SAMPLE_EXPENSES)
const SAMPLE_GALLONS = SAMPLE_MILES / SAMPLE_PROFILE.avgMpg

const SAMPLE_TRIP = {
  lane: 'Chicago, IL → Dallas, TX',
  distance: SAMPLE_MILES,
  fuel: SAMPLE_EXPENSES.dieselCost,
  fuelGallons: Math.round(SAMPLE_GALLONS),
  tolls: SAMPLE_EXPENSES.tolls,
  insurance: SAMPLE_EXPENSES.insurancePerTrip,
  dispatch: SAMPLE_EXPENSES.dispatchAmount,
  eld: SAMPLE_EXPENSES.eldFee,
  truckPayment: SAMPLE_EXPENSES.equipmentCost,
  tripCost: SAMPLE_TRIP_COST,
  gross: SAMPLE_GROSS,
  netEarned: SAMPLE_NET,
}

function formatMiles(value: number) {
  return `${Math.round(value)} mi`
}

function formatGallons(value: number) {
  return `${Math.round(value)} gal`
}

const SIGNUP_ROLES: Array<{ role: Role; title: string; detail: string }> = [
  { role: 'company_driver', title: 'Driver', detail: 'Company Driver, paid per mile' },
  { role: 'owner_driver', title: 'Owner-Driver', detail: 'Run one truck and keep the trip net' },
  { role: 'fleet_owner', title: 'Owner-Operator', detail: 'Fleet Owner with truck and driver tags' },
]

export function LoginPage({ onEnter }: LoginPageProps) {
  const landingPromo = promoCodeFromSearch()
  const oauthStatus = new URLSearchParams(window.location.search).get('oauth')
  const [mode, setMode] = useState<AuthMode>(
    oauthStatus === 'role' ? 'oauth-role' : landingPromo ? 'promo' : oauthStatus ? 'login' : 'idle',
  )
  const [loginStep, setLoginStep] = useState<'contact' | 'password'>('contact')
  const [loginContact, setLoginContact] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [oauthNotice, setOauthNotice] = useState(() => {
    if (oauthStatus === 'unconfigured') return OAUTH_UNCONFIGURED_NOTICE
    if (oauthStatus === 'error') {
      return new URLSearchParams(window.location.search).get('oauth_error') || 'Google or Apple sign-in failed.'
    }
    return ''
  })
  const [oauthProvider, setOauthProvider] = useState('')
  const [oauthEmail, setOauthEmail] = useState('')
  const [oauthRoleError, setOauthRoleError] = useState('')
  const [signupStep, setSignupStep] = useState<1 | 2>(1)
  const [signupRole, setSignupRole] = useState<Role | null>(null)
  const [signupContact, setSignupContact] = useState('')
  const [signupPassword, setSignupPassword] = useState('')
  const [signupError, setSignupError] = useState('')

  const demoUsers = useMemo(() => ensureDemoUsers(), [])

  useEffect(() => {
    if (mode !== 'oauth-role') return
    void fetchOauthPending().then((pending) => {
      if (!pending.ok) {
        setMode('login')
        setOauthNotice(pending.error || 'Start Google or Apple sign-in again.')
        return
      }
      setOauthProvider(pending.provider || '')
      setOauthEmail(pending.email || '')
    })
  }, [mode])

  function openLogin() {
    setMode('login')
    setLoginStep('contact')
    setLoginError('')
    setOauthNotice('')
  }

  function openPromo() {
    setMode('promo')
    setLoginError('')
    setOauthNotice('')
  }

  function continueLogin() {
    if (!isValidContact(loginContact)) {
      setLoginError('Enter an email address or phone number.')
      return
    }
    setLoginError('')
    setLoginStep('password')
  }

  async function continueWithProvider(provider: 'google' | 'apple') {
    const providers = await fetchOauthProviders()
    if ((provider === 'google' && providers.google) || (provider === 'apple' && providers.apple)) {
      window.location.assign(oauthStartUrl(provider, landingPromo))
      return
    }
    setOauthNotice(OAUTH_UNCONFIGURED_NOTICE)
  }

  async function finishOauthRole(role: Role) {
    setOauthRoleError('')
    const completed = await completeOauthRole(role)
    if (!completed.ok || !completed.contact) {
      setOauthRoleError(completed.error || 'Could not finish that sign-in.')
      return
    }
    const existing = findUser(completed.contact)
    const user =
      existing ??
      (await createUser({
        contact: completed.contact,
        password: crypto.randomUUID(),
        role: completed.role || role,
      }))
    onEnter(user)
  }

  function openSignup() {
    setMode('signup')
    setSignupError('')
    if (!signupRole) setSignupStep(1)
  }

  function chooseSignupRole(role: Role) {
    setSignupRole(role)
    setSignupStep(2)
    setSignupError('')
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault()
    if (!isValidContact(loginContact)) {
      setLoginError('Enter an email address or phone number.')
      return
    }
    const login = await openScanSession({ contact: loginContact, password: loginPassword })
    if (!login.ok && login.status !== 0) {
      setLoginError(login.error || 'Incorrect credentials')
      return
    }
    let user = findUser(loginContact)
    if (!user) {
      if (!login.ok) {
        setLoginError('No username found')
        return
      }
      const role =
        login.role === 'company_driver' || login.role === 'owner_driver' || login.role === 'fleet_owner'
          ? login.role
          : 'owner_driver'
      user = await createUser({
        contact: loginContact,
        password: loginPassword,
        role,
      })
    } else if (!(await verifyPassword(user, loginPassword)) && !login.ok) {
      setLoginError('Incorrect credentials')
      return
    }
    onEnter(user)
  }

  function handleDemo(role: Role) {
    const demo = DEMO_ACCOUNTS.find((account) => account.role === role)
    const user = demoUsers.find((account) => account.contact === demo?.contact) ?? findUser(demo?.contact ?? '')
    if (!user) return
    void openScanSession({ contact: user.contact, demo: true }).then(() => onEnter(user))
  }

  async function handleSignup(event: FormEvent) {
    event.preventDefault()
    if (!signupRole) {
      setSignupStep(1)
      return
    }
    if (!isValidContact(signupContact) || signupPassword.length < 4) {
      setSignupError('Enter an email or phone and a password of at least 4 characters.')
      return
    }
    if (findUser(signupContact)) {
      setSignupError('That email or phone already has an account. Log in instead.')
      return
    }
    const created = await openScanSession({
      contact: signupContact,
      password: signupPassword,
      signup: true,
      role: signupRole,
    })
    if (!created.ok) {
      setSignupError(created.error || 'Could not create that account.')
      return
    }
    const user = await createUser({
      contact: signupContact,
      password: signupPassword,
      role: signupRole,
    })
    onEnter(user)
  }

  return (
    <div className="auth-shell">
      <aside className="auth-hero">
        <header className="auth-hero-ribbon">
          <p className="auth-hero-name">MileLedger</p>
          <p className="auth-hero-tagline">Freight Ledger - Know Every Mile</p>
        </header>
        <div className="auth-hero-body">
        <div
          className="auth-hero-photo"
          style={{
            backgroundImage:
              'linear-gradient(180deg, rgba(15,28,46,0.55), rgba(15,28,46,0.78)), url(/hero-road.jpg)',
            backgroundPosition: 'center, center',
            backgroundSize: 'cover, cover',
          }}
        />
        <div className="auth-hero-content">
          <div className="auth-hero-lead">
            <h1 className="auth-hero-headline">Track Your Earnings Easily</h1>
            <p className="net-equation">
              <span className="net-figure">Net Earned</span>
              {' = Gross − (Fuel + Tolls + Insurance + Dispatch + ELD + Truck)'}
            </p>
          </div>

          <section className="trip-summary" aria-label="Trip summary">
            <div>
              <p className="trip-summary-kicker">Trip Summary</p>
              <p className="trip-summary-lane">{SAMPLE_TRIP.lane}</p>
            </div>
            <dl className="trip-summary-metrics mt-4 grid grid-cols-2 gap-3">
              <div>
                <dt>Distance</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.distance} format={formatMiles} />
                </dd>
              </div>
              <div>
                <dt>Fuel</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.fuel} format={money} />
                  <span className="trip-summary-sub">
                    <CountUp value={SAMPLE_TRIP.fuelGallons} format={formatGallons} />
                  </span>
                </dd>
              </div>
              <div>
                <dt>Tolls</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.tolls} format={money} />
                </dd>
              </div>
              <div>
                <dt>Insurance</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.insurance} format={money} />
                </dd>
              </div>
            </dl>
            <div className="trip-summary-net-block">
              <p className="trip-summary-net-label">Net Earned</p>
              <p className="net-figure trip-summary-net">
                <CountUp value={SAMPLE_TRIP.netEarned} format={money} />
              </p>
              <p className="trip-summary-math">
                Gross <CountUp value={SAMPLE_TRIP.gross} format={money} /> − Trip Cost{' '}
                <CountUp value={SAMPLE_TRIP.tripCost} format={money} />
              </p>
            </div>
            <dl className="trip-summary-metrics grid grid-cols-2 gap-3">
              <div>
                <dt>Dispatch</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.dispatch} format={money} />
                </dd>
              </div>
              <div>
                <dt>ELD</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.eld} format={money} />
                </dd>
              </div>
              <div>
                <dt>Truck Payment</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.truckPayment} format={money} />
                </dd>
              </div>
              <div>
                <dt>Trip Cost</dt>
                <dd>
                  <CountUp value={SAMPLE_TRIP.tripCost} format={money} />
                </dd>
              </div>
            </dl>
          </section>
        </div>
        </div>
      </aside>

      <main className={`auth-panel ${mode === 'idle' ? 'auth-panel-collapsed' : ''}`}>
        <div className="auth-panel-inner">
          <div className="auth-stack">
            <button
              type="button"
              className={`btn-block btn-amber w-full ${mode === 'signup' ? 'btn-active' : ''}`}
              aria-pressed={mode === 'signup'}
              onClick={openSignup}
            >
              Sign Up
            </button>
            <div className="auth-login-group">
              <button
                type="button"
                className={`btn-block btn-primary w-full ${mode === 'login' ? 'btn-active' : ''}`}
                aria-pressed={mode === 'login'}
                onClick={openLogin}
              >
                Login
              </button>
            </div>
          </div>

          {mode === 'idle' && <StoreQrCodes />}

          {mode === 'login' && (
            <section className="ledger-card mt-6 p-5 sm:p-6">
              <h2 className="display text-4xl">What&apos;s your phone number or email?</h2>
              <form
                className="mt-5 grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (loginStep === 'contact') continueLogin()
                  else void handleLogin(event)
                }}
              >
                <label className="grid gap-1 text-sm font-semibold">
                  Phone number or email
                  <input
                    className="field"
                    value={loginContact}
                    onChange={(event) => setLoginContact(event.target.value)}
                    placeholder="Enter phone number or email"
                    autoComplete="username"
                  />
                </label>
                {loginStep === 'password' && (
                  <label className="grid gap-1 text-sm font-semibold">
                    Password
                    <input
                      className="field"
                      type="password"
                      value={loginPassword}
                      onChange={(event) => setLoginPassword(event.target.value)}
                      placeholder="Password"
                      autoComplete="current-password"
                      autoFocus
                    />
                  </label>
                )}
                {loginError && <p className="text-sm text-red-700">{loginError}</p>}
                <button type="submit" className="btn-block btn-primary w-full">
                  Continue
                </button>
              </form>
              {loginStep === 'contact' && (
                <>
                  <p className="auth-divider">— or —</p>
                  <div className="grid gap-3">
                    <button
                      type="button"
                      className="auth-method-btn"
                      onClick={() => void continueWithProvider('google')}
                    >
                      <GoogleIcon />
                      Continue with Google
                    </button>
                    <button
                      type="button"
                      className="auth-method-btn"
                      onClick={() => void continueWithProvider('apple')}
                    >
                      <AppleIcon />
                      Continue with Apple
                    </button>
                  </div>
                  {oauthNotice && (
                    <p className="mt-3 text-sm text-[#5d6b7a]" role="status">
                      {oauthNotice}
                    </p>
                  )}
                  <p className="auth-divider">— or —</p>
                  <button type="button" className="auth-method-btn" onClick={openPromo}>
                    <QrIcon />
                    Log in with QR code
                  </button>
                </>
              )}
              <div className="mt-5 grid gap-3">
                {DEMO_ACCOUNTS.map((demo) => (
                  <button
                    key={demo.role}
                    type="button"
                    className="rounded-2xl border border-[#e4d8c4] bg-[#f6f1e7] p-4 text-left"
                    onClick={() => handleDemo(demo.role)}
                  >
                    <p className="display text-2xl">
                      {demo.role === 'company_driver'
                        ? 'Driver'
                        : demo.role === 'owner_driver'
                          ? 'Owner-Driver'
                          : 'Owner-Operator'}
                    </p>
                    <p className="text-sm text-[#5d6b7a]">{demo.contact}</p>
                    <p className="mt-1 text-sm">Quick demo login</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {mode === 'oauth-role' && (
            <section className="ledger-card mt-6 p-5 sm:p-6">
              <h2 className="display text-4xl">
                Choose your MileLedger role to finish signing in with {oauthProvider === 'apple' ? 'Apple' : 'Google'}
              </h2>
              {oauthEmail && <p className="mt-2 text-[#5d6b7a]">{oauthEmail}</p>}
              <div className="mt-5 grid gap-3">
                {SIGNUP_ROLES.map((option) => (
                  <button
                    key={option.role}
                    type="button"
                    className="rounded-2xl border border-[#e4d8c4] bg-white p-4 text-left"
                    onClick={() => void finishOauthRole(option.role)}
                  >
                    <p className="display text-3xl">{option.title}</p>
                    <p className="mt-1 text-sm text-[#5d6b7a]">{option.detail}</p>
                  </button>
                ))}
              </div>
              {oauthRoleError && (
                <p className="mt-3 text-sm text-red-700" role="alert">
                  {oauthRoleError}
                </p>
              )}
            </section>
          )}

          {mode === 'promo' && (
            <PromoPass
              initialCode={landingPromo}
              onEnter={onEnter}
              onCancel={() => {
                setMode('login')
                setLoginStep('contact')
              }}
            />
          )}

          {mode === 'signup' && (
            <section className="ledger-card mt-6 p-5 sm:p-6">
              {signupStep === 1 || !signupRole ? (
                <>
                  <h2 className="signup-heading">Sign Up</h2>
                  <p className="mt-2 text-lg font-semibold">Are you a Driver, an Owner-Driver, or an Owner-Operator?</p>
                  <div className="mt-5 grid gap-3">
                    {SIGNUP_ROLES.map((option) => (
                      <button
                        key={option.role}
                        type="button"
                        className="rounded-2xl border border-[#e4d8c4] bg-white p-4 text-left"
                        onClick={() => chooseSignupRole(option.role)}
                      >
                        <p className="display text-3xl">{option.title}</p>
                        <p className="mt-1 text-sm text-[#5d6b7a]">{option.detail}</p>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <h2 className="signup-heading">Sign Up</h2>
                  <p className="mt-3 text-[#5d6b7a]">
                    $10.00 for 30 days of MileLedger access. Enter your email or phone and a password to continue.
                  </p>
                  <form className="mt-5 grid gap-4" onSubmit={(event) => void handleSignup(event)}>
                    <label className="grid gap-1 text-sm font-semibold">
                      Email / Phone
                      <input
                        className="field"
                        value={signupContact}
                        onChange={(event) => setSignupContact(event.target.value)}
                        placeholder="you@company.com or 312-555-0148"
                        autoComplete="username"
                      />
                    </label>
                    <label className="grid gap-1 text-sm font-semibold">
                      Password
                      <input
                        className="field"
                        type="password"
                        value={signupPassword}
                        onChange={(event) => setSignupPassword(event.target.value)}
                        placeholder="Create a password"
                        autoComplete="new-password"
                      />
                    </label>
                    {signupError && <p className="text-sm text-red-700">{signupError}</p>}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <button type="button" className="btn-block btn-ghost w-full" onClick={() => setSignupStep(1)}>
                        Back
                      </button>
                      <button type="submit" className="btn-block btn-amber w-full">
                        Create account
                      </button>
                    </div>
                  </form>
                </>
              )}
            </section>
          )}

          {mode !== 'idle' && <StoreQrCodes />}
        </div>
      </main>
    </div>
  )
}
