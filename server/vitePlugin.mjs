import { handleApiRequest } from './apiRouter.mjs'

function attach(server) {
  server.middlewares.use((req, res, next) => {
    void handleApiRequest(req, res).then((handled) => {
      if (!handled) next()
    }).catch(next)
  })
}

export function scanApiPlugin() {
  return {
    name: 'mileledger-scan-api',
    configureServer: attach,
    configurePreviewServer: attach,
  }
}
