import { createHash } from 'node:crypto'
import { MAX_FILE_BYTES, SIZE_ERROR, validateUpload } from './fileGuards.mjs'
import { downscaleImage, readPdf, renderPdfToImage } from './preprocess.mjs'
import {
  clientKey,
  ERROR_TTL_MS,
  getInflight,
  readCached,
  setInflight,
  SUCCESS_TTL_MS,
  takeRateSlot,
  writeCached,
} from './scanCache.mjs'
import { requirePaidAccount } from './billing.mjs'
import { applyRateLimitHeaders, applySecurityHeaders } from './security/headers.mjs'
import {
  declaredBodyTooLarge,
  sanitizeDocumentText,
  sanitizeFilename,
  sanitizePlainText,
  sanitizeScanExtraction,
} from './security/sanitize.mjs'
import { cookieHeader, sameOriginRequest } from './session.mjs'
import { ADDRESS_ERROR, extractWithGrok, extractionUsable, readXaiApiKey } from './xaiVision.mjs'

const RATE_ERROR = 'Too many scans. Please wait a few minutes and try again.'
const TEXT_ONLY_MIN_CONFIDENCE = 0.7

function send(res, status, payload) {
  applySecurityHeaders(res)
  if (res.rateLimit) applyRateLimitHeaders(res, res.rateLimit)
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

async function readBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') return Buffer.from(req.body)
  if (declaredBodyTooLarge(req, MAX_FILE_BYTES)) {
    throw Object.assign(new Error(SIZE_ERROR), { status: 413, publicMessage: SIZE_ERROR })
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_FILE_BYTES) {
      throw Object.assign(new Error(SIZE_ERROR), { status: 413, publicMessage: SIZE_ERROR })
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

function filenameFrom(req) {
  const raw = String(req.headers['x-file-name'] || '')
  try {
    return sanitizeFilename(decodeURIComponent(raw))
  } catch (error) {
    if (error?.status) throw error
    return sanitizeFilename(raw)
  }
}

async function prepareDocument(buffer, kind, mime, extractedText = '') {
  if (kind === 'pdf') return readPdf(buffer)
  const image = await downscaleImage(buffer, mime)
  return { mode: 'image', ...image, text: extractedText || '' }
}

function documentKindFrom(req) {
  const raw = sanitizePlainText(req.headers?.['x-document-kind'] || req.headers?.get?.('x-document-kind') || '', {
    max: 40,
    field: 'document kind',
  })
    .trim()
    .toLowerCase()
  if (raw === 'rate-confirmation' || raw === 'bill-of-lading') return raw
  return ''
}

function documentTextFrom(req) {
  const raw = String(req.headers?.['x-document-text'] || req.headers?.get?.('x-document-text') || '')
  if (!raw) return ''
  try {
    return sanitizeDocumentText(decodeURIComponent(raw))
  } catch (error) {
    if (error?.status) throw error
    return sanitizeDocumentText(raw)
  }
}

async function scanBuffer(req, buffer, session) {
  const checked = validateUpload({
    buffer,
    filename: filenameFrom(req),
    mime: req.headers['content-type'],
  })
  if (!checked.ok) {
    return { status: checked.status, payload: { ok: false, error: checked.error, apiCalled: false } }
  }

  let prepared
  try {
    prepared = await prepareDocument(buffer, checked.kind, checked.mime, documentTextFrom(req))
  } catch (error) {
    return {
      status: error.status || 400,
      payload: { ok: false, error: error.message || 'That file could not be read.', apiCalled: false },
    }
  }

  const apiKey = readXaiApiKey()
  if (!apiKey) {
    return { status: 200, payload: { ok: false, fallback: true, apiCalled: false } }
  }

  const documentKind = documentKindFrom(req)
  const hash = createHash('sha256').update(buffer).digest('hex')
  const cached = await readCached(hash, documentKind)
  if (cached) return { status: 200, payload: { ...cached, cached: true, apiCalled: false } }

  const pending = getInflight(hash, documentKind)
  if (pending) {
    const shared = await pending
    return { status: shared.status, payload: { ...shared.payload, cached: true, apiCalled: false } }
  }

  if (!takeRateSlot(session.contact || clientKey(req))) {
    return {
      status: 429,
      payload: { ok: false, error: RATE_ERROR, apiCalled: false },
      rateLimit: { limit: 6, remaining: 0, retryAfter: 60, reset: Math.ceil((Date.now() + 60_000) / 1000) },
    }
  }

  const work = (async () => {
    const scanOnce = async (image) => {
      const extracted = await extractWithGrok({
        apiKey,
        text: prepared.text || '',
        image,
        documentKind,
      })
      const cleaned = sanitizeScanExtraction(extracted)
      return {
        extracted,
        payload: {
          ok: true,
          fromAddress: cleaned.fromAddress,
          toAddress: cleaned.toAddress,
          origin: cleaned.origin,
          destination: cleaned.destination,
          documentDate: cleaned.documentDate,
          grossTripPrice: cleaned.grossTripPrice,
          confidence: cleaned.confidence,
          isShippingDoc: cleaned.isShippingDoc,
          source: 'vision',
          apiCalled: true,
        },
      }
    }

    try {
      const textOnly = prepared.mode === 'text'
      let result
      try {
        result = await scanOnce(textOnly ? null : prepared)
        if (
          textOnly &&
          (!extractionUsable(result.extracted) || Number(result.extracted.confidence) < TEXT_ONLY_MIN_CONFIDENCE)
        ) {
          throw Object.assign(new Error(ADDRESS_ERROR), { status: 422, retryImage: true })
        }
      } catch (error) {
        const canRetryImage =
          textOnly && checked.kind === 'pdf' && (error?.status === 422 || error?.retryImage) && !error?.fallback
        if (!canRetryImage) throw error
        try {
          const imagePrepared = await renderPdfToImage(buffer, prepared.text || '')
          result = await scanOnce(imagePrepared)
        } catch (retryError) {
          if (retryError?.status) throw retryError
          throw error
        }
      }
      await writeCached(hash, result.payload, { documentKind, ttlMs: SUCCESS_TTL_MS })
      return { status: 200, payload: result.payload }
    } catch (error) {
      if (error?.fallback) {
        return { status: 200, payload: { ok: false, fallback: true, apiCalled: false } }
      }
      const status = error.status || 502
      const payload = {
        ok: false,
        error: status === 422 ? ADDRESS_ERROR : error.message || 'The document scanner is unavailable. Please try again.',
        apiCalled: status !== 200,
      }
      if (status === 502) {
        console.error(
          JSON.stringify({
            event: 'scan_document_failed',
            status,
            xaiStatus: error.xaiStatus || 0,
            reason: payload.error,
          }),
        )
      }
      if (status === 422) await writeCached(hash, payload, { documentKind, ttlMs: ERROR_TTL_MS })
      return { status, payload }
    }
  })()

  setInflight(hash, work, documentKind)
  return work
}

export async function handleScanRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }
  if (req.method === 'GET') {
    send(res, 200, {
      ok: true,
      visionConfigured: Boolean(readXaiApiKey()),
    })
    return
  }
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'Upload a document with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    send(res, 403, { ok: false, error: 'Log in before scanning a document.', apiCalled: false })
    return
  }
  const paid = await requirePaidAccount(req)
  if (!paid.ok) {
    if (paid.status === 401) {
      console.error(
        JSON.stringify({
          event: 'scan_session_rejected',
          cookiePresent: Boolean(cookieHeader(req)),
        }),
      )
    }
    send(res, paid.status, { ok: false, error: paid.error, apiCalled: false })
    return
  }
  const session = paid.session

  try {
    const buffer = await readBody(req)
    const result = await scanBuffer(req, buffer, session)
    if (result.rateLimit) res.rateLimit = result.rateLimit
    send(res, result.status, result.payload)
  } catch (error) {
    send(res, error.status || 400, {
      ok: false,
      error: error.publicMessage || (error.status === 413 ? SIZE_ERROR : 'That file could not be read.'),
      apiCalled: false,
    })
  }
}

