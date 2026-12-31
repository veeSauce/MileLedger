import {
  MAX_OUTPUT_TOKENS,
  costFromUsage,
  estimateScanCost,
  reserveSpend,
  scanBudgetDecision,
  settleSpend,
} from './xaiBudget.mjs'

const XAI_URL = 'https://api.x.ai/v1/chat/completions'
const MODEL = 'grok-4.3'

export function readXaiApiKey() {
  const preferred = String(process.env.MILELEDGER_XAI_API_KEY || '').trim()
  if (preferred) return preferred
  return String(process.env.XAI_API_KEY || '').trim()
}

export const ADDRESS_ERROR =
  'The From and To addresses could not be determined from this file. Please try again with a clearer shipping document.'

const SYSTEM_PROMPT = `You extract fields from a bill of lading, rate confirmation, or similar freight document.
Return only JSON with this exact shape:
{"origin":"","destination":"","fromAddress":"","toAddress":"","shipper":"","consignee":"","documentDate":"","bolNumber":"","grossTripPrice":null,"confidence":0,"isShippingDoc":false}

Rules:
- isShippingDoc is true only for a bill of lading, rate confirmation, or similar shipping document.
- origin and fromAddress are the pickup, origin, ship-from, or shipper street address, including city and state when shown.
- destination and toAddress are the delivery, destination, ship-to, consignee, or sold-to street address, including city and state when shown.
- shipper is the shipper or consignor name.
- consignee is the consignee name.
- documentDate is the document, pickup, or load date when shown.
- bolNumber is the BOL, load, PRO, or rate-confirmation number when shown.
- grossTripPrice is the total carrier rate, total pay, or gross load rate in USD as a number. Use null when that amount is not on the document.
- Ignore Bill-To, Remit-To, Broker, and Carrier addresses.
- Ignore fuel advances, detention, and accessorial lines when choosing grossTripPrice. Use the total load rate or total carrier pay.
- If the file is not a shipping document, or From or To cannot be read, set isShippingDoc to false and leave the addresses empty.
- confidence is a number from 0 to 1.
- Do not guess a value that is not on the document.`

function userPrompt(documentKind) {
  if (documentKind === 'rate-confirmation') {
    return 'Read this Rate Confirmation and return the JSON fields. Use the pickup or shipper address as origin/From and the delivery or consignee address as destination/To. Set grossTripPrice to the total carrier rate or total pay in USD, or null if it is not shown.'
  }
  if (documentKind === 'bill-of-lading') {
    return 'Read this Bill of Lading and return the JSON fields. Use the ship-from or shipper address as origin/From and the ship-to or consignee address as destination/To. Set grossTripPrice to null unless a total rate is printed on the document.'
  }
  return 'Read this Bill of Lading or Rate Confirmation and return the JSON fields. Use the ship-from or shipper address as origin/From and the ship-to or consignee address as destination/To. Set grossTripPrice to the total carrier rate when shown, otherwise null.'
}

let xaiCalls = 0

export function getXaiCallCount() {
  return xaiCalls
}

export function resetXaiCallCount() {
  xaiCalls = 0
}

function extractJson(text) {
  const raw = String(text || '').trim()
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : raw
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(candidate.slice(start, end + 1))
  } catch {
    return null
  }
}

