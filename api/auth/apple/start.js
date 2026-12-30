import { handleAppleStartRequest } from '../../../server/oauthRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function GET(request) {
  return nodeToFetch(handleAppleStartRequest, request)
}

export default async function handler(req, res) {
  await handleAppleStartRequest(req, res)
}
