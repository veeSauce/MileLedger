import { handleApiRequest } from './apiRouter.mjs'
import { applySecurityHeaders } from './security/headers.mjs'

function attach(server, { development = false } = {}) {
  server.middlewares.use((req, res, next) => {
    applySecurityHeaders(res, { development })
    void handleApiRequest(req, res).then((handled) => {
      if (!handled) next()
    }).catch(next)
  })
}

export function scanApiPlugin() {
  return {
    name: 'mileledger-scan-api',
    configureServer(server) {
      attach(server, { development: true })
    },
    configurePreviewServer(server) {
      attach(server)
    },
  }
}
