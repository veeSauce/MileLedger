import { downscaleImageFile, hashFile, PDF_PASSWORD_ERROR, validateClientFile } from './fileGuards'
import { apiFetch } from './http'
import { extractPdfTextForScan, isPdfPasswordError, pdfTextLooksClean, renderPdfForScan } from './ocr'

export interface VisionScan {
  fromAddress: string
  toAddress: string
  documentDate: string
  grossTripPrice: number | null
  confidence: number
  isShippingDoc: boolean
}

export type DocumentKind = 'bill-of-lading' | 'rate-confirmation'

type ScanOutcome =
  | { fallback: true }
  | { fallback: false; scan: VisionScan }
  | { fallback: false; error: string }

interface CacheEntry {
  expires: number
  result: ScanOutcome
}

function scanFailed(result: ScanOutcome): result is { fallback: false; error: string } {
  return result.fallback === false && 'error' in result
}

const CACHE_TTL_MS = 2 * 60 * 1000
const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<CacheEntry['result']>>()

function readCache(hash: string): ScanOutcome | null {
  const entry = cache.get(hash)
  if (!entry) return null
  if (entry.expires <= Date.now()) {
    cache.delete(hash)
    return null
  }
  return entry.result
}

function writeCache(hash: string, result: ScanOutcome) {
  cache.set(hash, { result, expires: Date.now() + CACHE_TTL_MS })
}

export async function scanShippingDocument(
  file: File,
  signal?: AbortSignal,
  documentKind?: DocumentKind,
): Promise<{ fallback: true } | { fallback: false; scan: VisionScan }> {
  const checked = await validateClientFile(file)
  if (!checked.ok) throw new Error(checked.error)

  const hash = await hashFile(file)
  const cached = readCache(hash)
  if (cached) {
    if (scanFailed(cached)) throw new Error(cached.error)
    if (cached.fallback) return { fallback: true }
    return { fallback: false, scan: cached.scan }
  }

  const pending = inflight.get(hash)
  if (pending) {
    const shared = await pending
    if (scanFailed(shared)) throw new Error(shared.error)
    if (shared.fallback) return { fallback: true }
    return { fallback: false, scan: shared.scan }
  }

  const work = (async (): Promise<ScanOutcome> => {
    let upload =
      checked.kind === 'pdf'
        ? { blob: file, filename: file.name, mime: checked.mime }
        : await downscaleImageFile(file, checked.mime)
    let extractedText = ''
    if (checked.kind === 'pdf') {
      try {
        extractedText = await extractPdfTextForScan(file)
        if (pdfTextLooksClean(extractedText)) {
          upload = { blob: file, filename: file.name, mime: checked.mime }
        } else {
          const rendered = await renderPdfForScan(file)
          upload = { blob: rendered.blob, filename: rendered.filename, mime: 'image/jpeg' }
          extractedText = rendered.text || extractedText
        }
      } catch (error) {
        if (isPdfPasswordError(error) || (error instanceof Error && error.message === PDF_PASSWORD_ERROR)) {
          return { fallback: false, error: PDF_PASSWORD_ERROR }
        }
        upload = { blob: file, filename: file.name, mime: 'application/pdf' }
      }
    }

    let response: Response
    try {
      response = await apiFetch('/api/scan-document', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': upload.mime,
          'X-File-Name': encodeURIComponent(upload.filename),
          ...(documentKind ? { 'X-Document-Kind': documentKind } : {}),
          ...(extractedText ? { 'X-Document-Text': encodeURIComponent(extractedText.slice(0, 6000)) } : {}),
        },
        body: upload.blob,
        signal,
      })
    } catch (error) {
      if (signal?.aborted) throw error
      return { fallback: true }
    }

    const payload = (await response.json().catch(() => null)) as
      | {
          ok?: boolean
          fallback?: boolean
          error?: string
          fromAddress?: string
          toAddress?: string
          origin?: string
          destination?: string
          documentDate?: string
          grossTripPrice?: number | null
          confidence?: number
          isShippingDoc?: boolean
        }
      | null

    if (payload?.fallback) return { fallback: true }
    if (response.status === 401) {
      return { fallback: false, error: payload?.error || 'Log in before scanning a document.' }
    }
    const fromAddress = payload?.fromAddress || payload?.origin || ''
    const toAddress = payload?.toAddress || payload?.destination || ''
    if (!response.ok || !payload?.ok || !fromAddress || !toAddress) {
      const error = payload?.error || 'The From and To addresses could not be determined from this file. Please try again with a clearer shipping document.'
      return { fallback: false, error }
    }
    const gross = payload.grossTripPrice
    return {
      fallback: false,
      scan: {
        fromAddress,
        toAddress,
        documentDate: String(payload.documentDate || ''),
        grossTripPrice: typeof gross === 'number' && Number.isFinite(gross) ? gross : null,
        confidence: Number(payload.confidence) || 0,
        isShippingDoc: payload.isShippingDoc === true,
      },
    }
  })()

  inflight.set(hash, work)
  try {
    const result = await work
    writeCache(hash, result)
    if (scanFailed(result)) throw new Error(result.error)
    if (result.fallback) return { fallback: true }
    return { fallback: false, scan: result.scan }
  } finally {
    inflight.delete(hash)
  }
}
