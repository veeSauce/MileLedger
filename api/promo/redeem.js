import { handlePromoRedeemRequest } from '../../server/promoRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return nodeToFetch(handlePromoRedeemRequest, request)
}

export default async function handler(req, res) {
  await handlePromoRedeemRequest(req, res)
}
