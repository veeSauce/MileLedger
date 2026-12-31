export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_EDGE = 1100
export const JPEG_QUALITY = 85

const KINDS = {
  jpeg: { mime: 'image/jpeg', exts: ['.jpg', '.jpeg'] },
  png: { mime: 'image/png', exts: ['.png'] },
  webp: { mime: 'image/webp', exts: ['.webp'] },
  pdf: { mime: 'application/pdf', exts: ['.pdf'] },
}

export const TYPE_ERROR = 'Upload a JPEG, PNG, WebP, or PDF file.'
export const MISMATCH_ERROR = 'The file type does not match its contents. Upload a JPEG, PNG, WebP, or PDF.'
export const EMPTY_ERROR = 'That file is empty.'
export const SIZE_ERROR = 'That file is larger than 10 MB.'
export const CORRUPT_ERROR = 'That file could not be read. Please try a clearer JPEG, PNG, WebP, or PDF.'
export const PDF_PASSWORD_ERROR = 'This PDF is password-protected.'

export function detectKind(buffer) {
  if (!buffer || buffer.length < 4) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg'
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png'
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp'
  }
  const head = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1')
  if (head.includes('%PDF-')) return 'pdf'
  return null
}

export function extensionOf(filename) {
  const lower = String(filename || '').trim().toLowerCase()
  const dot = lower.lastIndexOf('.')
  return dot >= 0 ? lower.slice(dot) : ''
}

export function normalizeMime(mime) {
  return String(mime || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
}

export function validateUpload({ buffer, filename, mime }) {
  if (!buffer || buffer.length === 0) {
    return { ok: false, status: 400, error: EMPTY_ERROR }
  }
  if (buffer.length > MAX_FILE_BYTES) {
    return { ok: false, status: 413, error: SIZE_ERROR }
  }

  const kind = detectKind(buffer)
  if (!kind) {
    return { ok: false, status: 415, error: TYPE_ERROR }
  }

  const declaredMime = normalizeMime(mime)
  const ext = extensionOf(filename)
  const allowed = KINDS[kind]
  const mimeAllowed =
    !declaredMime ||
    declaredMime === 'application/octet-stream' ||
    declaredMime === allowed.mime ||
    (kind === 'jpeg' && declaredMime === 'image/jpg')
  const extAllowed = !ext || allowed.exts.includes(ext)

  if (!mimeAllowed || !extAllowed) {
    return { ok: false, status: 415, error: MISMATCH_ERROR }
  }

  return { ok: true, kind, mime: allowed.mime }
}
