const E = require('./engine')
function frameHTML(doc, id, assets, viewport = {}) {
  const { map, d } = E.layout(doc, { ...viewport, frame: id })
  const frame = map.get(id)
  if (!frame || frame.type === 'page') throw Error('Choose a frame.')
  const e = E.escape
  let serial = 0
  const images = new Map()
  const color = (v) => {
    const c = String(v || '').startsWith('$') ? d.tokens?.[v.slice(1)] : v
    return /^#[\da-f]{3,8}$/i.test(c) ? c : 'transparent'
  }
  function draw(n, top = false, overrides = {}, tree = d, swaps = {}) {
    if (n.hidden) return ''
    if (n.type === 'html')
      throw Error(
        'An embedded HTML layer must be exported from Lab separately.',
      )
    const css = {
      position: 'absolute',
      left: (top ? 0 : n.x) + 'px',
      top: (top ? 0 : n.y) + 'px',
      width: n.w + 'px',
      height: n.h + 'px',
      opacity: n.opacity ?? 1,
      'border-radius': (n.radius || 0) + 'px',
      overflow: n.clip || n.scroll || n.type === 'image' ? 'hidden' : 'visible',
    }
    if (n.blendMode) css['mix-blend-mode'] = n.blendMode
    if (n.corners)
      css['border-radius'] = n.corners
        .map((x) => Math.min(x, n.w / 2, n.h / 2) + 'px')
        .join(' ')
    if (n.rotation) css.transform = 'rotate(' + n.rotation + 'deg)'
    if (n.blur) css.filter = 'blur(' + n.blur + 'px)'
    if (n.backdropBlur)
      css['backdrop-filter'] = 'blur(' + n.backdropBlur + 'px)'
    if (n.shadow) {
      const s = n.shadow
      css[n.type === 'text' ? 'text-shadow' : 'box-shadow'] = [
        s.x + 'px',
        s.y + 'px',
        s.blur + 'px',
        color(s.color),
      ].join(' ')
    }
    let content = ''
    if (n.type === 'text') {
      const size = n.size || 16
      Object.assign(css, {
        'font-family':
          n.fontFamily && /^[\w ,.-]+$/.test(n.fontFamily)
            ? n.fontFamily
            : n.font === 'serif'
              ? 'Georgia,serif'
              : 'Inter,Arial,sans-serif',
        'font-weight': n.weight || 400,
        'font-size': size + 'px',
        'line-height': E.textStep(n) + 'px',
        'letter-spacing': (n.letterSpacing || 0) + 'px',
        'text-align': ['left', 'right', 'center'].includes(n.align)
          ? n.align
          : 'left',
        color: color(n.fill),
        'white-space': 'pre',
      })
      content = E.rich({ ...n, text: overrides[n.id] ?? n.text })
        .map((parts) =>
          parts
            .map(({ text, style: s }) =>
              s.to
                ? '<span style="' +
                  e(
                    (s.weight ? 'font-weight:' + s.weight + ';' : '') +
                      (s.size ? 'font-size:' + s.size + 'px;' : '') +
                      (s.letterSpacing != null
                        ? 'letter-spacing:' + s.letterSpacing + 'px;'
                        : '') +
                      (s.italic ? 'font-style:italic;' : '') +
                      (s.underline ? 'text-decoration:underline;' : '') +
                      (s.fill ? 'color:' + color(s.fill) : ''),
                  ) +
                  '">' +
                  e(text) +
                  '</span>'
                : e(text),
            )
            .join(''),
        )
        .join('\n')
    } else if (n.type === 'instance') {
      const branch = E.expand(d, map, n, { overrides, swaps }),
        ref = branch.master
      content =
        '<div style="transform-origin:0 0;transform:scale(' +
        n.w / ref.w +
        ',' +
        n.h / ref.h +
        ')">' +
        draw(ref, true, branch.overrides, branch.tree, branch.swaps) +
        '</div>'
    } else if (n.type === 'image') {
      const src = n.asset ? d.assets[n.asset] : n.src
      const box = E.imageBox(n, src)
      if (!images.has(src)) images.set(src, '--image-' + images.size)
      css['background-image'] = 'var(' + images.get(src) + ')'
      css['background-size'] = box.w + 'px ' + box.h + 'px'
      css['background-position'] = box.x + 'px ' + box.y + 'px'
      css['background-repeat'] = 'no-repeat'
    } else if (n.type === 'path') {
      content =
        '<svg width="100%" height="100%" viewBox="' +
        e(n.viewBox || '0 0 24 24') +
        '" preserveAspectRatio="none"><path d="' +
        e(n.path) +
        '" fill="' +
        color(n.fill) +
        '" stroke="' +
        color(n.stroke) +
        '" stroke-width="' +
        (n.strokeWidth ?? 1) +
        '" ' +
        (n.strokeDash?.length
          ? 'stroke-dasharray="' + n.strokeDash.join(' ') + '" '
          : '') +
        'stroke-linejoin="round" stroke-linecap="round"/></svg>'
    } else {
      css.background = color(n.fill)

      if (n.type === 'ellipse') css['border-radius'] = '50%'
      if (n.stroke && n.stroke !== 'none') {
        css.outline =
          (n.strokeWidth ?? 1) +
          (n.strokeDash?.length ? 'px dashed ' : 'px solid ') +
          color(n.stroke)
        css['outline-offset'] = -(n.strokeWidth ?? 1) / 2 + 'px'
      }
    }
    if (n.gradient)
      css.background =
        (n.gradient.type === 'linear'
          ? 'linear-gradient(' + (n.gradient.angle ?? 180) + 'deg,'
          : 'radial-gradient(') +
        n.gradient.stops
          .map((s) => color(s.color) + ' ' + 100 * s.offset + '%')
          .join(',') +
        ')'
    if (n.type === 'text' && n.gradient) {
      css['background-clip'] = 'text'
      css.color = 'transparent'
    }
    if (n.fills?.length) {
      const fills = [...n.fills]
        .reverse()
        .map((v) => 'linear-gradient(' + color(v) + ',' + color(v) + ')')
      css.background = [...fills, css.background || color(n.fill)].join(',')
    }
    if (n.maskId) {
      const m = E.children(tree, n.parent).find((v) => v.id === n.maskId)
      if (m) {
        const k = 'formaMask' + ++serial
        content +=
          '<svg width="0" height="0" style="position:absolute"><defs><clipPath id="' +
          k +
          '">' +
          E.clipGeometry(n, m) +
          '</clipPath></defs></svg>'
        css['clip-path'] = 'url(#' + k + ')'
      }
    }
    content += E.children(tree, n.id)
      .map((c) => draw(c, false, overrides, tree, swaps))
      .join('')
    const tag = top && n === frame ? 'main' : 'div'
    return (
      '<' +
      tag +
      ' data-layer="' +
      e(n.name || n.id) +
      '" style="' +
      e(
        Object.entries(css)
          .map(([k, v]) => k + ':' + v)
          .join(';'),
      ) +
      '">' +
      content +
      '</' +
      tag +
      '>\n'
    )
  }
  const body = draw(frame, true)
  const vars = [...images]
    .map(([src, name]) => name + ':url("' + (assets[src] || src) + '");')
    .join('')
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    e(frame.name) +
    '</title><style>@font-face{font-family:Inter;font-weight:100 900;src:url(' +
    assets.font +
    ') format("woff2")}body{margin:0}*{box-sizing:border-box}:root{' +
    vars +
    '}</style><body>' +
    body +
    '</body></html>'
  )
}
module.exports = { frameHTML }
