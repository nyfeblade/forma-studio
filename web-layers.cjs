// Runs in the capture context. Reconstruct a bounded, visible viewport as
// simple boxes and text. Never return markup, handlers or form input values.
function readLayers() {
  const list = []
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  function hex(s) {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = s
    ctx.fillRect(0, 0, 1, 1)
    const rgba = [...ctx.getImageData(0, 0, 1, 1).data]
    if (!rgba[3]) return 'none'
    return (
      '#' +
      rgba
        .slice(0, rgba[3] === 255 ? 3 : 4)
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('')
    )
  }
  const visible = (b) =>
    b.width > 0 &&
    b.height > 0 &&
    b.right > 0 &&
    b.bottom > 0 &&
    b.left < innerWidth &&
    b.top < innerHeight
  let media = 0,
    scanned = 0,
    chars = 0
  function walk(el) {
    if (
      list.length >= 450 ||
      ++scanned > 4000 ||
      el.matches('script,style,iframe,noscript,template')
    )
      return
    const c = getComputedStyle(el),
      b = el.getBoundingClientRect()
    if (c.display === 'none' || !+c.opacity || c.visibility === 'hidden') return
    if (visible(b)) {
      const fill = hex(c.backgroundColor)
      const base = {
        name: el.localName,
        x: b.left,
        y: b.top,
        w: b.width,
        h: b.height,
        radius: parseFloat(c.borderTopLeftRadius) || 0,
      }
      const strokeWidth = parseFloat(c.borderTopWidth) || 0
      if (
        el.matches('img,svg,canvas') ||
        (!el.textContent.trim() && c.backgroundImage.includes('url('))
      ) {
        if (media++ < 24)
          list.push({
            ...base,
            type: 'image',
            name: (el.getAttribute('alt') || el.localName).slice(0, 80),
          })
        return
      }
      if (
        fill !== 'none' ||
        strokeWidth ||
        c.backgroundImage.includes('gradient(')
      ) {
        const rect = {
          ...base,
          type: 'rect',
          fill,
          strokeWidth,
          stroke: strokeWidth ? hex(c.borderTopColor) : 'none',
          opacity: +c.opacity,
        }
        const stops = c.backgroundImage.match(/rgba?\([^)]+\)/g)
        if (stops?.length >= 2)
          rect.gradient = {
            type: c.backgroundImage.startsWith('radial') ? 'radial' : 'linear',
            angle: Number(c.backgroundImage.match(/(-?[\d.]+)deg/)?.[1] || 180),
            stops: stops.map((s, i) => ({
              color: hex(s) === 'none' ? '#00000000' : hex(s),
              offset: i / (stops.length - 1),
            })),
          }
        list.push(rect)
      }
    }
    for (const child of el.childNodes) {
      if (list.length >= 450) return
      if (child.nodeType === 1) {
        walk(child)
        continue
      }
      if (child.nodeType !== 3 || !child.textContent.trim() || chars >= 24000)
        continue
      const range = document.createRange()
      range.selectNodeContents(child)
      if (!visible(range.getBoundingClientRect())) continue
      const size = parseFloat(c.fontSize)
      if (!size) continue
      let line
      for (
        let i = 0;
        i < child.length && chars++ < 24000 && list.length < 450;
        i++
      ) {
        range.setStart(child, i)
        range.setEnd(child, i + 1)
        const r = range.getBoundingClientRect()
        if (!visible(r)) continue
        if (!line || Math.abs(line.y - r.top) > 2) {
          line = {
            type: 'text',
            x: r.left,
            y: r.top,
            w: r.width,
            h: Math.max(r.height, size * 1.25),
            name: el.localName + ' · ' + child.textContent.trim().slice(0, 42),
            text: '',
            size,
            weight: Number(c.fontWeight) || 400,
            lineHeight: parseFloat(c.lineHeight) || size * 1.25,
            letterSpacing: parseFloat(c.letterSpacing) || 0,
            fill: hex(c.color),
            opacity: +c.opacity,
          }
          list.push(line)
        }
        const right = Math.max(line.x + line.w, r.right)
        line.x = Math.min(line.x, r.left)
        line.w = right - line.x
        line.text += child.textContent[i]
      }
    }
  }
  walk(document.body)
  return {
    list,
    limited:
      list.length >= 450 || scanned > 4000 || chars >= 24000 || media > 24,
  }
}
async function layers(page, size) {
  const { PNG } = require('pngjs')
  const { list, limited } = await page.evaluate(readLayers)
  if (!Array.isArray(list) || list.length > 500) throw Error('Too many layers.')
  const screenshot = PNG.sync.read(
    await page.screenshot({
      type: 'png',
      scale: 'css',
      animations: 'disabled',
    }),
  )
  const nodes = []
  let pixels = 0
  for (const item of list) {
    const n = Object.fromEntries(
      Object.entries(item).filter(([k]) =>
        'type x y w h fill opacity radius stroke strokeWidth text weight size lineHeight letterSpacing name gradient'
          .split(' ')
          .includes(k),
      ),
    )
    if (
      !['text', 'image', 'rect'].includes(n.type) ||
      ![n.x, n.y, n.w, n.h].every(Number.isFinite) ||
      typeof n.name !== 'string'
    )
      throw Error('Invalid web layer.')
    if (n.type === 'image') {
      const x = Math.max(0, Math.floor(n.x)),
        y = Math.max(0, Math.floor(n.y))
      const w = Math.min(size.width, Math.ceil(n.x + n.w)) - x,
        h = Math.min(size.height, Math.ceil(n.y + n.h)) - y
      if (w <= 0 || h <= 0) continue
      if ((pixels += w * h) > 4000000)
        throw Error('Too many overlapping images to import.')
      const crop = new PNG({ width: w, height: h })
      PNG.bitblt(screenshot, crop, x, y, w, h, 0, 0)
      Object.assign(n, {
        x,
        y,
        w,
        h,
        src: 'data:image/png;base64,' + PNG.sync.write(crop).toString('base64'),
      })
    }
    if (n.type === 'text') {
      if (!n.text.trim()) continue
      n.text = n.text.replace(/\s+/g, ' ')
      n.noWrap = true
    }
    nodes.push(n)
  }
  if (!nodes.length) throw Error('No visible editable layers.')
  return { nodes, limited }
}
module.exports = { layers }
