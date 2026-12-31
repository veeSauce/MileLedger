import { inflateRawSync, inflateSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import { CORRUPT_ERROR, JPEG_QUALITY, MAX_IMAGE_EDGE, PDF_PASSWORD_ERROR } from './fileGuards.mjs'

const require = createRequire(import.meta.url)

globalThis.pdfjsWorker = pdfjsWorker
try {
  GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href
} catch {
  GlobalWorkerOptions.workerSrc = './pdf.worker.mjs'
}

function scaleSize(width, height, maxEdge) {
  const maxHeight = maxEdge * 2
  const scale = Math.min(1, maxEdge / Math.max(width, 1), maxHeight / Math.max(height, 1))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export function pdfFailureMessage(error) {
  const name = String(error?.name || '')
  const message = String(error?.message || '')
  if (name === 'PasswordException' || /password/i.test(message)) return PDF_PASSWORD_ERROR
  return CORRUPT_ERROR
}

export async function downscaleImage(buffer, mime) {
  let image
  try {
    image = await loadImage(buffer)
  } catch {
    throw Object.assign(new Error(CORRUPT_ERROR), { status: 400 })
  }
  if (!image.width || !image.height || image.width < 8 || image.height < 8) {
    throw Object.assign(new Error(CORRUPT_ERROR), { status: 400 })
  }
  const size = scaleSize(image.width, image.height, MAX_IMAGE_EDGE)
  const canvas = createCanvas(size.width, size.height)
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0, size.width, size.height)
  const outputMime = mime === 'image/png' ? 'image/png' : 'image/jpeg'
  const bytes =
    outputMime === 'image/png'
      ? canvas.toBuffer('image/png')
      : canvas.toBuffer('image/jpeg', JPEG_QUALITY)
  return {
    buffer: bytes,
    mime: outputMime,
    width: size.width,
    height: size.height,
  }
}

function canvasFactory() {
  return {
    create(width, height) {
      const canvas = createCanvas(Math.max(1, width), Math.max(1, height))
      return { canvas, context: canvas.getContext('2d') }
    },
    reset(target, width, height) {
      target.canvas.width = Math.max(1, width)
      target.canvas.height = Math.max(1, height)
    },
    destroy(target) {
      target.canvas.width = 0
      target.canvas.height = 0
    },
  }
}

function decodePdfLiteral(value) {
  return String(value || '')
    .replace(/\\(\d{1,3})/g, (_, octal) => String.fromCharCode(Number.parseInt(octal, 8)))
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\b/g, '\b')
    .replace(/\\f/g, '\f')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
}

function textFromPdfContent(content) {
  const source = Buffer.isBuffer(content) ? content.toString('latin1') : String(content || '')
  const lines = []
  for (const match of source.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj/g)) {
    const inner = match[0].slice(1, match[0].lastIndexOf(')'))
    const text = decodePdfLiteral(inner).trim()
    if (text) lines.push(text)
  }
  for (const match of source.matchAll(/\[(.*?)\]\s*TJ/gs)) {
    const parts = [...match[1].matchAll(/\((?:\\.|[^\\)])*\)/g)].map((part) => decodePdfLiteral(part[0].slice(1, -1)))
    const text = parts.join('').trim()
    if (text) lines.push(text)
  }
  return lines
}

function inflatePdfStream(bytes) {
  try {
    return inflateSync(bytes)
  } catch {
    try {
      return inflateRawSync(bytes)
    } catch {
      return null
    }
  }
}

export function extractPdfTextFallback(buffer) {
  const raw = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const latin = raw.toString('latin1')
  if (/\/Encrypt\b/.test(latin)) {
    throw Object.assign(new Error(PDF_PASSWORD_ERROR), { status: 400 })
  }
  const lines = []
  const streamPattern = /stream\r?\n([\s\S]*?)endstream/g
  let match
  while ((match = streamPattern.exec(latin))) {
    const start = match.index
    const header = latin.slice(Math.max(0, start - 180), start)
    const payload = Buffer.from(match[1].replace(/\r?\n$/, ''), 'latin1')
    const decoded = /\/FlateDecode/.test(header) ? inflatePdfStream(payload) : payload
    if (!decoded) continue
    lines.push(...textFromPdfContent(decoded))
  }
  return lines.join('\n')
}

