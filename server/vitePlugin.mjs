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

function attach(server) {
  server.middlewares.use((req, res, next) => {
    const path = req.url?.split('?')[0]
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
    next()
  })
}

export function scanApiPlugin() {
  return {
    name: 'mileledger-scan-api',
    configureServer: attach,
    configurePreviewServer: attach,
  }
}