function cleanField(value) {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

export function parseGrossTripPrice(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  const cleaned = String(value).replace(/[$,\s]/g, '')
  if (!cleaned) return null
  const amount = Number(cleaned)
  return Number.isFinite(amount) && amount >= 0 ? amount : null
}

export function normalizeExtraction(value) {
  if (!value || typeof value !== 'object') return null
  const fromAddress = cleanField(value.fromAddress || value.origin || value.shipperAddress)
  const toAddress = cleanField(value.toAddress || value.destination || value.consigneeAddress)
  const confidence = Number(value.confidence)
  return {
    fromAddress,
    toAddress,
    origin: fromAddress,
    destination: toAddress,
    shipper: cleanField(value.shipper),
    consignee: cleanField(value.consignee),
    documentDate: cleanField(value.documentDate),
    bolNumber: cleanField(value.bolNumber || value.loadNumber),
    grossTripPrice: parseGrossTripPrice(value.grossTripPrice ?? value.totalRate ?? value.carrierPay),
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
    isShippingDoc: value.isShippingDoc === true,
  }
}

export function extractionUsable(result) {
  return Boolean(
    result &&
      result.isShippingDoc &&
      result.fromAddress &&
      result.toAddress &&
      result.fromAddress.toLowerCase() !== result.toAddress.toLowerCase() &&
      result.confidence >= 0.4,
  )
}

export function buildScanRequest({ text, image, documentKind }) {
  const userContent = [{ type: 'text', text: userPrompt(documentKind) }]
  if (text) userContent.push({ type: 'text', text: `Document text:\n${text.slice(0, 12000)}` })
  if (image) {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${image.mime};base64,${image.buffer.toString('base64')}`,
        detail: 'auto',
      },
    })
  }
  return {
    model: MODEL,
    reasoning_effort: 'none',
    temperature: 0,
    max_tokens: MAX_OUTPUT_TOKENS,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
  }
}

function sanitizeXaiText(value, apiKey = '') {
  let text = String(value || '')
  if (apiKey) text = text.split(apiKey).join('[redacted]')
  return text
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(?:xai-|sk-)[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

export function classifyXaiFailure({ status = 0, code = '', message = '' } = {}) {
  const text = `${code} ${message}`.toLowerCase()
  if (
    status === 402 ||
    /insufficient|credit|balance|billing|quota|payment required|spend limit|out of credits/.test(text)
  ) {
    return 'xAI API credit balance is empty'
  }
  if (
    /grok-4\.3/.test(text) && /permission|not allowed|does not have access|access denied|unauthorized model|model/.test(text)
  ) {
    return 'xAI API key lacks access to grok-4.3'
  }
  if (status === 403 && /model|permission|access/.test(text)) {
    return 'xAI API key lacks access to grok-4.3'
  }
  if (status === 401 || /invalid api key|incorrect api key|unauthorized|authentication/.test(text)) {
    return 'xAI API key is invalid'
  }
  if (status === 404 || /model not found|unknown model|does not exist/.test(text)) {
    return 'xAI model grok-4.3 was not found'
  }
  if (status === 429 || /rate limit/.test(text)) {
    return 'xAI API rate limit was reached'
  }
  if (status) return `xAI API request failed (${status})`
  return 'xAI API request failed'
}

async function readXaiFailure(response, apiKey) {
  let code = ''
  let message = ''
  try {
    const body = await response.json()
    const error = body?.error
    if (error && typeof error === 'object') {
      code = String(error.code || error.type || '')
      message = String(error.message || error.error || '')
    } else {
      code = String(body?.code || '')
      message = String(error || body?.message || '')
    }
  } catch {
    message = ''
  }
  return {
    status: response.status,
    code: sanitizeXaiText(code, apiKey),
    message: sanitizeXaiText(message, apiKey),
  }
}

export async function extractWithGrok({ apiKey, text, image, documentKind }) {
  const estimate = estimateScanCost({ text, image })
  const decision = await scanBudgetDecision(estimate)
  if (!decision.allowed) {
    throw Object.assign(new Error(decision.reason), { status: 200, fallback: true, apiCalled: false })
  }

  const reserved = await reserveSpend(estimate)
  if (!reserved) {
    throw Object.assign(new Error('daily-budget'), { status: 200, fallback: true, apiCalled: false })
  }
  xaiCalls += 1
  let payload
  try {
    const response = await fetch(XAI_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildScanRequest({ text, image, documentKind })),
      signal: AbortSignal.timeout(25000),
    })
    if (!response.ok) {
      await settleSpend(estimate, estimate)
      const failure = await readXaiFailure(response, apiKey)
      const reason = classifyXaiFailure(failure)
      console.error(
        JSON.stringify({
          event: 'xai_scan_failed',
          status: failure.status,
          code: failure.code,
          message: failure.message,
          reason,
        }),
      )
      throw Object.assign(new Error(reason), { status: 502, xaiStatus: failure.status })
    }
    payload = await response.json()
    const usage = payload?.usage || {}
    console.log(
      JSON.stringify({
        event: 'xai_scan_usage',
        prompt_tokens: Number(usage.prompt_tokens) || 0,
        completion_tokens: Number(usage.completion_tokens) || 0,
        cached_tokens: Number(usage.prompt_tokens_details?.cached_tokens ?? usage.cached_tokens) || 0,
        reasoning_tokens: Number(usage.completion_tokens_details?.reasoning_tokens) || 0,
      }),
    )
  } catch (error) {
    if (error?.status !== 502) {
      await settleSpend(estimate, estimate)
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        console.error(JSON.stringify({ event: 'xai_scan_failed', status: 0, reason: 'xAI API request timed out' }))
        throw Object.assign(new Error('xAI API request timed out'), { status: 502 })
      }
      if (!error?.status) {
        console.error(JSON.stringify({ event: 'xai_scan_failed', status: 0, reason: 'xAI API request failed' }))
        throw Object.assign(new Error('xAI API request failed'), { status: 502 })
      }
    }
    throw error
  }

  await settleSpend(estimate, costFromUsage(payload?.usage, estimate))
  const message = payload?.choices?.[0]?.message?.content
  const parsed = normalizeExtraction(extractJson(message))
  if (!extractionUsable(parsed)) {
    throw Object.assign(new Error(ADDRESS_ERROR), { status: 422 })
  }
  return parsed
}
