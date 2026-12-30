import { requirePaidAccount } from './billing.mjs'
import { ledgerHasData, readLedger, writeLedger } from './accountData.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { sameOriginRequest } from './session.mjs'

export async function handleAccountDataRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'PUT') {
    sendJson(res, 405, { ok: false, error: 'Read or save account data with GET or PUT.' })
    return
  }
  if (req.method === 'PUT' && !sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Log in before saving account data.' })
    return
  }
  const paid = await requirePaidAccount(req)
  if (!paid.ok) {
    sendJson(res, paid.status, { ok: false, error: paid.error })
    return
  }
  if (paid.demo) {
    sendJson(res, 200, { ok: true, demo: true, ledger: null })
    return
  }
  const accountId = paid.account?.id
  if (!accountId) {
    sendJson(res, 401, { ok: false, error: 'Log in before opening account data.' })
    return
  }
  try {
    if (req.method === 'GET') {
      const ledger = await readLedger(accountId)
      sendJson(res, 200, { ok: true, ledger, empty: !ledgerHasData(ledger) })
      return
    }
    const body = await readJson(req, 1_000_000)
    const ledger = await writeLedger(accountId, body?.ledger || body)
    sendJson(res, 200, { ok: true, ledger })
  } catch (error) {
    sendJson(res, error.status || 400, {
      ok: false,
      error: error.status === 413 ? 'Request is too large.' : error.publicMessage || 'Could not save account data.',
    })
  }
}
