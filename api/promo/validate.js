import { handlePromoValidateRequest } from '../../server/promoRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return nodeToFetch(handlePromoValidateRequest, request)
}

export default async function handler(req, res) {
  await handlePromoValidateRequest(req, res)
}
