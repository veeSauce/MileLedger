import { handleGoogleCallbackRequest } from '../../../server/oauthRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function GET(request) {
  return nodeToFetch(handleGoogleCallbackRequest, request)
}

export default async function handler(req, res) {
  await handleGoogleCallbackRequest(req, res)
}
