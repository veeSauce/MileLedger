import { createWorker, PSM } from 'tesseract.js'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import pdfWorker from '../pdfWorker.ts?worker&url'
import { JPEG_QUALITY, MAX_IMAGE_EDGE, PDF_PASSWORD_ERROR } from './fileGuards'
import {
  extractAddressCandidates,
  linesFromPlainText,
  pickOriginDestination,
  type AddressCandidate,
  type BolWord,
} from './bolParse'
import './mapPolyfill'

GlobalWorkerOptions.workerSrc = pdfWorker

export interface ExtractedBol {
  origin: string
  destination: string
  rawText: string
  candidates: AddressCandidate[]
  source: 'pdf-text' | 'ocr'
}

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
}

export function isPdfPasswordError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as { name?: string; message?: string }
  return record.name === 'PasswordException' || /password/i.test(String(record.message || ''))
}

async function openPdfFile(file: File) {
  try {
    return await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  } catch (error) {
    if (isPdfPasswordError(error)) throw new Error(PDF_PASSWORD_ERROR)
    throw error
  }
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

function preprocessCanvas(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const scale = width < 1500 ? Math.min(2.4, 1800 / Math.max(width, 1)) : 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare the document image.')
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const gray = pixels.data[i] * 0.299 + pixels.data[i + 1] * 0.587 + pixels.data[i + 2] * 0.114
    const contrasted = Math.max(0, Math.min(255, (gray - 128) * 1.4 + 128))
    pixels.data[i] = contrasted
    pixels.data[i + 1] = contrasted
    pixels.data[i + 2] = contrasted
  }
  context.putImageData(pixels, 0, 0)
  return canvas
}

function wordsFromPdfItem(
  text: string,
  x: number,
  yTop: number,
  width: number,
  height: number,
): BolWord[] {
  const matches = [...text.matchAll(/\S+/g)]
  if (!matches.length) return []
  const span = Math.max(text.length, 1)
  return matches.map((match) => {
    const start = match.index ?? 0
    const word = match[0]
    return {
      text: word,
      x0: x + (start / span) * width,
      y0: yTop,
      x1: x + ((start + word.length) / span) * width,
      y1: yTop + height,
      confidence: 99,
    }
  })
}

async function pdfTextWords(file: File): Promise<{ words: BolWord[]; rawText: string }> {
  const pdf = await openPdfFile(file)
  const words: BolWord[] = []
  const lines: string[] = []
  const pageCount = Math.min(pdf.numPages, 2)
  let yOffset = 0
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 1.5 })
    const content = await page.getTextContent()
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const x = item.transform[4] * 1.5
      const y = viewport.height - item.transform[5] * 1.5
      const width = Math.max(8, (item.width || item.str.length * 6) * 1.5)
      const height = Math.max(10, (item.height || 10) * 1.5)
      words.push(...wordsFromPdfItem(item.str, x, yOffset + y - height, width, height))
      lines.push(item.str)
    }
    yOffset += viewport.height + 40
  }
  return { words, rawText: lines.join('\n') }
}

export async function previewBolFile(file: File): Promise<string> {
  if (!isPdf(file)) return URL.createObjectURL(file)
  const pdf = await openPdfFile(file)
  const page = await pdf.getPage(1)
  const viewport = page.getViewport({ scale: 1.35 })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare a preview for the PDF.')
  await page.render({ canvas, canvasContext: context, viewport }).promise
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value) resolve(value)
      else reject(new Error('Could not export the PDF preview.'))
    }, 'image/png')
  })
  return URL.createObjectURL(blob)
}

async function renderPdfPages(file: File): Promise<HTMLCanvasElement[]> {
  const pdf = await openPdfFile(file)
  const canvases: HTMLCanvasElement[] = []
  const pageCount = Math.min(pdf.numPages, 2)
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 2 })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare a canvas for the PDF page.')
    await page.render({ canvas, canvasContext: context, viewport }).promise
    canvases.push(preprocessCanvas(canvas, canvas.width, canvas.height))
  }
  return canvases
}

function wordsFromBlocks(blocks: Array<{ paragraphs: Array<{ lines: Array<{ words: Array<{ text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }> }> }> }> | null, yOffset: number): BolWord[] {
  const words: BolWord[] = []
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        for (const word of line.words) {
          if (!word.text.trim()) continue
          words.push({
            text: word.text,
            x0: word.bbox.x0,
            y0: word.bbox.y0 + yOffset,
            x1: word.bbox.x1,
            y1: word.bbox.y1 + yOffset,
            confidence: word.confidence,
          })
        }
      }
    }
  }
  return words
}

