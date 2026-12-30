export function cookieSecureSuffix() {
  if (String(process.env.VERCEL || '').trim()) return '; Secure'
  if (String(process.env.MILELEDGER_COOKIE_SECURE || '') === '1') return '; Secure'
  return ''
}
