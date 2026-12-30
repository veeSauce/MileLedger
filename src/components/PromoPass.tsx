import { useEffect, useRef, useState, type FormEvent } from 'react'
import jsQR from 'jsqr'
import QRCode from 'qrcode'
import type { Role, UserAccount } from '../types'
import { isValidContact } from '../lib/contact'
import { promoCodeFromText, redeemPromoAccount, samplePromoUrl, validatePromoCode } from '../lib/promo'
import { createUser, findUser } from '../lib/storage'

const FREE_PASS_USED_ERROR =
  'Your account has already used its one-time 30-day free pass. Please subscribe to continue.'

const PROMO_ROLES: Array<{ role: Role; title: string; detail: string }> = [
  { role: 'company_driver', title: 'Driver', detail: 'Company Driver, paid per mile' },
  { role: 'owner_driver', title: 'Owner-Driver', detail: 'Run one truck and keep the trip net' },
  { role: 'fleet_owner', title: 'Owner-Operator', detail: 'Fleet Owner with truck and driver tags' },
]

interface PromoPassProps {
  initialCode?: string
  onEnter: (user: UserAccount) => void
  onCancel: () => void
}

async function decodeQrFromImageData(image: ImageData): Promise<string> {
  const decoded = jsQR(image.data, image.width, image.height)
  return decoded?.data || ''
}

async function decodeQrFromFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d')
  if (!context) return ''
  context.drawImage(bitmap, 0, 0)
  return decodeQrFromImageData(context.getImageData(0, 0, canvas.width, canvas.height))
}

