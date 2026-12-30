import { handleCreateCheckoutRequest } from '../../server/billingRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return nodeToFetch(handleCreateCheckoutRequest, request)
}

export default async function handler(req, res) {
  await handleCreateCheckoutRequest(req, res)
}
