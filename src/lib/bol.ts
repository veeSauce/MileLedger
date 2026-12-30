import type { BolPreset } from '../types'

export const BOL_PRESETS: BolPreset[] = [
  {
    id: 'steel-chicago-dallas',
    label: 'Steel coils · Chicago to Dallas',
    origin: 'Chicago, IL',
    destination: 'Dallas, TX',
    shipper: 'Midwest Steel Supply, 1400 S Western Ave',
    consignee: 'Lone Star Fabrication, 2200 Irving Blvd',
    commodity: 'Hot-rolled steel coils, 42,000 lbs',
    proNumber: 'ML-18422',
  },
  {
    id: 'produce-la-phoenix',
    label: 'Produce · Los Angeles to Phoenix',
    origin: 'Los Angeles, CA',
    destination: 'Phoenix, AZ',
    shipper: 'Pacific Harvest Co, 880 S Alameda St',
    consignee: 'Desert Fresh Markets, 4141 E Broadway Rd',
    commodity: 'Refrigerated produce, 38 pallets',
    proNumber: 'ML-19007',
  },
  {
    id: 'parts-atlanta-miami',
    label: 'Auto parts · Atlanta to Miami',
    origin: 'Atlanta, GA',
    destination: 'Miami, FL',
    shipper: 'Peachtree Auto Parts, 600 Fulton Industrial Blvd',
    consignee: 'Biscayne Fleet Service, 2100 NW 22nd St',
    commodity: 'Packaged auto parts, 26 skids',
    proNumber: 'ML-17654',
  },
]

export async function renderBolPreset(preset: BolPreset): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 1600
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the sample bill of lading.')

  ctx.fillStyle = '#fffdf8'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#0f1c2e'
  ctx.lineWidth = 6
  ctx.strokeRect(36, 36, 1128, 1528)

  ctx.fillStyle = '#0f1c2e'
  ctx.font = '700 54px "Times New Roman", serif'
  ctx.fillText('BILL OF LADING', 80, 130)
  ctx.font = '28px "Times New Roman", serif'
  ctx.fillText('STRAIGHT BILL OF LADING — ORIGINAL — NOT NEGOTIABLE', 80, 178)
  ctx.fillText(`PRO NUMBER  ${preset.proNumber}`, 80, 230)
  ctx.fillText('CARRIER  MileLedger Demo Freight LLC', 80, 274)

  ctx.fillStyle = '#d4920b'
  ctx.fillRect(80, 310, 1040, 8)

  ctx.fillStyle = '#0f1c2e'
  ctx.font = '700 36px "Times New Roman", serif'
  ctx.fillText('SHIP FROM', 80, 380)
  ctx.font = '32px "Times New Roman", serif'
  ctx.fillText(preset.shipper, 80, 430)
  ctx.font = '700 40px "Times New Roman", serif'
  ctx.fillText(preset.origin, 80, 486)

  ctx.font = '700 36px "Times New Roman", serif'
  ctx.fillText('SHIP TO', 80, 580)
  ctx.font = '32px "Times New Roman", serif'
  ctx.fillText(preset.consignee, 80, 630)
  ctx.font = '700 40px "Times New Roman", serif'
  ctx.fillText(preset.destination, 80, 686)

  ctx.font = '28px "Times New Roman", serif'
  ctx.fillText('COMMODITY', 80, 780)
  ctx.fillText(preset.commodity, 80, 824)
  ctx.fillText('SPECIAL INSTRUCTIONS  Keep BOL with the load. Count and seal on arrival.', 80, 890)
  ctx.fillText('SHIPPER SIGNATURE  ______________________     DATE  __________', 80, 1020)
  ctx.fillText('CARRIER SIGNATURE  ______________________     DATE  __________', 80, 1080)
  ctx.fillText('This sample document is for MileLedger OCR testing.', 80, 1480)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value) resolve(value)
      else reject(new Error('Could not export the sample bill of lading.'))
    }, 'image/png')
  })

  return new File([blob], `${preset.id}.png`, { type: 'image/png' })
}
