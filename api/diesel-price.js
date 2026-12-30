import { dieselPriceResponse, handleDieselPriceRequest } from '../server/dieselPrice.mjs'

export async function GET(request) {
  return dieselPriceResponse(request)
}

export default async function handler(req, res) {
  await handleDieselPriceRequest(req, res)
}
