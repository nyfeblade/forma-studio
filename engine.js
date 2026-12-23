;(function (root) {
  const clone = structuredClone,
    escape = (s) =>
      String(s ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
  const types =
    'page frame group rect ellipse text path image component instance html'.split(
      ' ',
    )
  const children = (d, id) => d.nodes.filter((n) => n.parent === id)
  // Reference images belong to the design brief. They never become canvas nodes.
  const referenceKeys = new Set([
    'id',
    'name',
    'src',
    'source',
    'notes',
    'frame',
    'focus',
    'origin',
    'analysis',
    'mobileSrc',
  ])
  function validateReferences(d, ids) {
    if (d.references === undefined) return
    if (!Array.isArray(d.references)) throw Error('Expected a reference list')
    const keys = new Set()
    let total = 0
    for (const r of d.references) {
      if (
        !r ||
        typeof r.id !== 'string' ||
        !/^[a-zA-Z][\w-]{0,99}$/.test(r.id) ||
        keys.has(r.id) ||
        ids.has(r.id)
      )
        throw Error('Invalid or duplicate reference ID')
      keys.add(r.id)
      for (const [k, v] of Object.entries(r)) {
        if (k === 'analysis') continue
        if (
          !referenceKeys.has(k) ||
          typeof v !== 'string' ||
          (k !== 'src' &&
            k !== 'mobileSrc' &&
            v.length > (k === 'notes' ? 8000 : k === 'source' ? 2048 : 200))
        )
          throw Error('Invalid reference field ' + k)
      }
      if (!r.name?.trim() || !(r.src || r.notes?.trim() || r.source))
        throw Error('Include a reference name and an image, source or note.')
      if (r.frame && ids.get(r.frame)?.type !== 'frame')
        throw Error('Unknown reference frame ' + r.frame)
      if (
        r.source &&
        /^[a-z]+:/i.test(r.source) &&
        !/^https?:\/\//i.test(r.source)
      )
        throw Error('Use HTTP or HTTPS for a source link.')
      if (r.source && /^https?:\/\//i.test(r.source)) {
        const u = new URL(r.source)
        if (u.username || u.password)
          throw Error('Remove credentials from the reference URL.')
      }
      if ('analysis' in r || 'mobileSrc' in r) {
        const info = r.analysis
        if (
          !r.src ||
          !r.mobileSrc ||
          !r.source ||
          !info?.desktop ||
          !info?.mobile ||
          typeof info.capturedAt !== 'string' ||
          !Array.isArray(info.ideas) ||
          !Array.isArray(info.changes) ||
          JSON.stringify(info).length > 18000
        )
          throw Error('Incomplete URL capture.')
        for (const v of [info.desktop, info.mobile]) {
          if (
            !Array.isArray(v.spacing) ||
            !Array.isArray(v.layouts) ||
            !Array.isArray(v.radii) ||
            !Array.isArray(v.palette) ||
            !v.palette.every(
              (c) => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c),
            ) ||
            !Number.isFinite(v.width) ||
            !Number.isFinite(v.height) ||
            !v.body
          )
            throw Error('Malformed capture measurements.')
        }
      }
      for (const imageData of [r.src, r.mobileSrc].filter(Boolean)) {
        if (imageData.length > 8388650)
          throw Error('Each reference must be at most 6 MiB.')
        if (
          !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(
            imageData,
          )
        )
          throw Error('Use PNG, JPEG, WebP or GIF for references.')
        const [prefix, data] = imageData.split(',')
        const header = atob(data.slice(0, 24))
        if (
          data.length % 4 !== 0 ||
          !{
            'data:image/png;base64': header.startsWith('\x89PNG\r\n\x1a\n'),
            'data:image/jpeg;base64': header.startsWith('\xff\xd8\xff'),
            'data:image/webp;base64':
              header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP',
            'data:image/gif;base64': /^GIF8[79]a/.test(header),
          }[prefix]
        )
          throw Error('Invalid reference image header.')
        total += imageData.length
      }
    }
    if (total > 26_700_000)
      throw Error('Reference library exceeds 20 MB. Remove or resize an image.')
  }
  // Search observed values. JSON keys would match absent features like menu:false.
  function analysisText(a) {
    if (!a) return ''
    const words = [
      'website desktop mobile',
      a.capturedAt,
      ...a.changes,
      ...a.ideas,
    ]
    for (const v of [a.desktop, a.mobile]) {
      words.push(
        v.title,
        v.url,
        v.theme,
        v.background,
        ...v.palette,
        ...v.layouts,
        v.width + 'px',
        v.height + 'px',
        v.navLinks ? 'navigation links' : '',
        v.menu ? 'menu' : '',
        v.mediaPercent ? 'media ' + v.mediaPercent + '%' : '',
        v.overflow ? 'overflow' : '',
      )
      for (const t of [v.heading, v.body].filter(Boolean)) {
        words.push(
          t === v.heading ? 'heading' : 'body',
          t.family,
          t.size + 'px',
          t.weight,
          t.align,
          t.lineHeight,
          t.color,
          t.text,
        )
      }
      if (v.action)
        words.push(
          'action',
          v.action.kind,
          v.action.label,
          v.action.background,
          v.action.height + 'px',
          v.action.radius,
        )
      if (v.spacing.length)
        words.push('spacing', ...v.spacing.map((x) => x + 'px'))
      if (v.radii.length) words.push('radius', ...v.radii.map((x) => x + 'px'))
    }
    return words.join(' ')
  }
  function referenceList(d, frame, query = '') {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (d.references || [])
      .filter((r) => {
        if (frame && r.frame && r.frame !== frame) return false
        if (!terms.length) return true
        const scope = r.frame
          ? d.nodes.find((n) => n.id === r.frame)?.name
          : 'Project'
        const text = [
          r.id,
          r.name,
          r.source,
          r.origin,
          r.focus,
          r.notes,
          analysisText(r.analysis),
          r.frame,
          scope,
        ]
          .join(' ')
          .toLowerCase()
        return terms.every((term) => text.includes(term))
      })
      .map(({ src, mobileSrc, ...meta }) => ({
        ...meta,
        image: !!(src || meta.image),
      }))
  }
  function exportDesign(doc) {
    const { references, ...design } = doc
    return design
  }
  function validate(d) {
    if (d.formatVersion !== undefined && d.formatVersion !== 1)
      throw Error(
        'Unsupported project format. Update Forma to open this file. No changes saved.',
      )
    if (!Array.isArray(d.nodes) || !d.nodes.some((n) => n.type === 'page'))
      throw Error('A document needs a page')
    const ids = new Map()
    for (const n of d.nodes) {
      if (
        !/^[a-zA-Z][\w-]{0,99}$/.test(n.id) ||
        typeof n.id !== 'string' ||
        ids.has(n.id) ||
        !types.includes(n.type)
      )
        throw Error('Invalid or duplicate layer ' + n.id)
      ids.set(n.id, n)
      if (
        n.type !== 'page' &&
        (![n.x, n.y, n.w, n.h].every(Number.isFinite) || n.w <= 0 || n.h <= 0)
      )
        throw Error('Invalid bounds on ' + n.id)
      for (const k of [
        'size',
        'weight',
        'radius',
        'gap',
        'pad',
        'strokeWidth',
        'rotation',
        'opacity',
        'lineHeight',
      ])
        if (n[k] != null && !Number.isFinite(n[k]))
          throw Error('Invalid ' + k + ' on ' + n.id)
      if (
        n.type === 'image' &&
        !/^((?:mountains|hiker|peaks)\.webp|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/.test(
          n.src,
        )
      )
        throw Error('Use an embedded raster image')
    }
    for (const n of d.nodes) {
      if (
        n.type === 'page'
          ? n.parent != null
          : !['frame', 'group', 'component', 'page'].includes(
              ids.get(n.parent)?.type,
            )
      )
        throw Error('Invalid parent for ' + n.id)
      if (n.type === 'instance' && ids.get(n.ref)?.type !== 'component')
        throw Error('Missing component for ' + n.id)
      if (n.link && ids.get(n.link)?.type !== 'frame')
        throw Error('Missing frame for link on ' + n.id)
    }
    validateReferences(d, ids)
    const done = new Set(),
      path = new Set()
    function visit(n) {
      if (path.has(n)) throw Error('Circular hierarchy or instance ' + n.id)
      if (done.has(n)) return
      path.add(n)
      if (n.parent) visit(ids.get(n.parent))
      path.delete(n)
      done.add(n)
    }
    d.nodes.forEach(visit)
    done.clear()
    let count = 0
    function walk(n) {
      if (path.has(n) || ++count > 20000)
        throw Error('Circular component or more than 20,000 expanded nodes')
      path.add(n)
      if (n.type === 'instance') walk(ids.get(n.ref))
      children(d, n.id).forEach(walk)
      path.delete(n)
    }
    d.nodes.filter((n) => n.type === 'page').forEach(walk)
    return d
  }
  function apply(doc, ops) {
    const d = clone({ ...doc, references: undefined })
    if (doc.references) d.references = doc.references.map((r) => ({ ...r }))
    for (const o of ops) {
      const n = d.nodes.find((n) => n.id === o.id)
      if (o.op === 'add') d.nodes.push(clone(o.node))
      else if (o.op === 'tokens') d.tokens = { ...d.tokens, ...o.values }
      else if (o.op === 'brief') d.brief = o.value
      else if (o.op === 'addReference') {
        ;(d.references ??= []).push({ ...o.reference })
      } else if (o.op === 'editReference' || o.op === 'removeReference') {
        const r = d.references?.find((r) => r.id === o.id)
        if (!r) throw Error('Unknown reference ' + o.id)
        if (o.op === 'removeReference')
          d.references = d.references.filter((v) => v !== r)
        else {
          if (
            !o.props ||
            ['id', 'src', 'mobileSrc', 'analysis', 'origin'].some(
              (k) => k in o.props,
            ) ||
            (r.analysis && 'source' in o.props && o.props.source !== r.source)
          )
            throw Error('Edit reference metadata only.')
          for (const [k, v] of Object.entries(o.props)) {
            if (!referenceKeys.has(k))
              throw Error('Invalid reference field ' + k)
            r[k] = v
          }
        }
      } else if (!n) throw Error('Unknown layer ' + o.id)
      else if (o.op === 'set') {
        if (o.props.id || o.props.type)
          throw Error('IDs and types are immutable')
        Object.assign(n, o.props)
      } else if (o.op === 'remove') {
        const ids = new Set([n.id])
        for (const id of ids) children(d, id).forEach((c) => ids.add(c.id))
        for (const ref of d.references || [])
          if (ids.has(ref.frame)) ref.frame = ''
        d.nodes = d.nodes.filter((c) => !ids.has(c.id))
        d.nodes.forEach((c) => {
          if (ids.has(c.link)) delete c.link
        })
      } else if (o.op === 'order') {
        d.nodes.splice(d.nodes.indexOf(n), 1)
        const list = children(d, n.parent)
        const next = list[o.index]
        d.nodes.splice(next ? d.nodes.indexOf(next) : d.nodes.length, 0, n)
      } else throw Error('Unknown operation')
    }
    return validate(d)
  }
  function layout(doc) {
    const d = clone({ ...doc, references: undefined }),
      map = new Map(d.nodes.map((n) => [n.id, n]))
    function place(p) {
      let offset = p.pad || 0
      for (const n of children(d, p.id)) {
        if (n.hidden) continue
        if (p.layout === 'row' || p.layout === 'column') {
          const row = p.layout === 'row',
            pad = p.pad || 0
          n.x = row ? offset : pad
          n.y = row ? pad : offset
          if (n.stretch)
            n[row ? 'h' : 'w'] = Math.max(1, (row ? p.h : p.w) - pad * 2)
          offset += (row ? n.w : n.h) + (p.gap || 0)
        }
        n.ax = (p.ax || 0) + n.x
        n.ay = (p.ay || 0) + n.y
        place(n)
      }
    }
    d.nodes.filter((n) => n.type === 'page').forEach(place)
    return { d, map }
  }
  const color = (d, s) =>
    s?.[0] === '$' ? d.tokens?.[s.slice(1)] || '#ff00ff' : s || 'none'
  function lines(n) {
    const lines = []
    for (const paragraph of String(n.text ?? '').split('\n')) {
      let line = ''
      for (const word of paragraph.split(' ')) {
        let next = line ? line + ' ' + word : word
        if (line && width(next, n) > n.w) {
          lines.push(line)
          line = word
        } else line = next
      }
      lines.push(line)
    }
    return lines
  }
  function width(s, n) {
    return (
      Array.from(s).reduce(
        (a, c) =>
          a +
          (' il.,!|:'.includes(c)
            ? 0.27
            : 'MW@%'.includes(c)
              ? 0.89
              : c.charCodeAt(0) > 255
                ? 1
                : 0.54),
        0,
      ) *
      (n.size || 16) *
      ((n.weight || 400) > 550 ? 1.05 : 1)
    )
  }
  function svg(doc, id, assets = {}, interactive = false) {
    const { d, map } = layout(doc),
      frame = map.get(id)
    if (!frame || frame.type === 'page') throw Error('Choose a frame or layer')
    let serial = 0
    const e = escape
    function draw(n, top = false, instance = false, overrides = {}) {
      if (n.hidden) return ''
      const k = 'c' + id + '_' + ++serial,
        w = n.w,
        h = n.h,
        r = n.radius || 0
      const paint = (v) => {
        const c = color(d, v)
        return /^(none|transparent|#[0-9a-f]{3,8})$/i.test(c) ? c : 'none'
      }
      const fill = paint(n.fill),
        stroke = paint(n.stroke)
      const attrs =
        ' fill="' +
        fill +
        '" stroke="' +
        stroke +
        '" stroke-width="' +
        (n.strokeWidth ?? 1) +
        '"'
      let body = '',
        defs = ''
      const box = '<rect width="' + w + '" height="' + h + '" rx="' + r + '"'
      if (n.type === 'text') {
        const size = n.size || 16,
          step = n.lineHeight || size * 1.25
        const a =
            n.align === 'center'
              ? 'middle'
              : n.align === 'right'
                ? 'end'
                : 'start',
          x = a === 'middle' ? w / 2 : a === 'end' ? w : 0
        body =
          '<text font-family="' +
          (n.font === 'serif' ? 'Georgia,serif' : 'Inter,Arial,sans-serif') +
          '" font-weight="' +
          (n.weight || 400) +
          '" font-size="' +
          size +
          '" text-anchor="' +
          a +
          '"' +
          attrs +
          '>' +
          lines({ ...n, text: overrides[n.id] ?? n.text })
            .map(
              (l, i) =>
                '<tspan x="' +
                x +
                '" y="' +
                (size * 0.88 + i * step) +
                '">' +
                e(l) +
                '</tspan>',
            )
            .join('') +
          '</text>'
      } else if (n.type === 'ellipse')
        body =
          '<ellipse cx="' +
          w / 2 +
          '" cy="' +
          h / 2 +
          '" rx="' +
          w / 2 +
          '" ry="' +
          h / 2 +
          '"' +
          attrs +
          '/>'
      else if (n.type === 'image')
        body =
          '<image width="' +
          w +
          '" height="' +
          h +
          '" preserveAspectRatio="xMidYMid slice" href="' +
          e(assets[n.src] || n.src) +
          '"/>'
      else if (n.type === 'path')
        body =
          '<svg width="' +
          w +
          '" height="' +
          h +
          '" viewBox="' +
          e(n.viewBox || '0 0 24 24') +
          '" preserveAspectRatio="none"><path d="' +
          e(n.path) +
          '" stroke-linecap="round" stroke-linejoin="round"' +
          attrs +
          '/></svg>'
      else if (n.type === 'instance') {
        const ref = map.get(n.ref)
        body =
          '<g transform="scale(' +
          w / ref.w +
          ' ' +
          h / ref.h +
          ')">' +
          draw(ref, true, true, n.overrides || {}) +
          '</g>'
      } else if (n.type === 'html') {
        body =
          '<foreignObject width="' +
          w +
          '" height="' +
          h +
          '"><iframe xmlns="http://www.w3.org/1999/xhtml" sandbox="allow-scripts" title="' +
          e(n.name) +
          '" style="border:none;width:100%;height:100%;pointer-events:' +
          (interactive ? 'auto' : 'none') +
          '" srcdoc="' +
          e(n.html) +
          '"></iframe></foreignObject>'
      } else body = box + attrs + '/>'
      body += children(d, n.id)
        .map((c) => draw(c, false, instance, overrides))
        .join('')
      if (n.clip || n.type === 'image') {
        defs = '<defs><clipPath id="' + k + '">' + box + '/></clipPath></defs>'
        body = '<g clip-path="url(#' + k + ')">' + body + '</g>'
      }
      return (
        defs +
        '<g ' +
        (!instance ? 'data-id="' + n.id + '" ' : '') +
        (n.link
          ? 'data-link="' + e(n.link) + '" style="cursor:pointer" '
          : '') +
        'transform="translate(' +
        (top ? 0 : n.x) +
        ' ' +
        (top ? 0 : n.y) +
        ') rotate(' +
        (n.rotation || 0) +
        ' ' +
        w / 2 +
        ' ' +
        h / 2 +
        ')" opacity="' +
        (n.opacity ?? 1) +
        '">' +
        body +
        '</g>'
      )
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      frame.w +
      '" height="' +
      frame.h +
      '" viewBox="0 0 ' +
      frame.w +
      ' ' +
      frame.h +
      '">' +
      (assets.font
        ? '<style>@font-face{font-family:Inter;src:url(' +
          assets.font +
          ')}</style>'
        : '') +
      draw(frame, true) +
      '</svg>'
    )
  }
  function review(doc) {
    const { d, map } = layout(doc),
      issues = []
    const add = (n, level, title, fix) =>
      issues.push({ id: n.id, level, title, fix })
    function lum(hex) {
      if (!/^#[a-f0-9]{6}$/i.test(hex)) return null
      return hex
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16) / 255)
        .reduce(
          (a, c, i) =>
            a +
            [0.2126, 0.7152, 0.0722][i] *
              (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
          0,
        )
    }
    for (const n of d.nodes) {
      if (n.type === 'page' || n.ax == null) continue
      const p = map.get(n.parent),
        siblings = children(d, p.id)
      if (
        p.type !== 'page' &&
        (n.x < 0 || n.y < 0 || n.x + n.w > p.w + 1 || n.y + n.h > p.h + 1)
      )
        add(
          n,
          p.clip ? 'error' : 'review',
          'Extends beyond ' + (p.name || p.id),
          'Check cropped content. Resize the parent or reduce padding and gaps before shrinking text.',
        )
      if (n.link && Math.min(n.w, n.h) < 44)
        add(
          n,
          'review',
          'Small interactive target',
          'Increase the linked area to 44 × 44 or larger for touch, keeping the visible icon compact.',
        )
      if (n.type === 'text') {
        const size = n.size || 16,
          ls = lines(n)
        if (size < 12)
          add(
            n,
            'review',
            'Small type',
            'Try 12–14 px for labels and 16 px for reading. Check at actual size.',
          )
        if (
          (ls.length - 1) * (n.lineHeight || size * 1.25) + size > n.h + 1 ||
          ls.some((l) => width(l, n) > n.w + 2)
        )
          add(
            n,
            'error',
            'Text may overflow',
            'Give the copy more width or height. Verify the longest translated string at 100%.',
          )
        let bg = p,
          uncertain = false,
          cur = n
        while (bg) {
          const peers = children(d, bg.id)
          const under = peers
            .slice(0, peers.indexOf(cur))
            .reverse()
            .find(
              (b) =>
                !b.hidden &&
                b.x < cur.x + cur.w &&
                b.y < cur.y + cur.h &&
                b.x + b.w > cur.x &&
                b.y + b.h > cur.y &&
                (b.fill || b.type === 'image'),
            )
          if (under) {
            bg = under
            uncertain =
              under.type !== 'rect' ||
              under.opacity < 1 ||
              under.x > cur.x ||
              under.y > cur.y ||
              under.x + under.w < cur.x + cur.w ||
              under.y + under.h < cur.y + cur.h
            break
          }
          if (bg.fill && bg.fill !== 'none') break
          cur = bg
          bg = map.get(bg.parent)
        }
        const a = lum(color(d, n.fill)),
          b = lum(color(d, bg?.fill)),
          min = size >= 24 || (size >= 19 && n.weight >= 700) ? 3 : 4.5
        if (
          uncertain ||
          a == null ||
          b == null ||
          n.opacity < 1 ||
          bg?.opacity < 1
        )
          add(
            n,
            'review',
            'Check text against artwork',
            'Inspect the least legible area at actual size. Add an opaque backing if necessary.',
          )
        else {
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          if (ratio < min)
            add(
              n,
              'error',
              'Estimated contrast ' + ratio.toFixed(2) + ':1',
              'Change foreground or background for at least ' +
                min +
                ':1. Preserve the semantic color token.',
            )
        }
      }
      if (n.type === 'frame') {
        const kids = children(d, n.id).filter((x) => !x.hidden)
        const texts = kids.filter((x) => x.type === 'text')
        if (texts.length >= 3 && new Set(texts.map((x) => x.size)).size === 1)
          add(
            n,
            'review',
            'Flat type hierarchy',
            'Choose one leading message. Test a larger, stronger heading with quieter supporting copy.',
          )
        if (!kids.some((x) => x.link || x.type === 'html'))
          add(
            n,
            'review',
            'No direct prototype action',
            'If this is a task screen, wire the primary next step and make the result reversible.',
          )
        if (new Set(texts.map((x) => x.size)).size > 6)
          add(
            n,
            'review',
            'Many type sizes',
            'Consolidate near-duplicates into title, body and label styles.',
          )
        for (const t of texts) {
          const near = texts.find((z) => z !== t && z.x < t.x && t.x - z.x <= 3)
          if (near)
            add(
              t,
              'review',
              'Left edge differs by ' + (t.x - near.x) + ' px',
              'Align with ' + near.id + ' unless this is optical compensation.',
            )
        }
      }
      if (n.type === 'html')
        add(
          n,
          'review',
          'Embedded interface',
          'Run accessibility and overflow checks in the HTML Lab. Test focus order and error recovery by keyboard.',
        )
    }
    return issues
  }
  const api = {
    exportDesign,
    referenceList,
    apply,
    validate,
    layout,
    svg,
    review,
    children,
    escape,
    types,
  }
  if (typeof module !== 'undefined') module.exports = api
  else root.Engine = api
})(globalThis)