export async function scanResponse(request) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  if (request.method === 'GET') {
    return new Response(JSON.stringify({ ok: true, visionConfigured: Boolean(readXaiApiKey()) }), {
      status: 200,
      headers,
    })
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Upload a document with POST.' }), { status: 405, headers })
  }
  if (!sameOriginRequest(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Log in before scanning a document.', apiCalled: false }), {
      status: 403,
      headers,
    })
  }
  const paid = await requirePaidAccount(request)
  if (!paid.ok) {
    if (paid.status === 401) {
      console.error(
        JSON.stringify({
          event: 'scan_session_rejected',
          cookiePresent: Boolean(cookieHeader(request)),
        }),
      )
    }
    return new Response(JSON.stringify({ ok: false, error: paid.error, apiCalled: false }), {
      status: paid.status,
      headers,
    })
  }
  const session = paid.session
  try {
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > MAX_FILE_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: SIZE_ERROR, apiCalled: false }), { status: 413, headers })
    }
    const buffer = Buffer.from(await request.arrayBuffer())
    const result = await scanBuffer(
      {
        headers: {
          'content-type': request.headers.get('content-type') || '',
          'x-file-name': request.headers.get('x-file-name') || '',
          'x-document-kind': request.headers.get('x-document-kind') || '',
          'x-document-text': request.headers.get('x-document-text') || '',
          'x-forwarded-for': request.headers.get('x-forwarded-for') || '',
        },
        socket: {},
      },
      buffer,
      session,
    )
    return new Response(JSON.stringify(result.payload), { status: result.status, headers })
  } catch (error) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: error.message || 'That file could not be read.',
        apiCalled: false,
      }),
      { status: error.status || 400, headers },
    )
  }
}
