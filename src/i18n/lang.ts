export const LANGS = ['en', 'es', 'ru', 'pa'] as const

export type Lang = (typeof LANGS)[number]

export const LANG_STORAGE_KEY = 'toramile_lang'
const LEGACY_LANG_STORAGE_KEY = 'mileledger_lang'

export const LANG_NATIVE_NAMES: Record<Lang, string> = {
  en: 'English',
  es: 'Español',
  ru: 'Русский',
  pa: 'ਪੰਜਾਬੀ',
}

export const LANG_LOCALES: Record<Lang, string> = {
  en: 'en-US',
  es: 'es-US',
  ru: 'ru-RU',
  pa: 'pa-IN',
}

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'en' || value === 'es' || value === 'ru' || value === 'pa'
}

export function readStoredLang(): Lang {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY) || localStorage.getItem(LEGACY_LANG_STORAGE_KEY)
    return isLang(stored) ? stored : 'en'
  } catch {
    return 'en'
  }
}

let currentLang: Lang = typeof localStorage === 'undefined' ? 'en' : readStoredLang()

export function getLang(): Lang {
  return currentLang
}

export function localeFor(lang: Lang = currentLang): string {
  return LANG_LOCALES[lang]
}

export function applyDocumentLang(lang: Lang): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lang
}

export function setLangState(lang: Lang): void {
  currentLang = lang
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang)
  } catch {
    // Language still applies for this session if storage is blocked.
  }
  applyDocumentLang(lang)
}

if (typeof document !== 'undefined') applyDocumentLang(currentLang)
