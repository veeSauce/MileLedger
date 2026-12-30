import {
  handleAdminLoginRequest,
  handleAdminLogoutRequest,
  handleAdminReminderRequest,
  handleAdminStatsRequest,
} from './adminRequest.mjs'
import { handleAccountDataRequest } from './accountDataRequest.mjs'
import { handleAuthRequest } from './authRequest.mjs'
import {
  handleCreateCheckoutRequest,
  handleMeRequest,
  handleVerifySessionRequest,
} from './billingRequest.mjs'
import { handleDieselPriceRequest } from './dieselPrice.mjs'
import {
  handleGoogleCallbackRequest,
  handleGoogleStartRequest,
  handleOauthCompleteRequest,
  handleOauthPendingRequest,
  handleOauthProvidersRequest,
} from './oauthRequest.mjs'
import { handleCronExpiryRemindersRequest } from './cronRequest.mjs'
import { handlePromoRedeemRequest, handlePromoValidateRequest } from './promoRequest.mjs'
import { handleScanRequest } from './scanDocument.mjs'
import { handleSessionRequest } from './sessionRequest.mjs'

const REWRITE_PATH_PARAM = '__ml_path'

function headerValue(headers, name) {
  if (!headers) return ''
  const raw = headers[name] ?? headers[name.toLowerCase()]
  if (Array.isArray(raw)) return String(raw[0] || '')
  return raw == null ? '' : String(raw)
}

function firstHeader(headers, names) {
  for (const name of names) {
    const value = headerValue(headers, name).trim()
    if (value) return value
  }
  return ''
}

function splitUrl(raw) {
  const value = String(raw || '/')
  try {
    const url = value.startsWith('http://') || value.startsWith('https://')
      ? new URL(value)
      : new URL(value, 'http://127.0.0.1')
    return { pathname: url.pathname || '/', search: url.search || '', searchParams: url.searchParams }
  } catch {
    const [pathname, query = ''] = value.split('?')
    return {
      pathname: pathname || '/',
      search: query ? `?${query}` : '',
      searchParams: new URLSearchParams(query),
    }
  }
}

function isRewrittenApiPath(pathname) {
  return (
    pathname === '/' ||
    pathname === '/api' ||
    pathname === '/api/' ||
    pathname === '/api/index' ||
    pathname === '/api/index.js'
  )
}

function normalizeApiPath(pathname) {
  const path = String(pathname || '/')
  if (path.startsWith('/api/')) return path
  if (path.startsWith('/')) return `/api${path}`
  return `/api/${path}`
}

function joinPathAndSearch(pathname, searchParams) {
  const query = searchParams.toString()
  return query ? `${pathname}?${query}` : pathname
}

export function apiPathname(url) {
  return splitUrl(url).pathname
}

export function restoreOriginalApiUrl(req) {
  const current = splitUrl(req.url || '/')
  const searchParams = new URLSearchParams(current.searchParams)
  const captured = searchParams.get(REWRITE_PATH_PARAM)
  if (captured != null) searchParams.delete(REWRITE_PATH_PARAM)

  let pathname = current.pathname
  if (isRewrittenApiPath(pathname) && captured) {
    pathname = normalizeApiPath(captured.startsWith('api/') ? `/${captured}` : captured)
  } else if (isRewrittenApiPath(pathname)) {
    const headerUrl = firstHeader(req.headers, [
      'x-forwarded-uri',
      'x-original-uri',
      'x-rewrite-url',
      'x-invoke-path',
    ])
    if (headerUrl) {
      const header = splitUrl(headerUrl)
      if (header.pathname.startsWith('/api/') && !isRewrittenApiPath(header.pathname)) {
        pathname = header.pathname
        if (![...searchParams.keys()].length && header.searchParams.toString()) {
          for (const [key, value] of header.searchParams.entries()) {
            searchParams.append(key, value)
          }
        }
      }
    }
  }

  req.url = joinPathAndSearch(pathname, searchParams)
  return req.url
}

function sendNotFound(res) {
  res.statusCode = 404
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify({ ok: false, error: 'Not found' }))
}

export async function handleApiRequest(req, res) {
  const path = apiPathname(req.url)
  if (path === '/api/scan-document') {
    await handleScanRequest(req, res)
    return true
  }
  if (path === '/api/session') {
    await handleSessionRequest(req, res)
    return true
  }
  if (path === '/api/auth/signup') {
    await handleAuthRequest(req, res, true)
    return true
  }
  if (path === '/api/auth/login') {
    await handleAuthRequest(req, res, false)
    return true
  }
  if (path === '/api/auth/me') {
    await handleMeRequest(req, res)
    return true
  }
  if (path === '/api/billing/create-checkout-session') {
    await handleCreateCheckoutRequest(req, res)
    return true
  }
  if (path === '/api/billing/verify-session') {
    await handleVerifySessionRequest(req, res)
    return true
  }
  if (path === '/api/diesel-price') {
    await handleDieselPriceRequest(req, res)
    return true
  }
  if (path === '/api/auth/providers') {
    await handleOauthProvidersRequest(req, res)
    return true
  }
  if (path === '/api/auth/google/start') {
    await handleGoogleStartRequest(req, res)
    return true
  }
  if (path === '/api/auth/google/callback') {
    await handleGoogleCallbackRequest(req, res)
    return true
  }
  if (path === '/api/auth/oauth/pending') {
    await handleOauthPendingRequest(req, res)
    return true
  }
  if (path === '/api/auth/oauth/complete') {
    await handleOauthCompleteRequest(req, res)
    return true
  }
  if (path === '/api/promo/validate') {
    await handlePromoValidateRequest(req, res)
    return true
  }
  if (path === '/api/promo/redeem') {
    await handlePromoRedeemRequest(req, res)
    return true
  }
  if (path === '/api/account/data') {
    await handleAccountDataRequest(req, res)
    return true
  }
  if (path === '/api/admin/login') {
    await handleAdminLoginRequest(req, res)
    return true
  }
  if (path === '/api/admin/logout') {
    await handleAdminLogoutRequest(req, res)
    return true
  }
  if (path === '/api/admin/stats') {
    await handleAdminStatsRequest(req, res)
    return true
  }
  if (path === '/api/admin/send-expiry-reminders') {
    await handleAdminReminderRequest(req, res)
    return true
  }
  if (path === '/api/cron/expiry-reminders') {
    await handleCronExpiryRemindersRequest(req, res)
    return true
  }
  if (path.startsWith('/api/') || path === '/api') {
    sendNotFound(res)
    return true
  }
  return false
}

export { REWRITE_PATH_PARAM }
