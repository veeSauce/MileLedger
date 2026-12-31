export function normalizeContact(value) {
  const trimmed = String(value || '').trim()
  if (!trimmed) return ''
  if (trimmed.includes('@')) return trimmed.toLowerCase()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1)
  return digits
}

const DEMO_ALIAS = /^(driver|owner|fleet)@toramile\.demo$/

export function canonicalDemoContact(value) {
  const normalized = normalizeContact(value)
  const match = DEMO_ALIAS.exec(normalized)
  return match ? `${match[1]}@mileledger.demo` : normalized
}

export function isEmailContact(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())
}

export function isPhoneContact(value) {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

export function isValidContact(value) {
  return isEmailContact(value) || isPhoneContact(value)
}
