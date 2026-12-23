async function pixelReview(E, doc, assets, frameId) {
  const { map } = E.layout(doc),
    frame = map.get(frameId)
  if (!frame || frame.w > 4096 || frame.h > 4096)
    throw Error('Choose a frame up to 4096 px per side.')
  const source = E.svg(doc, frameId, assets)
  const parser = new DOMParser(),
    svg = parser.parseFromString(source, 'image/svg+xml').documentElement
  if (svg.querySelector('foreignObject'))
    throw Error('Review embedded HTML in Lab.')
  async function pixels(s) {
    const img = new Image(),
      c = document.createElement('canvas')
    c.width = Math.ceil(frame.w)
    c.height = Math.ceil(frame.h)
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(s)], {
        type: 'image/svg+xml',
      }),
    )
    try {
      img.src = url
      await img.decode()
      ctx.drawImage(img, 0, 0)
      return ctx.getImageData(0, 0, c.width, c.height).data
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const bg = svg.cloneNode(true)
  bg.querySelectorAll('text').forEach((t) => t.remove())
  const data = await pixels(bg)
  const texts = [...svg.querySelectorAll('text')].filter((t) =>
    t.parentElement.hasAttribute('data-id'),
  )
  svg.querySelectorAll('image,path,ellipse,rect').forEach((el) => {
    if (!el.closest('defs')) el.remove()
  })
  const mask = await pixels(svg)
  const linear = Array.from({ length: 256 }, (_, i) =>
    i < 11 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4,
  )
  const lum = (r, g, b) =>
    0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b]
  const results = []
  for (const el of texts) {
    const n = map.get(el.parentElement.getAttribute('data-id')),
      fill = el.getAttribute('fill')
    if (!n || !/^#[a-f0-9]{6}$/i.test(fill) || n.rotation) continue
    const fg = fill
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16)),
      a = lum(...fg)
    const ratios = [],
      x0 = Math.round(n.ax - frame.ax),
      y0 = Math.round(n.ay - frame.ay)
    for (let y = Math.max(y0, 0); y < Math.min(frame.h, y0 + n.h); y++)
      for (let x = Math.max(x0, 0); x < Math.min(frame.w, x0 + n.w); x++) {
        const i = (y * Math.ceil(frame.w) + x) * 4
        if (mask[i + 3] < 110 || data[i + 3] < 250) continue
        const b = lum(data[i], data[i + 1], data[i + 2])
        ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05))
      }
    if (!ratios.length) continue
    ratios.sort((a, b) => a - b)
    const threshold =
      n.size >= 24 || (n.size >= 19 && n.weight >= 700) ? 3 : 4.5
    const failed = ratios.filter((r) => r < threshold).length
    results.push({
      id: n.id,
      minimum: +ratios[0].toFixed(2),
      threshold,
      belowPercent: +((100 * failed) / ratios.length).toFixed(1),
      samples: ratios.length,
      fix: failed
        ? 'Increase separation from the background or darken the photo under light text. Recheck this crop.'
        : '',
    })
  }
  return results
}