async function openPdf(buffer) {
  try {
    return await getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
      useSystemFonts: true,
      canvasFactory: canvasFactory(),
    }).promise
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'pdf_parse_failed',
        name: String(error?.name || ''),
        message: String(error?.message || '').slice(0, 240),
      }),
    )
    throw Object.assign(new Error(pdfFailureMessage(error)), { status: 400 })
  }
}

export function pdfTextLooksClean(text) {
  const compact = String(text || '').replace(/\s+/g, ' ').trim()
  if (compact.length < 40) return false
  const letters = (compact.match(/[A-Za-z]/g) || []).length
  if (letters < 24 || letters / compact.length < 0.45) return false
  if (!/\d/.test(compact)) return false
  const hasOrigin = /\b(shipper|ship\s*from|origin|pickup|pick\s*up|consignor|load\s*at)\b/i.test(compact)
  const hasDestination = /\b(consignee|ship\s*to|destination|deliver(?:y)?|sold\s*to|drop)\b/i.test(compact)
  const rateConfirmation = /\brate\s*confirm/i.test(compact) && /(?:\$|usd|total|rate|pay)/i.test(compact)
  return (hasOrigin && hasDestination) || (rateConfirmation && compact.length >= 40)
}

async function renderPdfPages(pdf) {
  const pageCount = Math.min(pdf.numPages, 2)
  const canvases = []
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(2, MAX_IMAGE_EDGE / Math.max(base.width, 1))
    const viewport = page.getViewport({ scale: Math.max(scale, 0.4) })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: context, viewport, canvas }).promise
    canvases.push(canvas)
  }
  if (canvases.length === 1) return canvases[0]
  const width = Math.max(...canvases.map((canvas) => canvas.width))
  const height = canvases.reduce((sum, canvas) => sum + canvas.height, 0)
  const stitched = createCanvas(width, height)
  const context = stitched.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  let offsetY = 0
  for (const canvas of canvases) {
    context.drawImage(canvas, 0, offsetY)
    offsetY += canvas.height
  }
  return stitched
}

async function readPdfWithPdfjs(buffer) {
  const pdf = await openPdf(buffer)
  if (!pdf.numPages) {
    throw Object.assign(new Error(CORRUPT_ERROR), { status: 400 })
  }

  const lines = []
  const pageCount = Math.min(pdf.numPages, 2)
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    try {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      for (const item of content.items) {
        if (item && typeof item.str === 'string' && item.str.trim()) lines.push(item.str.trim())
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'pdf_text_failed',
          page: pageNumber,
          name: String(error?.name || ''),
          message: String(error?.message || '').slice(0, 240),
        }),
      )
    }
  }
  const text = lines.join('\n')
  if (pdfTextLooksClean(text)) {
    return { mode: 'text', text }
  }

  try {
    const canvas = await renderPdfPages(pdf)
    const rendered = canvas.toBuffer('image/jpeg', JPEG_QUALITY)
    const prepared = await downscaleImage(rendered, 'image/jpeg')
    return { mode: 'image', ...prepared, text }
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'pdf_render_failed',
        name: String(error?.name || ''),
        message: String(error?.message || '').slice(0, 240),
      }),
    )
    if (text.trim()) return { mode: 'text', text }
    throw Object.assign(new Error(pdfFailureMessage(error)), { status: 400 })
  }
}

export async function renderPdfToImage(buffer, text = '') {
  const pdf = await openPdf(buffer)
  if (!pdf.numPages) {
    throw Object.assign(new Error(CORRUPT_ERROR), { status: 400 })
  }
  const canvas = await renderPdfPages(pdf)
  const rendered = canvas.toBuffer('image/jpeg', JPEG_QUALITY)
  const prepared = await downscaleImage(rendered, 'image/jpeg')
  return { mode: 'image', ...prepared, text }
}

export async function readPdf(buffer) {
  try {
    return await readPdfWithPdfjs(buffer)
  } catch (error) {
    if (error?.message === PDF_PASSWORD_ERROR) throw error
    try {
      const text = extractPdfTextFallback(buffer)
      if (pdfTextLooksClean(text) || text.trim().length >= 40) {
        console.error(JSON.stringify({ event: 'pdf_fallback_text', chars: text.trim().length }))
        return { mode: 'text', text }
      }
    } catch (fallbackError) {
      if (fallbackError?.message === PDF_PASSWORD_ERROR) throw fallbackError
    }
    throw error
  }
}
