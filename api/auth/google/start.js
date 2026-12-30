import { handleGoogleStartRequest } from '../../../server/oauthRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function GET(request) {
  return nodeToFetch(handleGoogleStartRequest, request)
}

export default async function handler(req, res) {
  await handleGoogleStartRequest(req, res)
}
