import { handleScanRequest, scanResponse } from '../server/scanDocument.mjs'

export const config = {
  api: {
    bodyParser: false,
  },
}

export async function GET(request) {
  return scanResponse(request)
}

export async function POST(request) {
  return scanResponse(request)
}

export default async function handler(req, res) {
  await handleScanRequest(req, res)
}
