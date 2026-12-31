export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_EDGE = 1100
export const JPEG_QUALITY = 0.85
export const FILE_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf'

export const TYPE_ERROR = 'Upload a JPEG, PNG, WebP, or PDF file.'
export const MISMATCH_ERROR = 'The file type does not match its contents. Upload a JPEG, PNG, WebP, or PDF.'
export const EMPTY_ERROR = 'That file is empty.'
export const SIZE_ERROR = 'That file is larger than 10 MB.'
export const CORRUPT_ERROR = 'That file could not be read. Please try a clearer JPEG, PNG, WebP, or PDF.'
export const PDF_PASSWORD_ERROR = 'This PDF is password-protected.'

type FileKind = 'jpeg' | 'png' | 'webp' | 'pdf'

const KINDS: Record<FileKind, { mime: string; exts: string[] }> = {
  jpeg: { mime: 'image/jpeg', exts: ['.jpg', '.jpeg'] },
  png: { mime: 'image/png', exts: ['.png'] },
  webp: { mime: 'image/webp', exts: ['.webp'] },
  pdf: { mime: 'application/pdf', exts: ['.pdf'] },
}

function extensionOf(filename: string): string {
  const lower = filename.trim().toLowerCase()
  const dot = lower.lastIndexOf('.')
  return dot >= 0 ? lower.slice(dot) : ''
}

function detectKind(bytes: Uint8Array): FileKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp'
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 1024)))
  if (head.includes('%PDF-')) return 'pdf'
  return null
}

export async function validateClientFile(file: File): Promise<{ ok: true; kind: FileKind; mime: string } | { ok: false; error: string }> {
  if (!file || file.size === 0) return { ok: false, error: EMPTY_ERROR }
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: SIZE_ERROR }

  const header = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const kind = detectKind(header)
  if (!kind) return { ok: false, error: TYPE_ERROR }

  const allowed = KINDS[kind]
  const mime = file.type.trim().toLowerCase()
  const ext = extensionOf(file.name)
  const mimeOk = !mime || mime === 'application/octet-stream' || mime === allowed.mime || (kind === 'jpeg' && mime === 'image/jpg')
  const extOk = !ext || allowed.exts.includes(ext)
  if (!mimeOk || !extOk) return { ok: false, error: MISMATCH_ERROR }

  if (kind !== 'pdf') {
    try {
      const bitmap = await createImageBitmap(file)
      const readable = bitmap.width >= 8 && bitmap.height >= 8
      bitmap.close()
      if (!readable) return { ok: false, error: CORRUPT_ERROR }
    } catch {
      return { ok: false, error: CORRUPT_ERROR }
    }
  }

  return { ok: true, kind, mime: allowed.mime }
}

export async function hashFile(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function downscaleImageFile(file: File, mime: string): Promise<{ blob: Blob; filename: string; mime: string }> {
  const bitmap = await createImageBitmap(file)
  const longest = Math.max(bitmap.width, bitmap.height)
  if (longest <= MAX_IMAGE_EDGE) {
    bitmap.close()
    return { blob: file, filename: file.name, mime }
  }
  const scale = MAX_IMAGE_EDGE / longest
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close()
    throw new Error(CORRUPT_ERROR)
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const outputMime = mime === 'image/png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (value) => {
        if (value) resolve(value)
        else reject(new Error(CORRUPT_ERROR))
      },
      outputMime,
      JPEG_QUALITY,
    )
  })
  const filename = outputMime === 'image/png' ? 'document.png' : 'document.jpg'
  return { blob, filename, mime: outputMime }
}
