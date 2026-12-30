import { LANGS, LANG_NATIVE_NAMES, isLang } from '../i18n/lang'
import { useLanguage } from '../i18n'

export function LanguagePicker({ tone = 'banner' }: { tone?: 'banner' | 'light' }) {
  const { lang, setLang, t } = useLanguage()

  return (
    <label className={`lang-picker lang-picker-${tone}`}>
      <span className="sr-only">{t('lang.label')}</span>
      <select
        className="lang-picker-select"
        aria-label={t('lang.label')}
        value={lang}
        onChange={(event) => {
          const next = event.target.value
          if (isLang(next)) setLang(next)
        }}
      >
        {LANGS.map((code) => (
          <option key={code} value={code}>
            {LANG_NATIVE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  )
}
