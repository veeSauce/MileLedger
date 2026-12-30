import { handleAccountDataRequest } from '../../server/accountDataRequest.mjs'
import { nodeToFetch, rawBodyConfig } from '../../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function GET(request) {
  return nodeToFetch(handleAccountDataRequest, request)
}

export async function PUT(request) {
  return nodeToFetch(handleAccountDataRequest, request)
}

export default async function handler(req, res) {
  await handleAccountDataRequest(req, res)
}
