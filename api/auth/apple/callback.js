import { handleAppleCallbackRequest } from '../../../server/oauthRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return nodeToFetch(handleAppleCallbackRequest, request)
}

export default async function handler(req, res) {
  await handleAppleCallbackRequest(req, res)
}
