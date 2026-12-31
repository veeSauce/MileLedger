import { sql } from './db.mjs'

export const INPUT_USD_PER_TOKEN = 1.25e-6
export const OUTPUT_USD_PER_TOKEN = 2.5e-6
export const MAX_OUTPUT_TOKENS = 260

function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

function moneyEnv(name, fallback) {
  const raw = process.env[name]
  if (raw == null || raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

export function maxCostPerScanUsd() {
  return moneyEnv('XAI_MAX_COST_PER_SCAN_USD', 0.01)
}

export function dailySpendLimitUsd() {
  return moneyEnv('XAI_DAILY_SPEND_LIMIT_USD', 2)
}

async function ensureDay(day) {
  await sql(
    `insert into xai_daily_spend (day, spent_usd)
     values ($1, 0)
     on conflict (day) do nothing`,
    [day],
  )
}

export async function spentTodayUsd() {
  const day = utcDay()
  await ensureDay(day)
  const rows = await sql('select spent_usd from xai_daily_spend where day = $1', [day])
  return Number(rows[0]?.spent_usd) || 0
}

export function estimateImageTokens(width, height) {
  const tilesWide = Math.max(1, Math.ceil(Math.max(width, 1) / 512))
  const tilesHigh = Math.max(1, Math.ceil(Math.max(height, 1) / 512))
  return 85 + tilesWide * tilesHigh * 170
}

export function estimateScanCost({ text = '', image = null } = {}) {
  const promptTokens = 700 + Math.ceil(String(text || '').length / 3)
  const imageTokens = image ? estimateImageTokens(image.width || 1100, image.height || 1100) : 0
  return (promptTokens + imageTokens) * INPUT_USD_PER_TOKEN + MAX_OUTPUT_TOKENS * OUTPUT_USD_PER_TOKEN
}

export function costFromUsage(usage, fallbackCost) {
  const prompt = Number(usage?.prompt_tokens)
  const completion = Number(usage?.completion_tokens)
  if (!Number.isFinite(prompt) || !Number.isFinite(completion)) return fallbackCost
  const reasoning = Number(usage?.completion_tokens_details?.reasoning_tokens)
  const reasoningTokens = Number.isFinite(reasoning) ? Math.max(0, reasoning) : 0
  // reasoning_tokens is usually a subset of completion_tokens; add only when it is reported above that total.
  const billedCompletion = reasoningTokens > completion ? Math.max(0, completion) + reasoningTokens : Math.max(0, completion)
  return Math.max(0, prompt) * INPUT_USD_PER_TOKEN + billedCompletion * OUTPUT_USD_PER_TOKEN
}

export async function scanBudgetDecision(estimateUsd) {
  if (estimateUsd > maxCostPerScanUsd()) {
    return { allowed: false, reason: 'scan-budget' }
  }
  if ((await spentTodayUsd()) + estimateUsd > dailySpendLimitUsd()) {
    return { allowed: false, reason: 'daily-budget' }
  }
  return { allowed: true, reason: '' }
}

export async function reserveSpend(estimateUsd) {
  const day = utcDay()
  await ensureDay(day)
  const rows = await sql(
    `update xai_daily_spend
     set spent_usd = spent_usd + $2
     where day = $1 and spent_usd + $2 <= $3
     returning spent_usd`,
    [day, estimateUsd, dailySpendLimitUsd()],
  )
  return rows.length > 0
}

export async function settleSpend(reservedUsd, actualUsd) {
  const day = utcDay()
  await ensureDay(day)
  await sql(
    `update xai_daily_spend
     set spent_usd = greatest(0, spent_usd - $2 + $3)
     where day = $1`,
    [day, reservedUsd, actualUsd],
  )
}

export async function resetSpendState() {
  const day = utcDay()
  await ensureDay(day)
  await sql('update xai_daily_spend set spent_usd = 0 where day = $1', [day])
}
