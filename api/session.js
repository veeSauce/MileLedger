import { handleSessionRequest, sessionResponse } from '../server/sessionRequest.mjs'

export async function POST(request) {
  return sessionResponse(request)
}

export async function DELETE(request) {
  return sessionResponse(request)
}

export default async function handler(req, res) {
  await handleSessionRequest(req, res)
}
