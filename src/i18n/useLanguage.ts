import { createContext, useContext } from 'react'
import { getLang, setLangState, type Lang } from './lang.ts'
import { t, te, type MessageKey } from './translate.ts'

export interface LanguageContextValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: typeof t
  te: typeof te
}

export const LanguageContext = createContext<LanguageContextValue | null>(null)

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext)
  if (!value) {
    return {
      lang: getLang(),
      setLang: setLangState,
      t: (key: MessageKey, vars?: Record<string, string | number>) => t(key, vars),
      te,
    }
  }
  return value
}
