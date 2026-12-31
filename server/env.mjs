export function envValue(...names) {
  for (const name of names) {
    const value = process.env[name]
    if (value != null && String(value) !== '') return String(value)
  }
  return ''
}

export function envTrimmed(...names) {
  return envValue(...names).trim()
}
