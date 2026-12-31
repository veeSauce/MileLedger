import { accessPayload } from './access.mjs'
import { assertAuthAllowed, recordAuthFailure, recordAuthSuccess } from './authRateLimit.mjs'
import { issueSession, readSession, sameOriginRequest } from './session.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { lookupPromoCode, redeemPromoAccount, redeemPromoForContact } from './promo.mjs'
import { sanitizePromoBody } from './security/sanitize.mjs'

export async function handlePromoValidateRequest(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Validate a promo code with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Open MileLedger to use a promo code.' })
    return
  }
  try {
    const body = sanitizePromoBody(await readJson(req))
    const allowed = await assertAuthAllowed(req, '')
    res.rateLimit = allowed
    if (!allowed.ok) {
      sendJson(res, allowed.status, { ok: false, error: allowed.error })
      return
    }
    const promo = await lookupPromoCode(body?.code)
    if (!promo.ok) {
      sendJson(res, promo.status, { ok: false, error: promo.error })
      return
    }
    sendJson(res, 200, { ok: true, code: promo.code, days: promo.days })
  } catch (error) {
    sendJson(res, error.status || 400, {
      ok: false,
      error: error.status === 413 ? 'Request is too large.' : error.publicMessage || 'Could not check that promo code.',
    })
  }
}

export async function handlePromoRedeemRequest(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Redeem a promo code with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Open MileLedger to use a promo code.' })
    return
  }
  try {
    const body = sanitizePromoBody(await readJson(req))
    const existingSession = readSession(req)
    if (existingSession && !body?.password) {
      const allowed = await assertAuthAllowed(req, existingSession.contact)
      res.rateLimit = allowed
      if (!allowed.ok) {
        sendJson(res, allowed.status, { ok: false, error: allowed.error })
        return
      }
      const redeemed = await redeemPromoForContact(existingSession.contact, body?.code)
      if (!redeemed.ok) {
        sendJson(res, redeemed.status, { ok: false, error: redeemed.error })
        return
      }
      const access = accessPayload(redeemed.account, existingSession.contact)
      sendJson(res, 200, {
        ok: true,
        contact: existingSession.contact,
        id: access.id,
        role: access.role,
        hasActiveAccess: access.hasActiveAccess,
        paidAt: access.paidAt,
        accessExpiresAt: access.accessExpiresAt,
        accessSource: access.accessSource,
        promoRedeemed: access.promoRedeemed,
      })
      return
    }
    const contact = String(body?.contact || '')
    const allowed = await assertAuthAllowed(req, contact)
    res.rateLimit = allowed
    if (!allowed.ok) {
      sendJson(res, allowed.status, { ok: false, error: allowed.error })
      return
    }
    const redeemed = await redeemPromoAccount(body || {})
    if (!redeemed.ok) {
      await recordAuthFailure(contact)
      sendJson(res, redeemed.status, { ok: false, error: redeemed.error })
      return
    }
    await recordAuthSuccess(redeemed.contact)
    const session = issueSession(redeemed.contact, req)
    const access = accessPayload(redeemed.account, redeemed.contact)
    sendJson(
      res,
      200,
      {
        ok: true,
        contact: redeemed.contact,
        id: access.id,
        role: redeemed.role,
        hasActiveAccess: access.hasActiveAccess,
        paidAt: access.paidAt,
        accessExpiresAt: access.accessExpiresAt,
        accessSource: access.accessSource,
        promoRedeemed: access.promoRedeemed,
      },
      session.cookie,
    )
  } catch (error) {
    sendJson(res, error.status || 400, {
      ok: false,
      error: error.status === 413 ? 'Request is too large.' : error.publicMessage || 'Could not redeem that promo code.',
    })
  }
}
