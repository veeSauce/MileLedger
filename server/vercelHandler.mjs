export const rawBodyConfig = {
  api: {
    bodyParser: false,
  },
}

function headerObject(headers) {
  const out = {}
  if (!headers) return out
  if (typeof headers.forEach === 'function') {
    headers.forEach((value, key) => {
      out[String(key).toLowerCase()] = value
    })
    return out
  }
  for (const [key, value] of Object.entries(headers)) {
    out[String(key).toLowerCase()] = value
  }
  return out
}

function responseHeaders(nodeHeaders) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(nodeHeaders || {})) {
    if (value == null) continue
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, String(item))
    } else {
      headers.set(name, String(value))
    }
  }
  return headers
}

export async function nodeToFetch(handler, request) {
  const url = new URL(request.url, 'http://127.0.0.1')
  const body =
    request.method === 'GET' || request.method === 'HEAD'
      ? Buffer.alloc(0)
      : Buffer.from(await request.arrayBuffer())
  const headers = headerObject(request.headers)
  if (!headers.host && url.host) headers.host = url.host
  const req = {
    method: request.method,
    url: `${url.pathname}${url.search}`,
    headers,
    socket: {},
    async *[Symbol.asyncIterator]() {
      if (body.length) yield body
    },
  }
  return await new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(name, value) {
        this.headers[name] = value
      },
      getHeader(name) {
        return this.headers[name]
      },
      end(chunk = '') {
        resolve(
          new Response(chunk, {
            status: this.statusCode || 200,
            headers: responseHeaders(this.headers),
          }),
        )
      },
    }
    Promise.resolve(handler(req, res)).catch(reject)
  })
}
