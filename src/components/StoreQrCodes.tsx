import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { useLanguage } from '../i18n'
import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../lib/storeLinks'

function AppleLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="store-badge-logo store-badge-logo-apple">
      <path
        fill="currentColor"
        d="M16.4 12.7c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.2-2.8.9-3.5.9s-1.8-.8-3-.8c-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7 2-1.1 2.8-2.2c.9-1.3 1.2-2.5 1.2-2.6-.1 0-2.4-.9-2.4-3.9zM14.7 6.3c.6-.8 1.1-1.9.9-3-1 .1-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.2-.6 2.9-1.4z"
      />
    </svg>
  )
}

function GooglePlayLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="store-badge-logo store-badge-logo-play">
      <path fill="#4285F4" d="M2.15 1.55C1.52 2.18 1.2 3.12 1.2 4.28v15.44c0 1.16.32 2.1.95 2.73L13.55 12 2.15 1.55z" />
      <path fill="#34A853" d="M13.55 12 2.15 1.55c.52-.5 1.34-.52 2.28-.02l13.22 7.52L13.55 12z" />
      <path fill="#FBBC05" d="M17.72 8.38 13.55 12l4.17 3.62 4.78-2.72c1.34-.76 1.34-2.04 0-2.8l-4.78-2.72z" />
      <path fill="#EA4335" d="M13.55 12 17.72 15.62 4.43 23.22c-.94.5-1.76.48-2.28-.02L13.55 12z" />
    </svg>
  )
}

function StoreBadge({ store }: { store: 'apple' | 'play' }) {
  const { t } = useLanguage()
  const apple = store === 'apple'
  return (
    <span className="store-badge">
      {apple ? <AppleLogo /> : <GooglePlayLogo />}
      <span className="store-badge-copy">
        <span className="store-badge-kicker">{apple ? t('store.downloadOnThe') : t('store.getItOn')}</span>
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
