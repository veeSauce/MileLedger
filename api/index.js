import { handleApiRequest, restoreOriginalApiUrl } from '../server/apiRouter.mjs'
import { nodeToFetch, rawBodyConfig } from '../server/vercelHandler.mjs'

export const config = rawBodyConfig

async function dispatchFetch(request) {
  const restored = restoreOriginalApiUrl({
    url: request.url,
    headers: Object.fromEntries(request.headers.entries()),
  })
  const next = restored === request.url ? request : new Request(new URL(restored, request.url), request)
  return nodeToFetch(handleApiRequest, next)
}

export async function GET(request) {
  return dispatchFetch(request)
}

export async function POST(request) {
  return dispatchFetch(request)
}

export async function PUT(request) {
  return dispatchFetch(request)
}

export async function DELETE(request) {
  return dispatchFetch(request)
}

export default async function handler(req, res) {
  restoreOriginalApiUrl(req)
  await handleApiRequest(req, res)
}
