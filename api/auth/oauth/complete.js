import { handleOauthCompleteRequest } from '../../../server/oauthRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return nodeToFetch(handleOauthCompleteRequest, request)
}

export default async function handler(req, res) {
  await handleOauthCompleteRequest(req, res)
}
