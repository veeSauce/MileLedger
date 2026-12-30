import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleAccountDataRequest } from './accountDataRequest.mjs'
import { handleAuthRequest } from './authRequest.mjs'
import {
  handleCreateCheckoutRequest,
  handleMeRequest,
  handleVerifySessionRequest,
} from './billingRequest.mjs'
import { handleDieselPriceRequest } from './dieselPrice.mjs'
import {
  handleAppleCallbackRequest,
  handleAppleStartRequest,
  handleGoogleCallbackRequest,
  handleGoogleStartRequest,
  handleOauthCompleteRequest,
  handleOauthPendingRequest,
  handleOauthProvidersRequest,
} from './oauthRequest.mjs'
import { handlePromoRedeemRequest, handlePromoValidateRequest } from './promoRequest.mjs'
import { handleScanRequest } from './scanDocument.mjs'
import { handleSessionRequest } from './sessionRequest.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const port = Number(process.env.PORT || 43123)

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

function safeFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0] || '/')
  const relative = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '')
  const target = join(dist, relative === '/' ? 'index.html' : relative)
  if (!target.startsWith(dist)) return null
  return target
}

const server = createServer((req, res) => {
  const path = req.url?.split('?')[0] || '/'
  if (path === '/api/scan-document') {
    void handleScanRequest(req, res)
    return
  }
  if (path === '/api/session') {
    void handleSessionRequest(req, res)
    return
  }
  if (path === '/api/auth/signup') {
    void handleAuthRequest(req, res, true)
    return
  }
  if (path === '/api/auth/login') {
    void handleAuthRequest(req, res, false)
    return
  }
  if (path === '/api/auth/me') {
    void handleMeRequest(req, res)
    return
  }
  if (path === '/api/billing/create-checkout-session') {
    void handleCreateCheckoutRequest(req, res)
    return
  }
  if (path === '/api/billing/verify-session') {
    void handleVerifySessionRequest(req, res)
    return
  }
  if (path === '/api/diesel-price') {
    void handleDieselPriceRequest(req, res)
    return
  }
  if (path === '/api/auth/providers') {
    void handleOauthProvidersRequest(req, res)
    return
  }
  if (path === '/api/auth/google/start') {
    void handleGoogleStartRequest(req, res)
    return
  }
  if (path === '/api/auth/google/callback') {
    void handleGoogleCallbackRequest(req, res)
    return
  }
  if (path === '/api/auth/apple/start') {
    void handleAppleStartRequest(req, res)
    return
  }
  if (path === '/api/auth/apple/callback') {
    void handleAppleCallbackRequest(req, res)
    return
  }
  if (path === '/api/auth/oauth/pending') {
    void handleOauthPendingRequest(req, res)
    return
  }
  if (path === '/api/auth/oauth/complete') {
    void handleOauthCompleteRequest(req, res)
    return
  }
  if (path === '/api/promo/validate') {
    void handlePromoValidateRequest(req, res)
    return
  }
  if (path === '/api/promo/redeem') {
    void handlePromoRedeemRequest(req, res)
    return
  }
  if (path === '/api/account/data') {
    void handleAccountDataRequest(req, res)
    return
  }

  const file = safeFile(path)
  const chosen = file && existsSync(file) && statSync(file).isFile() ? file : join(dist, 'index.html')
  if (!existsSync(chosen)) {
    res.statusCode = 404
    res.end('Not found')
    return
  }
  res.statusCode = 200
  res.setHeader('Content-Type', TYPES[extname(chosen)] || 'application/octet-stream')
  createReadStream(chosen).pipe(res)
})

server.listen(port, '0.0.0.0', () => {
  console.log(`MileLedger listening on ${port}`)
})
