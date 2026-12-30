import { en, type MessageKey, type Messages } from './en.ts'
import { es } from './es.ts'
import { getLang, type Lang } from './lang.ts'
import { pa } from './pa.ts'
import { ru } from './ru.ts'

export type { MessageKey, Messages }

const DICTS: Record<Lang, Messages> = { en, es, ru, pa }

const ENGLISH_TO_KEY = new Map<string, MessageKey>()
for (const [key, value] of Object.entries(en) as Array<[MessageKey, string]>) {
  if (!ENGLISH_TO_KEY.has(value)) ENGLISH_TO_KEY.set(value, key)
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name: string) => {
    const value = vars[name]
    return value == null ? match : String(value)
  })
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const dict = DICTS[getLang()] ?? en
  return interpolate(dict[key] ?? en[key] ?? key, vars)
}

export function te(message: string | null | undefined): string {
  if (!message) return ''
  if (message in en) return t(message as MessageKey)
  const key = ENGLISH_TO_KEY.get(message)
  if (key) return t(key)
  return translatePattern(message)
}

function translatePattern(message: string): string {
  const lane = message.match(/^Freight lane table: (.+) to (.+)$/)
  if (lane) return t('geo.lane', { from: lane[1], to: lane[2] })

  const knownToll = message.match(
    /^Commercial truck toll estimate for the (.+) to (.+) corridor\. Edit if your actual tolls differ\.$/,
  )
  if (knownToll) return t('tolls.known', { from: knownToll[1], to: knownToll[2] })

  const estimatedToll = message.match(
    /^Commercial truck toll estimate for (.+)\. Edit if your actual tolls differ\.$/,
  )
  if (estimatedToll) return t('tolls.estimated', { corridor: estimatedToll[1] })

  const noToll = message.match(/^No commercial tolls estimated for (.+)\. Edit if you paid tolls\.$/)
  if (noToll) return t('tolls.none', { corridor: noToll[1] })

  const loaded = message.match(/^(\d+(?:\.\d+)?) loaded miles · (.+)$/)
  if (loaded) return t('status.loadedNote', { miles: loaded[1], detail: te(loaded[2]) })

  const source = message.match(/^ · (.+)$/)
  if (source) return ` · ${source[1]}`

  return message
}

export function roleLabel(role: string | null | undefined): string {
  if (role === 'company_driver') return t('role.companyDriver')
  if (role === 'owner_driver') return t('role.ownerDriver')
  if (role === 'fleet_owner') return t('role.fleetOwner')
  return t('role.unassigned')
}

export function dictionaries(): Record<Lang, Messages> {
  return DICTS
}
