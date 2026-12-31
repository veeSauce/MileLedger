import { useLanguage } from '../i18n'
import { money } from '../lib/format'

export const DEFAULT_DIESEL_FALLBACK_PRICE = 3.79

export function DieselPriceFallbackNotice({ price = DEFAULT_DIESEL_FALLBACK_PRICE }: { price?: number }) {
  const { t } = useLanguage()

  return (
    <p className="diesel-fallback-notice" role="status">
      {t('diesel.fallbackNotice', { price: money(price) })}
    </p>
  )
}
