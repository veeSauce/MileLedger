import { useEffect, useId, useState } from 'react'
import QRCode from 'qrcode'
import { useLanguage } from '../i18n'
import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../lib/storeLinks'

function AppleLogo() {
  return (
    <svg
      viewBox="10.55 8.45 18.55 24.35"
      aria-hidden="true"
      className="store-badge-logo store-badge-logo-apple"
    >
      <path
        fill="#ffffff"
        d="M24.76888,20.30068a4.94881,4.94881,0,0,1,2.35656-4.15206,5.06566,5.06566,0,0,0-3.99116-2.15768c-1.67924-.17626-3.30719,1.00483-4.1629,1.00483-.87227,0-2.18977-.98733-3.6085-.95814a5.31529,5.31529,0,0,0-4.47292,2.72787c-1.934,3.34842-.49141,8.26947,1.3612,10.97608.9269,1.32535,2.01018,2.8058,3.42763,2.7533,1.38706-.05753,1.9051-.88448,3.5794-.88448,1.65876,0,2.14479.88448,3.591.8511,1.48838-.02416,2.42613-1.33124,3.32051-2.66914a10.962,10.962,0,0,0,1.51842-3.09251A4.78205,4.78205,0,0,1,24.76888,20.30068Z"
      />
      <path
        fill="#ffffff"
        d="M22.03725,12.21089a4.87248,4.87248,0,0,0,1.11452-3.49062,4.95746,4.95746,0,0,0-3.20758,1.65961,4.63634,4.63634,0,0,0-1.14371,3.36139A4.09905,4.09905,0,0,0,22.03725,12.21089Z"
      />
    </svg>
  )
}

function GooglePlayLogo() {
  const uid = useId().replace(/:/g, '')
  const blue = `${uid}-play-blue`
  const green = `${uid}-play-green`
  const gold = `${uid}-play-gold`
  const red = `${uid}-play-red`

  return (
    <svg
      viewBox="12.7 9.35 31.9 34.7"
      aria-hidden="true"
      className="store-badge-logo store-badge-logo-play"
    >
      <defs>
        <linearGradient id={blue} x1="13.3" y1="12.4" x2="28.1" y2="41" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00D2FF" />
          <stop offset="1" stopColor="#4285F4" />
        </linearGradient>
        <linearGradient id={green} x1="13.4" y1="26.7" x2="35.1" y2="12.1" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00F076" />
          <stop offset="1" stopColor="#34A853" />
        </linearGradient>
        <linearGradient id={gold} x1="27.3" y1="19.3" x2="44" y2="30.7" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFBC00" />
          <stop offset="1" stopColor="#FBBC05" />
        </linearGradient>
        <linearGradient id={red} x1="13.4" y1="25.9" x2="33.1" y2="43.8" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF3A44" />
          <stop offset="1" stopColor="#EA4335" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${blue})`}
        d="m13.426 12.37c-0.08533 0.31466-0.13018 0.64425-0.13018 0.98651v26.623c0 0.34162 0.04432 0.67233 0.13072 0.98587l14.684-14.681-14.684-13.914"
      />
      <path
        fill={`url(#${green})`}
        d="m27.727 26.668 7.3473-7.3451-15.96-9.2534c-0.58012-0.34746-1.2572-0.54799-1.9817-0.54799-1.7734 0-3.2697 1.2068-3.7051 2.8447-5.34e-4 0.0016-5.34e-4 0.0027-5.34e-4 0.0041l14.3 14.298"
      />
      <path
        fill={`url(#${gold})`}
        d="m41.983 23.334-0.0136-0.0093-6.8982-3.999-7.7717 6.9156 7.7987 7.7977 6.8618-3.9592c1.203-0.64945 2.0197-1.9177 2.0197-3.3802 0-1.452-0.80571-2.7139-1.9968-3.3655"
      />
      <path
        fill={`url(#${red})`}
        d="m27.622 25.899-14.194 15.066c5.34e-4 0.0031 0.0016 0.0057 0.0021 0.0089 0.43532 1.636 1.9296 2.8406 3.703 2.8406 0.70892 0 1.3745-0.19166 1.9453-0.52812l0.04533-0.02656 15.978-9.22-7.479-8.141"
      />
    </svg>
  )
}

function StoreBadge({ store }: { store: 'apple' | 'play' }) {
  const { t } = useLanguage()
  const apple = store === 'apple'
  return (
    <span className={`store-badge store-badge-${apple ? 'apple' : 'play'}`}>
      {apple ? <AppleLogo /> : <GooglePlayLogo />}
      <span className="store-badge-copy">
        <span className={`store-badge-kicker${apple ? '' : ' store-badge-kicker-play'}`}>
          {apple ? t('store.downloadOnThe') : t('store.getItOn')}
        </span>
        <span className="store-badge-name">{apple ? t('store.appStore') : t('store.googlePlay')}</span>
      </span>
    </span>
  )
}

function StoreQrCard({ label, url, store }: { label: string; url: string; store: 'apple' | 'play' }) {
  const { t } = useLanguage()
  const [svg, setSvg] = useState('')

  useEffect(() => {
    let cancelled = false
    void QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f1c2e', light: '#fffdf8' },
    }).then((markup) => {
      if (!cancelled) setSvg(markup)
    })
    return () => {
      cancelled = true
    }
  }, [url])

  return (
    <a
      className="store-qr-card"
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={store === 'apple' ? t('store.ariaAppStore') : t('store.ariaGooglePlay')}
    >
      <StoreBadge store={store} />
      {svg ? (
        <img
          className="store-qr-svg"
          alt={t('store.qrAlt', { store: label })}
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
        />
      ) : (
        <span className="store-qr-svg" aria-hidden="true" />
      )}
    </a>
  )
}

export function StoreQrCodes() {
  const { t } = useLanguage()
  return (
    <div className="store-qr-block">
      <div className="store-qr-row">
        <StoreQrCard label={t('store.appStore')} url={APP_STORE_URL} store="apple" />
        <StoreQrCard label={t('store.googlePlay')} url={GOOGLE_PLAY_URL} store="play" />
      </div>
      <p className="store-qr-caption">{t('store.caption')}</p>
    </div>
  )
}
