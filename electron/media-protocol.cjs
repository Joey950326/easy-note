const { MediaBridgeError } = require('./media-bridge.cjs')

function errorStatus(kind) {
  return ({
    'login-required': 401,
    'permission-denied': 403,
    'expired-url': 410,
    unavailable: 404,
    network: 502,
    'unsupported-media': 415,
    'drm-unavailable': 415,
  })[kind] || 502
}

function requestHeader(request, name) {
  const headers = request?.headers
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get(name) ?? undefined
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) return value
  }
  return undefined
}

function createMediaProtocolHandler({ bridge, owners, isAuthorizedRequest }) {
  if (!bridge || typeof bridge.request !== 'function') throw new TypeError('媒体协议需要媒体桥')
  if (!owners || typeof owners.get !== 'function') throw new TypeError('媒体协议需要句柄所有权表')
  if (typeof isAuthorizedRequest !== 'function') throw new TypeError('媒体协议需要调用方校验器')

  return async function handleMediaRequest(request) {
    let parsed
    try { parsed = new URL(request.url) } catch { return new Response(null, { status: 400 }) }
    if (parsed.protocol !== 'easy-note-media:' || !/^[A-Za-z0-9_-]{16,128}$/.test(parsed.hostname) || !['', '/'].includes(parsed.pathname) || request.method !== 'GET') {
      return new Response(null, { status: 400 })
    }
    const handle = parsed.hostname
    const owner = owners.get(handle)
    if (!owner) return new Response(null, { status: 410 })
    if (!isAuthorizedRequest(request, owner)) return new Response(null, { status: 403 })
    const range = requestHeader(request, 'Range') || 'bytes=0-'
    try {
      const result = await bridge.request(handle, range, request.signal)
      return new Response(result.body, { status: result.status, headers: result.headers })
    } catch (error) {
      if (request.signal?.aborted || error?.name === 'AbortError') return new Response(null, { status: 499 })
      return new Response(null, { status: error instanceof MediaBridgeError ? errorStatus(error.kind) : 502 })
    }
  }
}

module.exports = { createMediaProtocolHandler }
