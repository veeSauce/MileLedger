export function normalizeContact(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (trimmed.includes('@')) return trimmed.toLowerCase()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1)
  return digits
}

const DEMO_ALIAS = /^(driver|owner|fleet)@toramile\.demo$/

export function canonicalDemoContact(value: string): string {
  const normalized = normalizeContact(value)
  const match = DEMO_ALIAS.exec(normalized)
  return match ? `${match[1]}@mileledger.demo` : normalized
}

export function isEmailContact(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function isPhoneContact(value: string): boolean {
  const digits = value.replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

export function isValidContact(value: string): boolean {
  return isEmailContact(value) || isPhoneContact(value)
}