async function ocrCanvases(
  canvases: HTMLCanvasElement[],
  onProgress: (message: string, progress: number) => void,
): Promise<{ words: BolWord[]; rawText: string }> {
  const worker = await createWorker('eng', 1, {
    logger: (event) => {
      if (event.status === 'recognizing text') {
        onProgress('Reading the document…', 0.28 + event.progress * 0.55)
      }
    },
  })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    const words: BolWord[] = []
    const texts: string[] = []
    let yOffset = 0
    for (const canvas of canvases) {
      const result = await worker.recognize(canvas, {}, { text: true, blocks: true })
      texts.push(result.data.text ?? '')
      words.push(...wordsFromBlocks(result.data.blocks, yOffset))
      yOffset += canvas.height + 40
    }
    return { words, rawText: texts.join('\n') }
  } finally {
    await worker.terminate()
  }
}

function usableText(rawText: string): boolean {
  return rawText.replace(/\s+/g, '').length >= 40
}

function hasBothStops(words: BolWord[]): boolean {
  const picked = pickOriginDestination(extractAddressCandidates(words))
  return Boolean(picked.origin && picked.destination)
}

export function pdfTextLooksClean(text: string): boolean {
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

export async function extractPdfTextForScan(file: File): Promise<string> {
  const pdf = await openPdfFile(file)
  const pageCount = Math.min(pdf.numPages, 2)
  if (!pageCount) throw new Error('That PDF has no pages to scan.')
  const lines: string[] = []
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) lines.push(item.str.trim())
    }
  }
  return lines.join('\n')
}

export async function renderPdfForScan(file: File): Promise<{ blob: Blob; filename: string; text: string }> {
  const pdf = await openPdfFile(file)
  const pageCount = Math.min(pdf.numPages, 2)
  if (!pageCount) throw new Error('That PDF has no pages to scan.')

  const lines: string[] = []
  const canvases: HTMLCanvasElement[] = []
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) lines.push(item.str.trim())
    }
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(2, MAX_IMAGE_EDGE / Math.max(base.width, 1))
    const viewport = page.getViewport({ scale: Math.max(scale, 0.4) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare a canvas for the PDF page.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport }).promise
    canvases.push(canvas)
  }

  const width = Math.max(...canvases.map((canvas) => canvas.width))
  const height = canvases.reduce((sum, canvas) => sum + canvas.height, 0)
  const scale = width > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / width : 1
  const output = document.createElement('canvas')
  output.width = Math.max(1, Math.round(width * scale))
  output.height = Math.max(1, Math.round(height * scale))
  const outputContext = output.getContext('2d')
  if (!outputContext) throw new Error('Could not prepare the PDF scan image.')
  outputContext.fillStyle = '#ffffff'
  outputContext.fillRect(0, 0, output.width, output.height)
  let offsetY = 0
  for (const canvas of canvases) {
    const drawHeight = Math.max(1, Math.round(canvas.height * scale))
    outputContext.drawImage(canvas, 0, offsetY, Math.round(canvas.width * scale), drawHeight)
    offsetY += drawHeight
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    output.toBlob(
      (value) => {
        if (value) resolve(value)
        else reject(new Error('Could not export the PDF scan image.'))
      },
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
  return { blob, filename: 'document.jpg', text: lines.join('\n') }
}

export async function readBolDocument(
  file: File,
  onProgress: (message: string, progress: number) => void,
): Promise<ExtractedBol> {
  onProgress('Preparing document…', 0.08)
  let words: BolWord[] = []
  let rawText = ''
  let source: ExtractedBol['source'] = 'ocr'

  if (isPdf(file)) {
    onProgress('Reading PDF text layer…', 0.16)
    let native: { words: BolWord[]; rawText: string } | null = null
    try {
      native = await pdfTextWords(file)
    } catch {
      native = null
    }
    if (native && usableText(native.rawText) && hasBothStops(native.words)) {
      words = native.words
      rawText = native.rawText
      source = 'pdf-text'
    } else {
      onProgress(
        native && usableText(native.rawText)
          ? 'PDF text did not show both stops. Scanning pages…'
          : 'PDF has no usable text layer. Scanning pages…',
        0.22,
      )
      const scanned = await ocrCanvases(await renderPdfPages(file), onProgress)
      words = scanned.words
      rawText = scanned.rawText || native?.rawText || ''
    }
  } else {
    onProgress('Enhancing document image…', 0.16)
    const image = await loadImage(file)
    const canvas = preprocessCanvas(image, image.naturalWidth, image.naturalHeight)
    const scanned = await ocrCanvases([canvas], onProgress)
    words = scanned.words.length ? scanned.words : linesFromPlainText(scanned.rawText)
    rawText = scanned.rawText
  }

  if (!words.length && rawText) words = linesFromPlainText(rawText)
  const candidates = extractAddressCandidates(words)
  const picked = pickOriginDestination(candidates)
  onProgress(source === 'pdf-text' ? 'Extracted addresses from the PDF text' : 'Extracted addresses from the scan', 0.9)
  return { ...picked, rawText, candidates, source }
}
