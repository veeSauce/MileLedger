import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { deflateSync } from 'node:zlib'
import { createCanvas } from '@napi-rs/canvas'
import { handleScanRequest } from './scanDocument.mjs'
import { handleSessionRequest } from './sessionRequest.mjs'
import { resetMemoryScanCache, resetScanGuards } from './scanCache.mjs'
import { resetAuthRateLimits } from './authRateLimit.mjs'
import { readSession, resetSessions } from './session.mjs'
import { extractPdfTextFallback, pdfFailureMessage, pdfTextLooksClean, readPdf } from './preprocess.mjs'
import {
  buildScanRequest,
  classifyXaiFailure,
  getXaiCallCount,
  normalizeExtraction,
  parseGrossTripPrice,
  readXaiApiKey,
  resetXaiCallCount,
} from './xaiVision.mjs'
import { closeDb, sql } from './db.mjs'
import { costFromUsage, MAX_OUTPUT_TOKENS, resetSpendState, spentTodayUsd } from './xaiBudget.mjs'
import { MAX_IMAGE_EDGE } from './fileGuards.mjs'
import { downscaleImage } from './preprocess.mjs'

function listen() {
  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0]
    if (path === '/api/session') {
      void handleSessionRequest(req, res)
      return
    }
    void handleScanRequest(req, res)
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, url: `http://127.0.0.1:${address.port}` })
    })
  })
}

