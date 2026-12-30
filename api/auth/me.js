import { handleMeRequest } from '../../server/billingRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function GET(request) {
  return nodeToFetch(handleMeRequest, request)
}

export default async function handler(req, res) {
  await handleMeRequest(req, res)
}
