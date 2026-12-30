import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { applyDocumentLang, getLang, isLang, setLangState, type Lang } from './lang.ts'
import { t, te, type MessageKey } from './translate.ts'
import { LanguageContext, type LanguageContextValue } from './useLanguage.ts'

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangStateValue] = useState<Lang>(() => {
    const initial = getLang()
    applyDocumentLang(initial)
    return initial
  })

  const setLang = useCallback((next: Lang) => {
    if (!isLang(next)) return
    setLangState(next)
    setLangStateValue(next)
  }, [])

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      t: (key: MessageKey, vars?: Record<string, string | number>) => t(key, vars),
      te,
    }),
    [lang, setLang],
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
