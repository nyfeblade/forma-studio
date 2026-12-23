const { chromium } = require('playwright-core')
const browserPath = require('./browser-path.cjs')
const {
  webUrl,
  destinationPolicy,
  openProxy,
} = require('./capture-network.cjs')
const { measureViewport, summarize } = require('./measure.cjs')

const sizes = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
}
async function capturePage(browser, url, device, resolve, editable = false) {
  const context = await browser.newContext({
    viewport: sizes[device],
    screen: sizes[device],
    deviceScaleFactor: 1,
    isMobile: device === 'mobile',
    hasTouch: device === 'mobile',
    ...(device === 'mobile'
      ? {
          userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' +
            browser.version() +
            ' Mobile Safari/537.36',
        }
      : {}),
    acceptDownloads: false,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    locale: 'en-US',
    permissions: [],
  })
  const page = await context.newPage()
  context.on('page', (p) => {
    if (p !== page) p.close().catch(() => {})
  })
  page.setDefaultTimeout(8000)
  // The per-job browser owns both contexts. Close it once in captureUrl,
  // including when one navigation fails while the other is still in flight.
  await context.route('**/*', async (route) => {
    const req = route.request()
    try {
      if (
        !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) ||
        req.resourceType() === 'media'
      )
        return await route.abort()
      if (req.isNavigationRequest() && req.frame() === page.mainFrame())
        await resolve(webUrl(req.url()))
      await route.continue()
    } catch {
      await route.abort().catch(() => {})
    }
  })
  await context.routeWebSocket('**/*', (socket) => socket.close())
  let status
  page.on('response', (r) => {
    if (r.request().isNavigationRequest() && r.frame() === page.mainFrame())
      status = r.status()
  })
  const response = await page
    .goto(url, { waitUntil: 'domcontentloaded', timeout: 22000 })
    .catch((err) => {
      if (status >= 400) throw Error('Page returned HTTP ' + status + '.')
      const code = err.message.match(/net::(ERR_[A-Z_]+)/)?.[1]
      if (code === 'ERR_HTTP_RESPONSE_CODE_FAILURE')
        throw Error('The website returned an HTTP error.')
      throw Error(
        'Could not load the ' +
          device +
          ' page. ' +
          (code || 'Check the URL or try again.'),
      )
    })
  if (!response || !response.ok())
    throw Error(
      'Page returned ' +
        (response ? 'HTTP ' + response.status() : 'no response') +
        '.',
    )
  await page.waitForLoadState('load', { timeout: 4000 }).catch(() => {})
  await page.evaluate(() =>
    Promise.race([
      document.fonts.ready,
      new Promise((done) => setTimeout(done, 2200)),
    ]),
  )
  await page.waitForTimeout(550)
  const final = webUrl(page.url())
  await resolve(final)
  const layout = await page.evaluate(measureViewport)
  if (!layout.hasContent) throw Error('No visible content was available.')
  if (
    /^(just a moment|access denied|verify you are human|attention required!)/i.test(
      layout.title,
    )
  )
    throw Error('The website requires human verification.')
  if (editable) {
    const result = await require('./web-layers.cjs').layers(page, sizes[device])
    if (page.url() !== final.href) throw Error('Page changed during import.')
    return {
      ...result,
      ...sizes[device],
      title: layout.title || final.hostname,
    }
  }
  const bytes = await page.screenshot({
    type: 'jpeg',
    quality: 90,
    animations: 'disabled',
    scale: 'css',
    timeout: 7000,
  })
  if (page.url() !== final.href)
    throw Error('Page changed during capture. Try again.')
  return {
    src: 'data:image/jpeg;base64,' + bytes.toString('base64'),
    layout: { ...layout, url: final.href },
  }
}
async function captureUrl(value, port, viewport) {
  const start = webUrl(value)
  const resolve = destinationPolicy(start, process.env.FORMA_DEV_ORIGIN, port)
  await resolve(start)
  const proxy = await openProxy(resolve)
  let browser, timer
  try {
    browser = await chromium.launch({
      executablePath: browserPath(),
      headless: true,
      chromiumSandbox: true,
      timeout: 12000,
      proxy: { server: proxy.server, bypass: '<-loopback>' },
      args: [
        '--disable-quic',
        '--disable-background-networking',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    })
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Page capture timed out.')), 40000)
    })
    if (viewport) {
      if (!['desktop', 'mobile'].includes(viewport))
        throw Error('Choose desktop or mobile.')
      return await Promise.race([
        capturePage(browser, start.href, viewport, resolve, true),
        timeout,
      ])
    }
    const [desktop, mobile] = await Promise.race([
      Promise.all(
        ['desktop', 'mobile'].map((device) =>
          capturePage(browser, start.href, device, resolve),
        ),
      ),
      timeout,
    ])
    return {
      source: start.href,
      name: desktop.layout.title || mobile.layout.title || start.hostname,
      origin: 'Web capture · ' + start.hostname.slice(0, 180),
      src: desktop.src,
      mobileSrc: mobile.src,
      analysis: {
        capturedAt: new Date().toISOString(),
        ...summarize(desktop.layout, mobile.layout),
      },
    }
  } finally {
    clearTimeout(timer)
    proxy.close()
    if (browser) await browser.close().catch(() => {})
  }
}
module.exports = { captureUrl }
