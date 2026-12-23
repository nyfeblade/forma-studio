// Run beside a trusted, read-only local preview. One fixed page per process.
// node examples/app-capture.cjs checkout http://127.0.0.1:3000/fixture
const http = require('node:http')
const { chromium } = require('playwright-core')

function adapter(state, address, anchorId) {
  const target = new URL(address)
  if (
    !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(state) ||
    target.protocol !== 'http:' ||
    target.hostname !== '127.0.0.1' ||
    !target.port ||
    target.username ||
    target.password ||
    target.search ||
    target.hash
  )
    throw Error(
      'Choose a state name and a fixed http://127.0.0.1:PORT/path for a trusted local fixture.',
    )
  let busy = false
  return http.createServer(async (req, res) => {
    const reject = (code) => {
      res.writeHead(code)
      res.end()
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/capture' ||
      req.headers.origin ||
      req.headers['x-forma-capture'] !== '1' ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers.host !== '127.0.0.1:' + req.socket.localPort
    )
      return reject(403)
    if (busy) return reject(429)
    let browser, timer
    let stage = 'request'
    // A cold browser launch can take longer than navigation on a busy host.
    // Share the client's 15-second budget across all phases.
    const deadline = Date.now() + 14000
    const left = () => Math.max(1, deadline - Date.now())
    busy = true
    try {
      if (!(Number(req.headers['content-length']) <= 2048)) return reject(413)
      let body = ''
      for await (const chunk of req) body += chunk
      const input = JSON.parse(body)
      const { width, height, anchorY } = input
      if (
        input.state !== state ||
        !Number.isInteger(width) ||
        width < 240 ||
        width > 1920 ||
        !Number.isInteger(height) ||
        height < 240 ||
        height > 2160 ||
        (anchorY != null &&
          (!anchorId ||
            !Number.isFinite(anchorY) ||
            anchorY < 0 ||
            anchorY >= height))
      )
        return reject(400)
      stage = 'launch'
      browser = await chromium.launch({
        executablePath: require('../browser-path.cjs')(),
        chromiumSandbox: true,
        timeout: left(),
      })
      stage = 'context'
      timer = setTimeout(() => browser?.close().catch(() => {}), left())
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
        reducedMotion:
          input.reducedMotion === false ? 'no-preference' : 'reduce',
      })
      page.setDefaultTimeout(left())
      await page.route('**/*', (route) => {
        const r = route.request()
        return new URL(r.url()).origin === target.origin &&
          ['GET', 'HEAD'].includes(r.method())
          ? route.continue()
          : route.abort()
      })
      await page.routeWebSocket('**/*', (socket) => socket.close())
      stage = 'navigation'
      const response = await page.goto(target.href)
      if (!response?.ok() || page.url() !== target.href) return reject(422)
      stage = 'fonts'
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      if (anchorY != null) {
        stage = 'anchor'
        const y = await page.evaluate(
          ({ anchorId, anchorY }) => {
            const el = document.getElementById(anchorId)
            if (!el) throw Error('Missing anchor')
            window.scrollBy({
              top: el.getBoundingClientRect().top - anchorY,
              behavior: 'instant',
            })
            return Math.round(el.getBoundingClientRect().top)
          },
          { anchorId, anchorY },
        )
        if (y < 0 || y >= height) return reject(422)
        res.setHeader('X-Forma-Anchor-Y', String(y))
      }
      stage = 'screenshot'
      const png = await page.screenshot({
        animations: 'disabled',
        caret: 'hide',
      })
      if (page.url() !== target.href || png.length > 6 * 1024 * 1024)
        return reject(422)
      await browser.close()
      browser = undefined
      clearTimeout(timer)
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'X-Forma-State': state,
        'Cache-Control': 'no-store',
      })
      res.end(png)
    } catch (error) {
      if (!res.headersSent) {
        res.setHeader('X-Forma-Failure', stage)
        reject(
          stage === 'request'
            ? 400
            : error.name === 'TimeoutError' || Date.now() >= deadline
              ? 504
              : 500,
        )
      }
    } finally {
      clearTimeout(timer)
      await browser?.close().catch(() => {})
      busy = false
    }
  })
}
if (require.main === module) {
  const [, , state, address, anchorId] = process.argv
  if (!state || !address)
    throw Error(
      'Use node examples/app-capture.cjs STATE LOCAL_PREVIEW_URL [ANCHOR_ELEMENT_ID]',
    )
  adapter(state, address, anchorId).listen(8123, '127.0.0.1', () =>
    console.log(
      'Listening for state ' + state + ' at http://127.0.0.1:8123/capture',
    ),
  )
}
module.exports = { adapter }
