// One offline renderer per stdio client. Never put a visited page or imported
// markup in this context. SVG is only decoded as an image.
const path = require('node:path')
const E = require('./engine')
let browser, page, timer
async function close() {
  clearTimeout(timer)
  const old = browser
  browser = page = undefined
  if (old) await old.close().catch(() => {})
}
async function render(doc, id, assets, contrast, scale, keepWarm, viewport) {
  if (![1, 2].includes(scale)) throw Error('Choose scale 1 or 2.')
  const prepared = E.layout(doc, viewport ? { ...viewport, frame: id } : {}),
    n = prepared.map.get(id)
  if (!n || n.type === 'page' || n.w > 4096 || n.h > 4096)
    throw Error('Use a frame up to 4096 px per side')
  clearTimeout(timer)
  try {
    if (!browser?.isConnected() || !page || page.isClosed()) {
      await close()
      browser = await require('playwright-core').chromium.launch({
        executablePath: require('./browser-path.cjs')(),
        chromiumSandbox: true,
        timeout: 15000,
      })
      page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
      for (const file of ['tokens.js', 'layout.js', 'engine.js', 'pixel.js'])
        await page.addScriptTag({ path: path.join(__dirname, file) })
    }
    if (contrast)
      return await page.evaluate(
        ({ doc, assets, id }) => pixelReview(Engine, doc, assets, id),
        { doc, assets, id },
      )
    const png = await page.evaluate(
      async ({ svg, width, height }) => {
        const img = new Image()
        const url = URL.createObjectURL(
          new Blob([svg], { type: 'image/svg+xml' }),
        )
        try {
          img.src = url
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(width)
          canvas.height = Math.ceil(height)
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = 'white'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.drawImage(img, 0, 0, width, height)
          return canvas.toDataURL('image/png').split(',')[1]
        } finally {
          URL.revokeObjectURL(url)
        }
      },
      {
        svg: E.svg(doc, id, assets, false, prepared),
        width: n.w * scale,
        height: n.h * scale,
      },
    )
    if (!png) throw Error('Unable to rasterize frame.')
    return Buffer.from(png, 'base64')
  } catch (e) {
    await close()
    throw e
  } finally {
    if (keepWarm) timer = setTimeout(close, 30000).unref()
    else await close()
  }
}
module.exports = { render, close }
