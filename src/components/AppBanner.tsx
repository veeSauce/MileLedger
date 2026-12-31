import type { ReactNode } from 'react'
import { LanguagePicker } from './LanguagePicker'

export function AppBanner({
  children,
  tone = 'dark',
}: {
  children?: ReactNode
  tone?: 'dark' | 'light'
}) {
  return (
    <header className={`app-banner app-banner-${tone}`}>
      <div className="banner-brand">
        <div className="app-banner-copy">{children ?? <p className="app-banner-name">ToraMile</p>}</div>
        <LanguagePicker tone={tone === 'light' ? 'light' : 'banner'} />
      </div>
    </header>
  )
}
