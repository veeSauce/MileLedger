import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleApiRequest } from './apiRouter.mjs'
import { applySecurityHeaders } from './security/headers.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const port = Number(process.env.PORT || 43123)

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

function safeFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0] || '/')
  const relative = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '')
  const target = join(dist, relative === '/' ? 'index.html' : relative)
  if (!target.startsWith(dist)) return null
  return target
}

const server = createServer((req, res) => {
  void handleApiRequest(req, res).then((handled) => {
    if (handled) return
    const path = req.url?.split('?')[0] || '/'
    const file = safeFile(path)
    const chosen = file && existsSync(file) && statSync(file).isFile() ? file : join(dist, 'index.html')
    applySecurityHeaders(res)
    if (!existsSync(chosen)) {
      res.statusCode = 404
      res.end('Not found')
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', TYPES[extname(chosen)] || 'application/octet-stream')
    createReadStream(chosen).pipe(res)
  }).catch((error) => {
    console.error(error)
    if (!res.headersSent) {
      res.statusCode = 500
      res.end('Internal Server Error')
    }
  })
})

server.listen(port, '0.0.0.0', () => {
  console.log(`MileLedger listening on ${port}`)
})
