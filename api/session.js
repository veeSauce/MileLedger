import { handleSessionRequest, sessionResponse } from '../server/sessionRequest.mjs'
import { rawBodyConfig } from '../server/vercelHandler.mjs'

export const config = rawBodyConfig

export async function POST(request) {
  return sessionResponse(request)
}

export async function DELETE(request) {
  return sessionResponse(request)
}

export default async function handler(req, res) {
  await handleSessionRequest(req, res)
}
