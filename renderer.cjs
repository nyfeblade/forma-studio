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
async function openRenderer() {
  if (!browser?.isConnected() || !page || page.isClosed()) {
    await close()
    browser = await require('playwright-core').chromium.launch({
      executablePath: require('./browser-path.cjs')(),
      chromiumSandbox: true,
      timeout: 15000,
    })
    page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
    for (const file of [
      'tokens.js',
      'layout.js',
      'engine.js',
      'pixel.js',
      'visual-attention.js',
      'comparison-review.js',
    ])
      await page.addScriptTag({ path: path.join(__dirname, file) })
  }
}
async function render(doc, id, assets, contrast, scale, keepWarm, viewport) {
  if (![1, 2].includes(scale)) throw Error('Choose scale 1 or 2.')
  const prepared = E.layout(doc, viewport ? { ...viewport, frame: id } : {}),
    n = prepared.map.get(id)
  if (!n || n.type === 'page' || n.w > 4096 || n.h > 4096)
    throw Error('Use a frame up to 4096 px per side')
  clearTimeout(timer)
  try {
    await openRenderer()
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

// Use the same offline decoding path for uploaded images and captured pages.
// No HTML or source URL is navigated. Equal columns, top alignment, no stretching.
async function compareImages(images, width, height, labels, alignment = {}) {
  if (!page || page.isClosed())
    throw Error('Render the frame before comparing.')
  clearTimeout(timer)
  try {
    return await page.evaluate(
      async ({ images, width, height, labels, alignment }) => {
        const decoded = await Promise.all(
          images.map(async (src) => {
            if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(src))
              throw Error('Choose a raster screenshot.')
            const image = new Image()
            image.src = src
            await image.decode()
            return image
          }),
        )
        const panel = labels ? 36 : 0,
          gap = labels ? 12 : 0
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        canvas.width = labels ? (width + gap) * images.length - gap : width
        let feedback
        if (alignment.feedback) {
          feedback = new Image()
          feedback.src = alignment.feedback
          await feedback.decode()
        }
        canvas.height =
          height + panel + (feedback ? feedback.naturalHeight + 12 : 0)
        const sources = [],
          pngs = []
        ctx.fillStyle = '#e8eaee'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        decoded.forEach((img, i) => {
          const x = labels ? i * (width + gap) : 0
          const h = (img.naturalHeight * width) / img.naturalWidth
          const pos = alignment.positions?.[i]
          if (pos != null && (pos < 0 || pos >= img.naturalHeight))
            throw Error('Anchor falls outside its screenshot.')
          const offset =
            pos == null
              ? 0
              : Math.round(alignment.anchorY - (pos * width) / img.naturalWidth)
          sources.push({
            offset,
            width: img.naturalWidth,
            height: img.naturalHeight,
            scale: +(width / img.naturalWidth).toFixed(4),
            cropped: offset < 0 || offset + h > height + 0.5,
          })
          ctx.fillStyle = '#fff'
          ctx.fillRect(x, panel, width, height)
          ctx.save()
          ctx.beginPath()
          ctx.rect(x, panel, width, height)
          ctx.clip()
          ctx.drawImage(img, x, panel + offset, width, h)
          ctx.restore()
          if (labels) {
            ctx.fillStyle = '#20232c'
            ctx.font = '600 14px sans-serif'
            ctx.fillText(labels[i], x + 10, 23)
          } else pngs.push(canvas.toDataURL('image/png').split(',')[1])
        })
        if (feedback) ctx.drawImage(feedback, width + gap, panel + height + 6)
        if (labels) pngs.push(canvas.toDataURL('image/png').split(',')[1])
        if (!alignment.review) return { pngs, sources }
        const { critique, proof } = ComparisonReview.read(
          images.map((_, i) => ({ ctx, x: i * (width + gap), y: panel })),
          sources,
          width,
          height,
          alignment.review,
        )
        return {
          pngs,
          sources,
          critique,
          difference: proof?.toDataURL('image/png').split(',')[1],
        }
      },
      { images, width, height, labels, alignment },
    )
  } finally {
    timer = setTimeout(close, 30000).unref()
  }
}
module.exports.compareImages = compareImages
module.exports.crop = async function crop(src, region) {
  clearTimeout(timer)
  try {
    await openRenderer()
    return await page.evaluate(
      async ({ src, region: r }) => {
        const image = new Image()
        image.src = src
        await image.decode()
        const x = Math.floor(r.x * image.width),
          y = Math.floor(r.y * image.height)
        const w = Math.max(
          1,
          Math.min(image.width - x, Math.round(r.w * image.width)),
        )
        const h = Math.max(
          1,
          Math.min(image.height - y, Math.round(r.h * image.height)),
        )
        const canvas = document.createElement('canvas'),
          scale = Math.min(1, 1600 / Math.max(w, h))
        canvas.width = Math.max(1, Math.round(w * scale))
        canvas.height = Math.max(1, Math.round(h * scale))
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height)
        const counts = new Map(),
          { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        for (
          let i = 0;
          i < data.length;
          i += 4 * Math.max(1, Math.floor(data.length / 120000))
        ) {
          if (data[i + 3] < 235) continue
          const c =
            '#' +
            (data[i] * 65536 + data[i + 1] * 256 + data[i + 2])
              .toString(16)
              .padStart(6, '0')
          counts.set(c, (counts.get(c) || 0) + 1)
        }
        return {
          bounds: { x, y, w, h },
          colors: [...counts]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([value]) => value),
          png: canvas.toDataURL().split(',')[1],
        }
      },
      { src, region },
    )
  } finally {
    timer = setTimeout(close, 30000).unref()
  }
}
