import { useEffect, useRef, useState, type FormEvent } from 'react'
import jsQR from 'jsqr'
import QRCode from 'qrcode'
import type { Role, UserAccount } from '../types'
import { useLanguage } from '../i18n'
import { isValidContact } from '../lib/contact'
import { promoCodeFromText, redeemPromoAccount, samplePromoUrl, validatePromoCode } from '../lib/promo'
import { createUser, findUser } from '../lib/storage'

const FREE_PASS_USED_ERROR =
  'Your account has already used its one-time 30-day free pass. Please subscribe to continue.'

const PROMO_ROLES: Array<{
  role: Role
  title: 'auth.roleDriver' | 'auth.roleOwnerDriver' | 'auth.roleOwnerOperator'
  detail: 'auth.roleDriverDetail' | 'auth.roleOwnerDriverDetail' | 'auth.roleOwnerOperatorDetail'
}> = [
  { role: 'company_driver', title: 'auth.roleDriver', detail: 'auth.roleDriverDetail' },
  { role: 'owner_driver', title: 'auth.roleOwnerDriver', detail: 'auth.roleOwnerDriverDetail' },
  { role: 'fleet_owner', title: 'auth.roleOwnerOperator', detail: 'auth.roleOwnerOperatorDetail' },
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
  const { t, te } = useLanguage()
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
      <p className="paywall-kicker">{t('promo.kicker')}</p>
      <h2 className="display text-4xl">{t('promo.title')}</h2>
      <p className="mt-2 text-[#5d6b7a]">{t('promo.body')}</p>

      {step === 'code' && (
        <div className="mt-5 grid gap-4">
          <label className="grid gap-1 text-sm font-semibold">
            {t('promo.code')}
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
            {busy ? t('promo.checking') : t('auth.continue')}
          </button>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="btn-block btn-ghost w-full" onClick={() => void startCamera()}>
              {t('promo.scanCamera')}
            </button>
            <label className="btn-block btn-ghost w-full cursor-pointer text-center">
              {t('promo.uploadQr')}
              <input
                className="sr-only"
                type="file"
                accept="image/*"
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
            </label>
          </div>
          {cameraOn && (
            <video ref={videoRef} className="promo-camera" muted playsInline aria-label={t('promo.cameraAria')} />
          )}
          <a className="promo-sample" href={samplePromoUrl('FREE30')}>
            {sampleSvg ? (
              <img
                alt={t('promo.sampleAlt')}
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sampleSvg)}`}
              />
            ) : (
              <span className="promo-sample-placeholder" />
            )}
            <span>
              <strong>{t('promo.sampleTitle')}</strong>
              <span>{t('promo.sampleBody')}</span>
            </span>
          </a>
        </div>
      )}

      {step === 'role' && (
        <div className="mt-5 grid gap-3">
          <p className="text-lg font-semibold">{t('auth.roleQuestion')}</p>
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
              <p className="display text-3xl">{t(option.title)}</p>
              <p className="mt-1 text-sm text-[#5d6b7a]">{t(option.detail)}</p>
            </button>
          ))}
        </div>
      )}

      {step === 'account' && role && (
        <form className="mt-5 grid gap-4" onSubmit={(event) => void handleRedeem(event)}>
          <p className="text-sm text-[#5d6b7a]">{t('promo.redeemBody', { code: acceptedCode })}</p>
          <label className="grid gap-1 text-sm font-semibold">
            {t('auth.emailPhone')}
            <input
              className="field"
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              placeholder={t('auth.emailPhonePlaceholder')}
              autoComplete="username"
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            {t('auth.password')}
            <input
              className="field"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t('auth.createPassword')}
              autoComplete="new-password"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="btn-block btn-ghost w-full" onClick={() => setStep('role')}>
              {t('auth.back')}
            </button>
            <button type="submit" className="btn-block btn-amber w-full" disabled={busy}>
              {busy ? t('promo.creating') : t('promo.startPass')}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {te(error)}
        </p>
      )}
      <button type="button" className="mt-4 text-sm font-semibold text-[#5d6b7a]" onClick={onCancel}>
        {t('promo.backToLogin')}
      </button>
    </section>
  )
}