async function login(url) {
  const response = await fetch(`${url}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: 'owner@mileledger.demo', demo: true }),
  })
  const cookie = response.headers.get('set-cookie')?.split(';')[0] || ''
  if (!response.ok || !cookie) throw new Error('demo login should open a scan session')
  return cookie
}

async function post(url, { body, type, name, cookie, documentKind, documentText }) {
  const response = await fetch(`${url}/api/scan-document`, {
    method: 'POST',
    headers: {
      'Content-Type': type,
      'X-File-Name': encodeURIComponent(name),
      ...(documentKind ? { 'X-Document-Kind': documentKind } : {}),
      ...(documentText ? { 'X-Document-Text': encodeURIComponent(documentText) } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body,
  })
  const payload = await response.json()
  return { status: response.status, payload }
}

function pngBuffer(width = 640, height = 480, label = 'BILL OF LADING') {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#111111'
  context.font = '28px sans-serif'
  context.fillText(label, 24, 48)
  context.fillText('SHIP FROM Chicago IL', 24, 96)
  context.fillText('SHIP TO Dallas TX', 24, 140)
  return canvas.toBuffer('image/png')
}

function jpegBuffer(width = 900, height = 1200, label = 'RATE CONFIRMATION') {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#111111'
  context.font = '36px sans-serif'
  context.fillText(label, 40, 80)
  context.fillText('PICKUP Chicago IL', 40, 150)
  context.fillText('DELIVERY Dallas TX', 40, 210)
  context.fillText('TOTAL RATE 2450', 40, 280)
  return canvas.toBuffer('image/jpeg', 82)
}

function pdfBuffer(text, { compress = false, prefix = '' } = {}) {
  const lines = String(text).split('\n')
  const streamRaw = Buffer.from(lines.map((line, index) => `BT /F1 12 Tf 40 ${740 - index * 18} Td (${line}) Tj ET`).join('\n'))
  const stream = compress ? deflateSync(streamRaw) : streamRaw
  const filter = compress ? ' /Filter /FlateDecode' : ''
  const objects = [
    Buffer.from('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n'),
    Buffer.from('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n'),
    Buffer.from('3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n'),
    Buffer.concat([Buffer.from(`4 0 obj << /Length ${stream.length}${filter} >> stream\n`), stream, Buffer.from('\nendstream endobj\n')]),
    Buffer.from('5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n'),
  ]
  let body = Buffer.from(`${prefix}%PDF-1.4\n`)
  const offsets = [0]
  for (const object of objects) {
    offsets.push(body.length)
    body = Buffer.concat([body, object])
  }
  const xref = body.length
  let tail = `xref\n0 6\n0000000000 65535 f \n`
  for (let i = 1; i <= 5; i += 1) {
    tail += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  tail += `trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.concat([body, Buffer.from(tail)])
}

function scannedImagePdf() {
  const canvas = createCanvas(900, 1200)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, 900, 1200)
  context.fillStyle = '#111111'
  context.font = '36px sans-serif'
  context.fillText('RATE CONFIRMATION', 40, 80)
  context.fillText('PICKUP Chicago IL', 40, 150)
  context.fillText('DELIVERY Dallas TX', 40, 210)
  context.fillText('TOTAL RATE 2450', 40, 280)
  const jpeg = canvas.toBuffer('image/jpeg', 82)
  const objects = [
    Buffer.from('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n'),
    Buffer.from('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n'),
    Buffer.from('3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >> endobj\n'),
    Buffer.from('4 0 obj << /Length 44 >> stream\nq 612 0 0 792 0 0 cm /Im0 Do Q\nendstream endobj\n'),
    Buffer.concat([
      Buffer.from(
        `5 0 obj << /Type /XObject /Subtype /Image /Width 900 /Height 1200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >> stream\n`,
      ),
      jpeg,
      Buffer.from('\nendstream endobj\n'),
    ]),
  ]
  let body = Buffer.from('%PDF-1.4\n')
  const offsets = [0]
  for (const object of objects) {
    offsets.push(body.length)
    body = Buffer.concat([body, object])
  }
  const xref = body.length
  let tail = `xref\n0 6\n0000000000 65535 f \n`
  for (let i = 1; i <= 5; i += 1) {
    tail += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  tail += `trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.concat([body, Buffer.from(tail)])
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const { server, url } = await listen()
const previousKey = process.env.XAI_API_KEY
const previousMileledgerKey = process.env.MILELEDGER_XAI_API_KEY
const previousToramileKey = process.env.TORAMILE_XAI_API_KEY
delete process.env.XAI_API_KEY
delete process.env.MILELEDGER_XAI_API_KEY
delete process.env.TORAMILE_XAI_API_KEY
await resetScanGuards()
resetSessions()
await resetAuthRateLimits()
resetXaiCallCount()

try {
  const anonymous = await post(url, { body: pngBuffer(), type: 'image/png', name: 'bol.png' })
  assert(anonymous.status === 401 && anonymous.payload.apiCalled === false, 'scan without login should be rejected')
  assert(getXaiCallCount() === 0, 'unauthenticated scan must not call the API')

  process.env.XAI_API_KEY = 'old-shared-key'
  process.env.MILELEDGER_XAI_API_KEY = 'shared-session-key'
  assert(readXaiApiKey() === 'shared-session-key', 'MileLedger key should be preferred over the old xAI key')
  const issued = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `process.env.XAI_API_KEY = 'old-shared-key';
       process.env.MILELEDGER_XAI_API_KEY = 'shared-session-key';
       delete process.env.TORAMILE_XAI_API_KEY;
       const { issueSession } = await import('./server/session.mjs');
       process.stdout.write(issueSession('owner@mileledger.demo').cookie.split(';')[0]);`,
    ],
    { encoding: 'utf8', cwd: new URL('..', import.meta.url).pathname },
  )
  assert(issued.status === 0 && issued.stdout.startsWith('ml_session='), 'a second process should issue a scan session')
  assert(
    readSession({ headers: { cookie: issued.stdout.trim() } })?.contact === 'owner@mileledger.demo',
    'a session cookie should verify in another process when the API key is set',
  )
  delete process.env.MILELEDGER_XAI_API_KEY
  delete process.env.TORAMILE_XAI_API_KEY
  assert(readXaiApiKey() === 'old-shared-key', 'the old xAI key should be used when the MileLedger key is unset')
  delete process.env.XAI_API_KEY

  assert(classifyXaiFailure({ status: 401, message: 'Incorrect API key provided' }) === 'xAI API key is invalid', 'invalid key mapping')
  assert(
    classifyXaiFailure({ status: 402, message: 'Insufficient credits' }) === 'xAI API credit balance is empty',
    'credit mapping',
  )
  assert(
    classifyXaiFailure({ status: 403, message: 'Your API key does not have access to grok-4.3' }) ===
      'xAI API key lacks access to grok-4.3',
    'model permission mapping',
  )
  assert(parseGrossTripPrice('$2,450.00') === 2450, 'gross trip price should parse a dollar amount')
  assert(parseGrossTripPrice(null) == null, 'missing gross trip price should stay null')
  const normalizedRate = normalizeExtraction({
    origin: '1400 S Western Ave, Chicago, IL',
    destination: '2200 Irving Blvd, Dallas, TX',
    documentDate: '2026-12-29',
    grossTripPrice: 2450,
    confidence: 0.93,
    isShippingDoc: true,
  })
  assert(normalizedRate?.fromAddress.includes('Chicago') && normalizedRate.grossTripPrice === 2450, 'origin and gross trip price should normalize')
  assert(
    pdfTextLooksClean('RATE CONFIRMATION PICKUP 1400 S Western Ave Chicago IL DELIVERY 2200 Irving Blvd Dallas TX TOTAL RATE 2450'),
    'rate confirmation PDF text should be treated as readable',
  )
  assert(
    pdfTextLooksClean(
      'BILL OF LADING SHIP FROM 1400 S Western Ave Chicago IL 60608 SHIP TO 2200 Irving Blvd Dallas TX 75207',
    ),
    'bill of lading PDF text with street addresses should be treated as readable',
  )
  assert(!pdfTextLooksClean('BILL OF LADING SHIP FROM CHICAGO SHIP TO DALLAS freight'), 'sparse PDF text without street numbers should not take the text-only path')
  assert(!pdfTextLooksClean('@@@ ### $$$ %%% ^^^ &&& *** !!! ??? +++ ==='), 'garbled PDF text should not take the text-only path')
  assert(MAX_IMAGE_EDGE === 1100, 'server image edge should be 1100')
  assert(MAX_OUTPUT_TOKENS === 260, 'output token cap should leave room for long street addresses')
  assert(
    /export const MAX_IMAGE_EDGE = 1100/.test(readFileSync(new URL('../src/lib/fileGuards.ts', import.meta.url), 'utf8')),
    'client image edge should be 1100',
  )
  const textOnlyRequest = buildScanRequest({
    text: 'BILL OF LADING SHIP FROM 1400 S Western Ave Chicago IL SHIP TO 2200 Irving Blvd Dallas TX',
    image: null,
    documentKind: 'bill-of-lading',
  })
  assert(textOnlyRequest.max_tokens === 260, 'scan request should use the raised output token cap')
  assert(textOnlyRequest.reasoning_effort === 'none', 'scan request should keep reasoning disabled')
  assert(
    !(textOnlyRequest.messages[1].content || []).some((part) => part?.type === 'image_url'),
    'text-only scan request should not include an image',
  )
  const imageRequest = buildScanRequest({
    text: '',
    image: { mime: 'image/jpeg', buffer: Buffer.from('jpeg'), width: 1100, height: 1400 },
    documentKind: 'rate-confirmation',
  })
  assert(imageRequest.messages[1].content.some((part) => part?.image_url?.detail === 'auto'), 'image scans should use detail auto')
  const billed = costFromUsage(
    { prompt_tokens: 100, completion_tokens: 40, completion_tokens_details: { reasoning_tokens: 0 } },
    1,
  )
  assert(billed > 0 && billed < 1, 'usage cost should include prompt and completion tokens')
  assert(
    pdfFailureMessage({ name: 'PasswordException', message: 'No password given' }) === 'This PDF is password-protected.',
    'password-protected PDFs should return a specific error',
  )
  const compressedBytes = pdfBuffer(
    'RATE CONFIRMATION\nPICKUP 1400 S Western Ave Chicago IL\nDELIVERY 2200 Irving Blvd Dallas TX\nTOTAL RATE 2450',
    {
      compress: true,
      prefix: 'JUNK-BEFORE-HEADER\n',
    },
  )
  const compressed = await readPdf(compressedBytes)
  assert(compressed.mode === 'text' && compressed.text.includes('TOTAL RATE 2450'), 'compressed offset-header PDF should extract text')
  assert(
    extractPdfTextFallback(compressedBytes).includes('TOTAL RATE 2450'),
    'FlateDecode fallback should extract compressed PDF text',
  )
  const imagePdf = await readPdf(scannedImagePdf())
  assert(imagePdf.mode === 'image' && imagePdf.buffer?.length > 100, 'image-only PDF should render to a JPEG')

  const accountContact = `new-driver-${Date.now()}@example.com`
  await sql('delete from scan_accounts where contact = $1', ['new-driver@example.com'])
  const claimed = await fetch(`${url}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: accountContact, password: 'secret' }),
  })
  assert(claimed.status === 401, 'an unknown account must not receive a scan session')

  const created = await fetch(`${url}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: accountContact, password: 'secret', signup: true }),
  })
  assert(created.ok, 'signup should store the account before a scan session')
  const wrongPassword = await fetch(`${url}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: accountContact, password: 'nope' }),
  })
  assert(wrongPassword.status === 401, 'a wrong password must not open a scan session')
  await sql('delete from scan_accounts where contact = $1', [accountContact])

  const cookie = await login(url)
  const empty = await post(url, { body: Buffer.alloc(0), type: 'image/png', name: 'empty.png', cookie })
  assert(empty.status === 400 && /empty/i.test(empty.payload.error), 'empty file should be rejected')

  const renamed = await post(url, {
    body: Buffer.from('this is not an image'),
    type: 'image/jpeg',
    name: 'bol.jpg',
    cookie,
  })
  assert(renamed.status === 415, 'renamed text file should be rejected')
  assert(getXaiCallCount() === 0, 'renamed file must not call the API')

  const gif = Buffer.from('GIF89a............')
  const gifResult = await post(url, { body: gif, type: 'image/gif', name: 'bol.gif', cookie })
  assert(gifResult.status === 415, 'gif should be rejected')

  const mismatch = await post(url, { body: pngBuffer(), type: 'image/jpeg', name: 'bol.jpg', cookie })
  assert(mismatch.status === 415, 'png bytes labeled as jpeg should be rejected')

  const huge = Buffer.alloc(10 * 1024 * 1024 + 12, 1)
  huge[0] = 0xff
  huge[1] = 0xd8
  huge[2] = 0xff
  const oversized = await post(url, { body: huge, type: 'image/jpeg', name: 'huge.jpg', cookie })
  assert(oversized.status === 413, 'oversized file should be rejected')

  const corrupt = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02])
  const corruptResult = await post(url, { body: corrupt, type: 'image/png', name: 'bad.png', cookie })
  assert(corruptResult.status === 400, 'corrupt png should be rejected')

  const valid = await post(url, { body: pngBuffer(), type: 'image/png', name: 'bol.png', cookie })
  assert(valid.status === 200 && valid.payload.fallback === true, 'missing key should fall back')
  assert(getXaiCallCount() === 0, 'fallback must not call the API')

  const cleanPdf = await post(url, {
    body: pdfBuffer('BILL OF LADING\nSHIP FROM Chicago IL\nSHIP TO Dallas TX freight'),
    type: 'application/pdf',
    name: 'bol.pdf',
    cookie,
  })
  assert(cleanPdf.status === 200 && cleanPdf.payload.fallback === true, 'clean pdf should be accepted without a key')

  const wide = pngBuffer(2400, 900)
  const scaled = await downscaleImage(wide, 'image/png')
  assert(Math.max(scaled.width, scaled.height) <= MAX_IMAGE_EDGE, 'large photos should be downscaled')

  process.env.XAI_API_KEY = 'old-test-key'
  process.env.MILELEDGER_XAI_API_KEY = 'test-key'
  delete process.env.XAI_MAX_COST_PER_SCAN_USD
  delete process.env.XAI_DAILY_SPEND_LIMIT_USD
  await resetScanGuards()
  resetSessions()
  resetXaiCallCount()
  await resetSpendState()
  const visionCookie = await login(url)
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  let lastRequest = null
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('api.x.ai')) {
      fetchCalls += 1
      lastRequest = JSON.parse(String(init?.body || '{}'))
      assert(String(init?.headers?.Authorization || '') === 'Bearer test-key', 'scan should send the preferred MileLedger key')
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '```json\n{"fromAddress":"1400 S Western Ave, Chicago, IL","toAddress":"2200 Irving Blvd, Dallas, TX","shipper":"Midwest Steel","consignee":"Lone Star","documentDate":"2026-12-29","bolNumber":"ML-18422","confidence":0.92,"isShippingDoc":true}\n```',
              },
            },
          ],
          usage: { prompt_tokens: 1200, completion_tokens: 80 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return originalFetch(input, init)
  }

  const image = pngBuffer()
  const first = await post(url, { body: image, type: 'image/png', name: 'bol.png', cookie: visionCookie })
  assert(first.status === 200 && first.payload.fromAddress.includes('Chicago'), 'vision scan should return addresses')
  assert(lastRequest?.model === 'grok-4.3', 'scan request should use grok-4.3')
  assert(lastRequest?.reasoning_effort === 'none', 'scan request should disable reasoning')
  assert(lastRequest?.max_tokens === 260, 'scan request should cap output tokens')
  assert(
    (lastRequest?.messages?.[1]?.content || []).some((part) => part?.image_url?.detail === 'auto'),
    'image scans should send detail auto',
  )
  assert(lastRequest?.messages?.[0]?.role === 'system' && lastRequest?.messages?.[1]?.role === 'user', 'scan request should use system and user prompts')
  assert((await spentTodayUsd()) > 0, 'successful scan should record token spend')
  const second = await post(url, { body: image, type: 'image/png', name: 'bol.png', cookie: visionCookie })
  assert(second.payload.cached === true, 'repeat upload should use the dedupe cache')
  assert(fetchCalls === 1, 'repeat upload must not call the API again')

  const blocked = await post(url, {
    body: Buffer.from('still not an image'),
    type: 'image/png',
    name: 'notes.png',
    cookie: visionCookie,
  })
  assert(blocked.status === 415, 'wrong type stays blocked when a key is set')
  assert(fetchCalls === 1, 'wrong type must not call the API')

  process.env.XAI_DAILY_SPEND_LIMIT_USD = '0'
  await resetScanGuards()
  const limited = await post(url, {
    body: pngBuffer(640, 480, 'SECOND BILL OF LADING'),
    type: 'image/png',
    name: 'second.png',
    cookie: visionCookie,
  })
  assert(limited.status === 200 && limited.payload.fallback === true, 'daily spend limit should fall back without calling xAI')
  assert(fetchCalls === 1, 'daily spend limit must not call the API')

  delete process.env.XAI_DAILY_SPEND_LIMIT_USD
  process.env.XAI_MAX_COST_PER_SCAN_USD = '0'
  await resetScanGuards()
  const overScanBudget = await post(url, {
    body: pngBuffer(640, 480, 'THIRD BILL OF LADING'),
    type: 'image/png',
    name: 'third.png',
    cookie: visionCookie,
  })
  assert(overScanBudget.payload.fallback === true, 'per-scan budget should fall back without calling xAI')
  assert(fetchCalls === 1, 'per-scan budget must not call the API')

  delete process.env.XAI_MAX_COST_PER_SCAN_USD
  await resetSpendState()
  const failures = [
    {
      status: 401,
      body: { error: { message: 'Incorrect API key provided: test-key' } },
      reason: 'xAI API key is invalid',
      label: 'INVALID KEY BILL',
    },
    {
      status: 402,
      body: { error: { message: 'Insufficient credits on this account' } },
      reason: 'xAI API credit balance is empty',
      label: 'NO CREDIT BILL',
    },
    {
      status: 403,
      body: { error: { message: 'API key does not have permission for grok-4.3' } },
      reason: 'xAI API key lacks access to grok-4.3',
      label: 'NO MODEL BILL',
    },
  ]
  for (const failure of failures) {
    await resetScanGuards()
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('api.x.ai')) {
        fetchCalls += 1
        return new Response(JSON.stringify(failure.body), {
          status: failure.status,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return originalFetch(input, init)
    }
    const failed = await post(url, {
      body: pngBuffer(640, 480, failure.label),
      type: 'image/png',
      name: `${failure.status}.png`,
      cookie: visionCookie,
    })
    assert(failed.status === 502 && failed.payload.error === failure.reason, `xAI ${failure.status} should surface ${failure.reason}`)
    assert(!JSON.stringify(failed.payload).includes('test-key'), 'scan errors must not include the API key')
  }

  await resetScanGuards()
  await resetSpendState()
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('api.x.ai')) {
      fetchCalls += 1
      lastRequest = JSON.parse(String(init?.body || '{}'))
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"origin":"1400 S Western Ave, Chicago, IL 60608","destination":"2200 Irving Blvd, Dallas, TX 75207","fromAddress":"1400 S Western Ave, Chicago, IL 60608","toAddress":"2200 Irving Blvd, Dallas, TX 75207","shipper":"Midwest Steel","consignee":"Lone Star Distribution","documentDate":"2026-12-29","bolNumber":"RC-18422","grossTripPrice":2450,"confidence":0.94,"isShippingDoc":true}',
              },
            },
          ],
          usage: {
            prompt_tokens: 900,
            completion_tokens: 70,
            prompt_tokens_details: { cached_tokens: 12 },
            completion_tokens_details: { reasoning_tokens: 0 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return originalFetch(input, init)
  }
  const ratePdf = await post(url, {
    body: pdfBuffer(
      'RATE CONFIRMATION\nPICKUP 1400 S Western Ave Chicago IL\nDELIVERY 2200 Irving Blvd Dallas TX\nTOTAL RATE 2450',
      { compress: true },
    ),
    type: 'application/pdf',
    name: 'rate-confirmation.pdf',
    cookie: visionCookie,
    documentKind: 'rate-confirmation',
  })
  assert(ratePdf.status === 200 && ratePdf.payload.fromAddress.includes('Chicago'), 'rate confirmation PDF should return From')
  assert(ratePdf.payload.toAddress.includes('Dallas'), 'rate confirmation PDF should return To')
  assert(ratePdf.payload.grossTripPrice === 2450, 'rate confirmation PDF should return the extracted gross trip price')
  assert(ratePdf.payload.fromAddress.includes('60608'), 'rate confirmation PDF should keep the pickup ZIP')
  assert(ratePdf.payload.toAddress.includes('75207'), 'rate confirmation PDF should keep the delivery ZIP')
  assert(ratePdf.payload.grossTripPrice !== 1800, 'rate confirmation scan must not invent a 1800 placeholder')
  assert(
    JSON.stringify(lastRequest?.messages?.[1]?.content || []).includes('TOTAL RATE 2450'),
    'text rate confirmation PDF should send extracted PDF text to grok-4.3',
  )
  assert(
    !(lastRequest?.messages?.[1]?.content || []).some((part) => part?.type === 'image_url'),
    'digital rate confirmation PDF should send text only and no rendered image',
  )
  assert(
    String(lastRequest?.messages?.[1]?.content?.[0]?.text || '').includes('Rate Confirmation'),
    'rate confirmation scans should ask grok-4.3 to read a rate confirmation',
  )

  await resetScanGuards()
  const scannedPdf = await post(url, {
    body: scannedImagePdf(),
    type: 'application/pdf',
    name: 'scanned-rate-confirmation.pdf',
    cookie: visionCookie,
    documentKind: 'rate-confirmation',
  })
  assert(scannedPdf.status === 200 && scannedPdf.payload.fromAddress.includes('Chicago'), 'scanned rate confirmation PDF should return From')
  assert(scannedPdf.payload.toAddress.includes('Dallas'), 'scanned rate confirmation PDF should return To')
  assert(scannedPdf.payload.grossTripPrice === 2450, 'scanned rate confirmation PDF should return the extracted gross trip price')
  assert(scannedPdf.payload.fromAddress.includes('60608'), 'scanned rate confirmation PDF should keep the pickup ZIP')
  assert(scannedPdf.payload.toAddress.includes('75207'), 'scanned rate confirmation PDF should keep the delivery ZIP')
  assert(
    (lastRequest?.messages?.[1]?.content || []).some((part) => part?.type === 'image_url'),
    'scanned rate confirmation PDF should send a rendered page image to grok-4.3',
  )

  await resetScanGuards()
  const renderedJpeg = await post(url, {
    body: jpegBuffer(),
    type: 'image/jpeg',
    name: 'document.jpg',
    cookie: visionCookie,
    documentKind: 'rate-confirmation',
    documentText: 'RATE CONFIRMATION PICKUP Chicago IL DELIVERY Dallas TX TOTAL RATE 2450',
  })
  assert(renderedJpeg.status === 200 && renderedJpeg.payload.grossTripPrice === 2450, 'rendered PDF page image should scan')
  assert(renderedJpeg.payload.fromAddress.includes('1400 S Western Ave'), 'image scan should keep the pickup street address')
  assert(renderedJpeg.payload.toAddress.includes('2200 Irving Blvd'), 'image scan should keep the delivery street address')
  assert(
    JSON.stringify(lastRequest?.messages?.[1]?.content || []).includes('TOTAL RATE 2450'),
    'rendered PDF upload should send extracted PDF text with the page image',
  )
  assert(
    (lastRequest?.messages?.[1]?.content || []).some((part) => part?.type === 'image_url'),
    'rendered PDF upload should send the page image to grok-4.3',
  )

  await resetScanGuards()
  const bolPdf = await post(url, {
    body: pdfBuffer(
      'BILL OF LADING\nSHIPPER Midwest Steel\nSHIP FROM 1400 S Western Ave Chicago IL 60608\nCONSIGNEE Lone Star Distribution\nSHIP TO 2200 Irving Blvd Dallas TX 75207',
    ),
    type: 'application/pdf',
    name: 'bill-of-lading.pdf',
    cookie: visionCookie,
    documentKind: 'bill-of-lading',
  })
  assert(bolPdf.status === 200 && bolPdf.payload.fromAddress.includes('1400 S Western Ave'), 'digital BOL PDF should return the ship-from street address')
  assert(bolPdf.payload.toAddress.includes('2200 Irving Blvd'), 'digital BOL PDF should return the ship-to street address')
  assert(bolPdf.payload.fromAddress.includes('60608') && bolPdf.payload.toAddress.includes('75207'), 'digital BOL PDF should keep both ZIP codes')
  assert(
    !(lastRequest?.messages?.[1]?.content || []).some((part) => part?.type === 'image_url'),
    'digital bill of lading PDF should send text only and no rendered image',
  )

  await resetScanGuards()
  let textOnlyAttempts = 0
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('api.x.ai')) {
      fetchCalls += 1
      lastRequest = JSON.parse(String(init?.body || '{}'))
      const hasImage = (lastRequest?.messages?.[1]?.content || []).some((part) => part?.type === 'image_url')
      textOnlyAttempts += 1
      if (!hasImage) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '{"fromAddress":"","toAddress":"","confidence":0.2,"isShippingDoc":false}',
                },
              },
            ],
            usage: { prompt_tokens: 400, completion_tokens: 30 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"fromAddress":"1400 S Western Ave, Chicago, IL 60608","toAddress":"2200 Irving Blvd, Dallas, TX 75207","shipper":"Midwest Steel","consignee":"Lone Star Distribution","documentDate":"2026-12-29","grossTripPrice":2450,"confidence":0.93,"isShippingDoc":true}',
              },
            },
          ],
          usage: { prompt_tokens: 1100, completion_tokens: 80 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return originalFetch(input, init)
  }
  const fallbackPdf = await post(url, {
    body: pdfBuffer(
      'RATE CONFIRMATION\nPICKUP 1400 S Western Ave Chicago IL 60608\nDELIVERY 2200 Irving Blvd Dallas TX 75207\nTOTAL RATE 2450',
    ),
    type: 'application/pdf',
    name: 'rate-fallback.pdf',
    cookie: visionCookie,
    documentKind: 'rate-confirmation',
  })
  assert(fallbackPdf.status === 200 && fallbackPdf.payload.fromAddress.includes('Chicago'), 'failed text-only PDF extraction should fall back to the rendered image')
  assert(fallbackPdf.payload.toAddress.includes('Dallas'), 'image fallback should still return the delivery address')
  assert(fallbackPdf.payload.grossTripPrice === 2450, 'image fallback should still return grossTripPrice')
  assert(textOnlyAttempts === 2, 'text-only failure should retry once with the rendered PDF image')
  assert(
    (lastRequest?.messages?.[1]?.content || []).some((part) => part?.type === 'image_url'),
    'PDF fallback scan should send the rendered page image',
  )

  await resetScanGuards()
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('api.x.ai')) {
      fetchCalls += 1
      lastRequest = JSON.parse(String(init?.body || '{}'))
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"fromAddress":"1400 S Western Ave, Chicago, IL 60608","toAddress":"2200 Irving Blvd, Dallas, TX 75207","documentDate":"2026-12-29","grossTripPrice":2450,"confidence":0.94,"isShippingDoc":true}',
              },
            },
          ],
          usage: { prompt_tokens: 880, completion_tokens: 72 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return originalFetch(input, init)
  }
  const cachePdf = pdfBuffer(
    'RATE CONFIRMATION\nPICKUP 1400 S Western Ave Chicago IL 60608\nDELIVERY 2200 Irving Blvd Dallas TX 75207\nTOTAL RATE 2450\nLOAD CACHE-1',
    { compress: true },
  )
  const callsBeforeCache = fetchCalls
  const cachedFirst = await post(url, {
    body: cachePdf,
    type: 'application/pdf',
    name: 'cached-rate.pdf',
    cookie: visionCookie,
    documentKind: 'rate-confirmation',
  })
  assert(cachedFirst.status === 200 && cachedFirst.payload.apiCalled === true, 'first cached PDF scan should call xAI')
  resetMemoryScanCache()
  const cachedSecond = await post(url, {
    body: cachePdf,
    type: 'application/pdf',
    name: 'cached-rate.pdf',
    cookie: visionCookie,
    documentKind: 'rate-confirmation',
  })
  assert(cachedSecond.payload.cached === true, 'repeat PDF upload should hit the Postgres scan cache')
  assert(cachedSecond.payload.apiCalled === false, 'Postgres cache hit must not call xAI')
  assert(cachedSecond.payload.fromAddress.includes('Chicago'), 'Postgres cache should return the stored pickup address')
  assert(cachedSecond.payload.grossTripPrice === 2450, 'Postgres cache should return the stored gross trip price')
  assert(fetchCalls === callsBeforeCache + 1, 'Postgres-backed SHA-256 cache must skip the second xAI call')
  const otherKind = await post(url, {
    body: cachePdf,
    type: 'application/pdf',
    name: 'cached-rate.pdf',
    cookie: visionCookie,
    documentKind: 'bill-of-lading',
  })
  assert(otherKind.payload.apiCalled === true, 'the same file with a different document kind should miss the cache')
  assert(fetchCalls === callsBeforeCache + 2, 'document kind must be part of the scan cache key')

  globalThis.fetch = originalFetch
  console.log(JSON.stringify({ ok: true, fetchCalls, xaiCalls: getXaiCallCount() }))
} finally {
  if (previousKey) process.env.XAI_API_KEY = previousKey
  else delete process.env.XAI_API_KEY
  if (previousMileledgerKey) process.env.MILELEDGER_XAI_API_KEY = previousMileledgerKey
  else delete process.env.MILELEDGER_XAI_API_KEY
  if (previousToramileKey) process.env.TORAMILE_XAI_API_KEY = previousToramileKey
  else delete process.env.TORAMILE_XAI_API_KEY
  delete process.env.XAI_MAX_COST_PER_SCAN_USD
  delete process.env.XAI_DAILY_SPEND_LIMIT_USD
  await resetSpendState()
  server.closeAllConnections?.()
  server.close()
  await closeDb()
}
