// Chromium uses a temporary loopback proxy. Resolve and validate each new
// destination here, then connect to that exact IP, including on redirects.
const http = require('node:http')
const net = require('node:net')
const dns = require('node:dns/promises')
const ipaddr = require('ipaddr.js')
const { once } = require('node:events')

function webUrl(value) {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^https?:\/\//i.test(value)
  )
    throw Error('Enter an HTTP or HTTPS URL of at most 2048 characters.')
  const u = new URL(value)
  if (!u.hostname || u.username || u.password || u.href.length > 2048)
    throw Error('Use a URL without credentials and at most 2048 characters.')
  return u
}
function publicIP(address) {
  const ip = ipaddr.process(address)
  if (ip.range() !== 'unicast') return false
  return ip.kind() === 'ipv4' || (ip.parts[0] & 0xe000) === 0x2000
}
function destinationPolicy(
  start,
  developmentOrigin,
  studioPort,
  lookup = dns.lookup,
) {
  const local = developmentOrigin && webUrl(developmentOrigin).origin
  const allowed =
    start.origin === local &&
    ['localhost', '127.0.0.1', '[::1]'].includes(start.hostname) &&
    Number(start.port || (start.protocol === 'http:' ? 80 : 443)) !== studioPort
  const cache = new Map()
  return async function destination(u) {
    if (allowed && u.origin === local)
      return u.hostname === '[::1]' ? '::1' : '127.0.0.1'
    const name = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (
      u.port ||
      /(^|\.)(localhost|internal|local|home|lan|onion)\.?$/.test(name) ||
      (!name.includes('.') && !net.isIP(name))
    )
      throw Error(
        'Only public websites on standard HTTP or HTTPS ports are allowed.',
      )
    if (!cache.has(name)) {
      cache.set(
        name,
        (async () => {
          const results = net.isIP(name)
            ? [{ address: name }]
            : await lookup(name, { all: true, order: 'ipv4first' })
          if (!results.length || results.some((r) => !publicIP(r.address)))
            throw Error('Private or reserved network destinations are blocked.')
          return (
            results.find((r) => net.isIPv4(r.address))?.address ||
            results[0].address
          )
        })(),
      )
    }
    return cache.get(name)
  }
}

async function openProxy(destination) {
  const sockets = new Set()
  let closed = false
  function track(socket) {
    if (closed) {
      socket.destroy()
      return
    }
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(22000, () => socket.destroy())
  }
  const proxy = http.createServer(async (req, res) => {
    try {
      const u = webUrl(req.url)
      if (
        u.protocol !== 'http:' ||
        !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
      )
        throw Error('Blocked method')
      const address = await destination(u)
      if (closed || res.destroyed) return
      const headers = { ...req.headers, host: u.host, connection: 'close' }
      for (const k of ['proxy-authorization', 'proxy-connection', 'upgrade'])
        delete headers[k]
      const out = http.request(
        {
          hostname: address,
          port: u.port || 80,
          method: req.method,
          headers,
          path: u.pathname + u.search,
          agent: false,
        },
        (response) => {
          res.writeHead(response.statusCode, response.headers)
          response.on('error', () => res.destroy())
          response.pipe(res)
        },
      )
      out.on('socket', track)
      out.on('error', () => {
        if (!res.headersSent) res.writeHead(502)
        res.end()
      })
      req.pipe(out)
    } catch {
      res.writeHead(403)
      res.end('Destination blocked')
    }
  })
  proxy.on('connection', track)
  proxy.on('connect', async (req, client, head) => {
    try {
      if (!/^(\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+):\d+$/.test(req.url))
        throw Error('Invalid tunnel')
      const u = webUrl('https://' + req.url)
      const address = await destination(u)
      if (closed || client.destroyed) return
      const socket = net.connect({ host: address, port: Number(u.port || 443) })
      track(socket)
      client.on('close', () => socket.destroy())
      socket.on('close', () => client.destroy())
      await once(socket, 'connect')
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) socket.write(head)
      socket.pipe(client).pipe(socket)
    } catch {
      client.destroy()
    }
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  return {
    server: 'http://127.0.0.1:' + proxy.address().port,
    close() {
      closed = true
      proxy.close()
      for (const socket of sockets) socket.destroy()
    },
  }
}
module.exports = { webUrl, publicIP, destinationPolicy, openProxy }
