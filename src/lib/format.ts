import type { MessageKey } from '../i18n/en.ts'
import { localeFor } from '../i18n/lang'
import { t } from '../i18n/translate'

const SHORT_MONTH_KEYS: MessageKey[] = [
  'month.jan',
  'month.feb',
  'month.mar',
  'month.apr',
  'month.mayShort',
  'month.jun',
  'month.jul',
  'month.aug',
  'month.sep',
  'month.oct',
  'month.nov',
  'month.dec',
]

export function formatLocaleDate(date: Date): string {
  if (!Number.isFinite(date.getTime())) return ''
  return `${t(SHORT_MONTH_KEYS[date.getMonth()] ?? 'month.jan')} ${date.getDate()}, ${date.getFullYear()}`
}

export function money(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0)
}

export function tripDayLabel(days: number): string {
  const count = Number.isFinite(days) ? Math.max(0, Math.round(days)) : 0
  return t(count === 1 ? 'format.day' : 'format.days', { count })
}

export function miles(value: number): string {
  return t('format.miles', {
    value: new Intl.NumberFormat(localeFor(), { maximumFractionDigits: 0 }).format(
      Number.isFinite(value) ? value : 0,
    ),
  })
}

export function shortDate(iso: string): string {
  return formatLocaleDate(new Date(`${iso}T12:00:00`))
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function daysAgoIso(days: number): string {
  const date = new Date()
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() - days)
  return date.toISOString().slice(0, 10)
}

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`
}

export function clampNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback
}
