import { handleAuthRequest } from '../../server/authRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return nodeToFetch((req, res) => handleAuthRequest(req, res, false), request)
}

export default async function handler(req, res) {
  await handleAuthRequest(req, res, false)
}
