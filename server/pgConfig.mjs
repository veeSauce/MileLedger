export function postgresConnectionConfig(connectionString, extras = {}) {
  const url = String(connectionString || '').trim()
  const sslRequested =
    /(?:^|[?&])sslmode=(?:require|verify-ca|verify-full)\b/i.test(url) ||
    /\.neon\.tech(?::\d+)?(?:\/|$|\?)/i.test(url) ||
    Boolean(String(process.env.VERCEL || '').trim())
  return {
    connectionString: url,
    ...extras,
    ...(sslRequested ? { ssl: { rejectUnauthorized: true } } : {}),
  }
}

export function postgresPoolConfig(connectionString) {
  return postgresConnectionConfig(connectionString, {
    max: process.env.VERCEL ? 1 : 5,
    idleTimeoutMillis: process.env.VERCEL ? 10_000 : 30_000,
    connectionTimeoutMillis: 15_000,
  })
}