export function PromoPass({ initialCode = '', onEnter, onCancel }: PromoPassProps) {
  const [step, setStep] = useState<'code' | 'role' | 'account'>('code')
  const [codeInput, setCodeInput] = useState(initialCode)
  const [acceptedCode, setAcceptedCode] = useState('')
  const [role, setRole] = useState<Role | null>(null)
  const [contact, setContact] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sampleSvg, setSampleSvg] = useState('')
  const [cameraOn, setCameraOn] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  useEffect(() => {
    let cancelled = false
    void QRCode.toString(samplePromoUrl('FREE30'), {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f1c2e', light: '#fffdf8' },
    }).then((markup) => {
      if (!cancelled) setSampleSvg(markup)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!initialCode) return
    void acceptCode(initialCode)
    // The landing promo URL should validate once on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode])

  useEffect(() => {
    return () => stopCamera()
  }, [])

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraOn(false)
  }

  async function acceptCode(raw: string) {
    const code = promoCodeFromText(raw)
    if (!code) {
      setError('Enter or scan a promo code.')
      return
    }
    setBusy(true)
    setError('')
    const checked = await validatePromoCode(code)
    setBusy(false)
    if (!checked.ok) {
      setError(checked.error || 'That promo code is not valid.')
      return
    }
    setAcceptedCode(checked.code || code)
    setCodeInput(checked.code || code)
    setStep('role')
    stopCamera()
  }

  async function startCamera() {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      streamRef.current = stream
      setCameraOn(true)
      const video = videoRef.current
      if (video) {
        video.srcObject = stream
        await video.play()
      }
      const canvas = document.createElement('canvas')
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return
        const current = videoRef.current
        if (current.videoWidth) {
          canvas.width = current.videoWidth
          canvas.height = current.videoHeight
          const context = canvas.getContext('2d')
          if (context) {
            context.drawImage(current, 0, 0)
            const text = await decodeQrFromImageData(context.getImageData(0, 0, canvas.width, canvas.height))
            if (text) {
              await acceptCode(text)
              return
            }
          }
        }
        window.setTimeout(() => void tick(), 250)
      }
      void tick()
    } catch {
      setError('Camera access is unavailable. Upload a QR image or enter the promo code.')
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const text = await decodeQrFromFile(file)
      if (!text) {
        setError('That image did not contain a readable promo QR code.')
        setBusy(false)
        return
      }
      setBusy(false)
      await acceptCode(text)
    } catch {
      setBusy(false)
      setError('That QR image could not be read.')
    }
  }

  async function handleRedeem(event: FormEvent) {
    event.preventDefault()
    if (!role) {
      setStep('role')
      return
    }
    if (!isValidContact(contact) || password.length < 4) {
      setError('Enter an email or phone and a password of at least 4 characters.')
      return
    }
    setBusy(true)
    setError('')
    const redeemed = await redeemPromoAccount({ code: acceptedCode, contact, password, role })
    if (!redeemed.ok) {
      setBusy(false)
      setError(redeemed.error || FREE_PASS_USED_ERROR)
      return
    }
    const existing = findUser(contact)
    const user =
      existing ??
      (await createUser({
        contact,
        password,
        role: redeemed.role || role,
      }))
    setBusy(false)
    onEnter(user)
  }

  return (
    <section className="ledger-card mt-6 p-5 sm:p-6">
      <p className="paywall-kicker">30-Day Free Pass</p>
      <h2 className="display text-4xl">Promo QR code</h2>
      <p className="mt-2 text-[#5d6b7a]">
        Scan or enter a MileLedger promo code to sign up or log in with 30 days of free access. Each account can use this pass once.
      </p>

      {step === 'code' && (
        <div className="mt-5 grid gap-4">
          <label className="grid gap-1 text-sm font-semibold">
            Promo code
            <input
              className="field"
              value={codeInput}
              onChange={(event) => setCodeInput(event.target.value)}
              placeholder="FREE30"
              autoComplete="off"
            />
          </label>
          <button
            type="button"
            className="btn-block btn-primary w-full"
            disabled={busy}
            onClick={() => void acceptCode(codeInput)}
          >
            {busy ? 'Checking…' : 'Continue'}
          </button>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="btn-block btn-ghost w-full" onClick={() => void startCamera()}>
              Scan with camera
            </button>
            <label className="btn-block btn-ghost w-full cursor-pointer text-center">
              Upload QR image
              <input
                className="sr-only"
                type="file"
                accept="image/*"
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
            </label>
          </div>
          {cameraOn && (
            <video ref={videoRef} className="promo-camera" muted playsInline aria-label="Promo QR camera preview" />
          )}
          <a className="promo-sample" href={samplePromoUrl('FREE30')}>
            {sampleSvg ? (
              <img
                alt="Sample FREE30 promo QR code"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sampleSvg)}`}
              />
            ) : (
              <span className="promo-sample-placeholder" />
            )}
            <span>
              <strong>Sample FREE30 QR</strong>
              <span>Open this sample promo link to test the 30-day free pass.</span>
            </span>
          </a>
        </div>
      )}

      {step === 'role' && (
        <div className="mt-5 grid gap-3">
          <p className="text-lg font-semibold">Are you a Driver, an Owner-Driver, or an Owner-Operator?</p>
          {PROMO_ROLES.map((option) => (
            <button
              key={option.role}
              type="button"
              className="rounded-2xl border border-[#e4d8c4] bg-white p-4 text-left"
              onClick={() => {
                setRole(option.role)
                setStep('account')
                setError('')
              }}
            >
              <p className="display text-3xl">{option.title}</p>
              <p className="mt-1 text-sm text-[#5d6b7a]">{option.detail}</p>
            </button>
          ))}
        </div>
      )}

      {step === 'account' && role && (
        <form className="mt-5 grid gap-4" onSubmit={(event) => void handleRedeem(event)}>
          <p className="text-sm text-[#5d6b7a]">
            Promo {acceptedCode} starts 30 days of free access. Sign up or log in with this email or phone. Each account
            can redeem the free pass once.
          </p>
          <label className="grid gap-1 text-sm font-semibold">
            Email / Phone
            <input
              className="field"
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              placeholder="you@company.com or 312-555-0148"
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
              placeholder="Create a password"
              autoComplete="new-password"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="btn-block btn-ghost w-full" onClick={() => setStep('role')}>
              Back
            </button>
            <button type="submit" className="btn-block btn-amber w-full" disabled={busy}>
              {busy ? 'Creating account…' : 'Start 30-day free pass'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="mt-4 text-sm font-semibold text-[#5d6b7a]" onClick={onCancel}>
        Back to Login
      </button>
    </section>
  )
}
