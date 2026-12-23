// Authored bounds are the constraint reference. All measurements and placement
// operate on the resolved copy, never on the saved nodes or token bindings.
;(function (root) {
  const mainAlign = [
    'start',
    'center',
    'end',
    'space-between',
    'space-around',
    'space-evenly',
  ]
  const crossAlign = ['start', 'center', 'end', 'stretch', 'baseline']
  const modes = ['fixed', 'hug', 'fill']
  const enums = {
    layout: ['free', 'row', 'column', 'grid'],
    widthMode: modes,
    heightMode: modes,
    justify: mainAlign,
    alignItems: crossAlign,
    alignSelf: ['auto', ...crossAlign],
    alignContent: [...mainAlign, 'stretch'],
    constraintX: ['left', 'center', 'right', 'stretch', 'scale'],
    constraintY: ['top', 'center', 'bottom', 'stretch', 'scale'],
  }
  const metrics = [
    'columns',
    'columnSpan',
    'rowSpan',
    'minColumnWidth',
    'minW',
    'maxW',
    'minH',
    'maxH',
    'grow',
    'basis',
    'rowGap',
    'columnGap',
    'padLeft',
    'padRight',
    'padTop',
    'padBottom',
  ]
  const flags = ['absolute', 'wrap', 'reverse', 'responsive']
  const keys = [...Object.keys(enums), ...metrics, ...flags, 'breakpoints']
  const allowed = new Set([
    ...keys,
    'x',
    'y',
    'w',
    'h',
    'gap',
    'pad',
    'stretch',
    'hidden',
    'size',
    'lineHeight',
    'letterSpacing',
    'weight',
  ])
  allowed.delete('breakpoints')
  function validate(n) {
    const fail = (key) => {
      throw Error('Invalid ' + key + ' on ' + n.id)
    }
    function properties(obj) {
      for (const [name, options] of Object.entries(enums))
        if (obj[name] != null && !options.includes(obj[name])) fail(name)
      for (const key of metrics)
        if (
          obj[key] != null &&
          (!Number.isFinite(obj[key]) ||
            obj[key] < 0 ||
            (['grow', 'maxW', 'maxH'].includes(key) && obj[key] === 0))
        )
          fail(key)
      for (const key of ['columns', 'columnSpan', 'rowSpan'])
        if (
          obj[key] != null &&
          (!Number.isInteger(obj[key]) || obj[key] < 1 || obj[key] > 64)
        )
          fail(key)
      for (const key of flags)
        if (obj[key] != null && typeof obj[key] !== 'boolean') fail(key)
      if (
        (obj.minW > obj.maxW && obj.maxW != null) ||
        (obj.minH > obj.maxH && obj.maxH != null)
      )
        fail('min/max range')
    }
    properties(n)
    if (n.breakpoints != null) {
      if (!Array.isArray(n.breakpoints) || n.breakpoints.length > 32)
        fail('breakpoints')
      for (const rule of n.breakpoints) {
        if (
          !rule ||
          !rule.set ||
          typeof rule.set !== 'object' ||
          Array.isArray(rule.set) ||
          (rule.minWidth == null && rule.maxWidth == null) ||
          [rule.minWidth, rule.maxWidth].some(
            (v) => v != null && (!Number.isFinite(v) || v < 0),
          ) ||
          (rule.maxWidth != null && rule.minWidth > rule.maxWidth)
        )
          fail('breakpoint range')
        for (const [key, v] of Object.entries(rule.set)) {
          if (
            (key === 'letterSpacing' && !Number.isFinite(v)) ||
            (key === 'weight' && (!Number.isFinite(v) || v < 1 || v > 1000))
          )
            fail(key)
          if (!allowed.has(key)) fail('breakpoint field ' + key)
          if (['hidden', 'stretch'].includes(key) && typeof v !== 'boolean')
            fail(key)
          if (
            ['x', 'y', 'w', 'h', 'size', 'lineHeight', 'gap', 'pad'].includes(
              key,
            ) &&
            (!Number.isFinite(v) ||
              (['w', 'h', 'size', 'lineHeight'].includes(key) && v <= 0))
          )
            fail(key)
        }
        properties({ ...n, ...rule.set })
      }
    }
  }
  const dim = {
    w: {
      mode: 'widthMode',
      lo: 'minW',
      hi: 'maxW',
      pos: 'x',
      pin: 'constraintX',
      end: 'right',
    },
    h: {
      mode: 'heightMode',
      lo: 'minH',
      hi: 'maxH',
      pos: 'y',
      pin: 'constraintY',
      end: 'bottom',
    },
  }
  function clamp(n, k, v) {
    return Math.max(1, n[dim[k].lo] || 0, Math.min(n[dim[k].hi] ?? Infinity, v))
  }
  function anchor(n, b, k, before, after) {
    const { pos, pin, end, mode } = dim[k],
      rule = n[pin],
      delta = after - before
    let v = b[pos],
      s = b[k]
    if (rule === 'scale') {
      v *= after / before
      s *= after / before
    } else if (rule === 'stretch' || n[mode] === 'fill') s += delta
    else if (rule === end) v += delta
    else if (rule === 'center') v += delta / 2
    if (rule === 'stretch' || rule === 'scale' || n[mode] === 'fill')
      n[k] = clamp(n, k, s)
    else if (rule === end) v -= n[k] - s
    else if (rule === 'center') v -= (n[k] - s) / 2
    n[pos] = v
  }
  function distribute(space, how, count, gap) {
    if (space <= 0) return [0, gap]
    switch (how) {
      case 'center':
        return [space / 2, gap]
      case 'end':
        return [space, gap]
      case 'space-between':
        return [0, count > 1 ? gap + space / (count - 1) : gap]
      case 'space-around':
        return [space / (2 * count), gap + space / count]
      case 'space-evenly':
        return [space / (count + 1), gap + space / (count + 1)]
      default:
        return [0, gap]
    }
  }
  // Water filling redistributes unused room after siblings hit their bounds.
  function share(items, k, room) {
    let left = items
    while (left.length) {
      const total = left.reduce((sum, n) => sum + (n.grow || 1), 0)
      const sizes = left.map((n) => (room * (n.grow || 1)) / total)
      const delta = left.reduce(
        (sum, n, i) => sum + clamp(n, k, sizes[i]) - sizes[i],
        0,
      )
      let frozen = 0
      const next = []
      for (let i = 0; i < left.length; i++) {
        const n = left[i],
          v = sizes[i]
        n[k] = clamp(n, k, v)
        if (delta > 0 ? n[k] > v : n[k] < v) {
          room -= n[k]
          frozen++
        } else next.push(n)
      }
      if (!frozen || Math.abs(delta) < 1e-6) break
      left = next
    }
  }
  // Row-major placement with equal columns and content-sized rows. A span
  // reserves its cells on later rows. Fixed children can expose overflow.
  function grid(p, kids, hug, bases) {
    const pad = p.pad || 0,
      l = p.padLeft ?? pad,
      r = p.padRight ?? pad,
      top = p.padTop ?? pad,
      bottom = p.padBottom ?? pad
    const dx = p.columnGap ?? p.gap ?? 0,
      dy = p.rowGap ?? p.gap ?? 0
    const flow = kids.filter((n) => !n.absolute)
    if (p.reverse) flow.reverse()
    const cols =
      p.columns ||
      Math.min(
        64,
        Math.max(
          1,
          Math.floor(
            (p.w - l - r + dx) / Math.max(1, (p.minColumnWidth || 160) + dx),
          ),
        ),
      )
    let row = 0,
      col = 0
    const until = Array(cols).fill(0),
      placed = [],
      heights = []
    let minWidth = p.minColumnWidth || 0
    for (const n of flow) {
      const w = Math.min(cols, n.columnSpan || 1),
        h = n.rowSpan || 1
      while (true) {
        if (col + w > cols) {
          row++
          col = 0
        }
        const blocked = until.slice(col, col + w).findIndex((v) => v > row)
        if (blocked === -1) break
        col += blocked + 1
      }
      placed.push({ n, row, col, w, h })
      for (let i = col; i < col + w; i++) until[i] = row + h
      col += w
      while (heights.length < row + h) heights.push(0)
      const wanted = n.widthMode === 'fill' ? (n.minW ?? bases.get(n).w) : n.w
      minWidth = Math.max(minWidth, (wanted - (w - 1) * dx) / w)
    }
    if (hug('w')) p.w = clamp(p, 'w', l + r + minWidth * cols + dx * (cols - 1))
    const cw = (p.w - l - r - dx * (cols - 1)) / cols
    for (const { n, row, h } of [...placed].sort((a, b) => a.h - b.h)) {
      const needed = n.heightMode === 'fill' ? (n.minH ?? bases.get(n).h) : n.h
      const occupied = heights
        .slice(row, row + h)
        .reduce((a, b) => a + b, dy * (h - 1))
      const extra = Math.max(0, needed - occupied) / h
      for (let i = row; i < row + h; i++) heights[i] += extra
    }
    const total = heights.reduce(
      (a, b) => a + b,
      Math.max(0, heights.length - 1) * dy,
    )
    if (hug('h')) p.h = clamp(p, 'h', top + bottom + total)
    const extra = p.h - top - bottom - total
    const [offset, gap] = distribute(
      extra,
      p.alignContent,
      heights.length || 1,
      dy,
    )
    const y = [top + offset]
    for (const size of heights)
      y.push(
        y.at(-1) +
          size +
          gap +
          (p.alignContent === 'stretch'
            ? Math.max(0, extra) / heights.length
            : 0),
      )
    for (const { n, row, col, w, h } of placed) {
      const width = cw * w + (w - 1) * dx,
        height = y[row + h] - y[row] - gap
      const align =
        n.alignSelf && n.alignSelf !== 'auto' ? n.alignSelf : p.alignItems
      if (n.widthMode === 'fill') n.w = clamp(n, 'w', width)
      if (n.heightMode === 'fill' || (!n.heightMode && align === 'stretch'))
        n.h = clamp(n, 'h', height)
      n.x =
        l +
        col * (cw + dx) +
        (p.justify === 'center'
          ? (width - n.w) / 2
          : p.justify === 'end'
            ? width - n.w
            : 0)
      n.y =
        y[row] +
        (align === 'center'
          ? (height - n.h) / 2
          : align === 'end'
            ? height - n.h
            : 0)
    }
  }
  function stack(p, kids, hug, bases) {
    if (p.layout === 'grid') return grid(p, kids, hug, bases)
    const row = p.layout === 'row',
      m = row ? 'w' : 'h',
      c = row ? 'h' : 'w'
    const mainPos = dim[m].pos,
      crossPos = dim[c].pos
    const pad = p.pad || 0,
      left = p.padLeft ?? pad,
      right = p.padRight ?? pad,
      top = p.padTop ?? pad,
      bottom = p.padBottom ?? pad
    const mainStart = row ? left : top,
      crossStart = row ? top : left
    const mainPad = row ? left + right : top + bottom,
      crossPad = row ? top + bottom : left + right
    const gap = (row ? p.columnGap : p.rowGap) ?? p.gap ?? 0
    const lineGap = (row ? p.rowGap : p.columnGap) ?? p.gap ?? 0
    const room = hug(m) ? (p[dim[m].hi] ?? Infinity) - mainPad : p[m] - mainPad
    const tracks = []
    let line
    const flow = kids.filter((n) => !n.absolute)
    if (p.reverse) flow.reverse()
    for (const n of flow) {
      const fill = n[dim[m].mode] === 'fill'
      const basis = fill
        ? clamp(n, m, n.basis ?? n[dim[m].lo] ?? bases.get(n)[m])
        : n[m]
      if (!line || (p.wrap && line.main + gap + basis > room + 1e-6)) {
        line = { items: [], main: 0, cross: 0, base: 0, descent: 0 }
        tracks.push(line)
      }
      if (line.items.length) line.main += gap
      line.items.push(n)
      line.main += basis
      const align =
        n.alignSelf && n.alignSelf !== 'auto' ? n.alignSelf : p.alignItems
      if (row && align === 'baseline') {
        const base = n.type === 'text' ? (n.size || 16) * 0.88 : n.h
        line.base = Math.max(line.base, base)
        line.descent = Math.max(line.descent, n.h - base)
      }
      line.cross = Math.max(line.cross, n[c], line.base + line.descent)
    }
    const naturalMain = tracks.reduce((v, t) => Math.max(v, t.main), 0)
    const naturalCross = tracks.reduce(
      (v, t, i) => v + t.cross + (i ? lineGap : 0),
      0,
    )
    if (hug(m)) p[m] = clamp(p, m, naturalMain + mainPad)
    if (hug(c)) p[c] = clamp(p, c, naturalCross + crossPad)
    const available = p[m] - mainPad,
      across = p[c] - crossPad
    const extra = across - naturalCross
    const [offset, spacing] = distribute(
      extra,
      p.alignContent,
      tracks.length || 1,
      lineGap,
    )
    let y = crossStart + (p.wrap ? offset : 0)
    for (const t of tracks) {
      if (!p.wrap) t.cross = across
      else if (p.alignContent === 'stretch' && extra > 0)
        t.cross += extra / tracks.length
      const flexible = t.items.filter((n) => n[dim[m].mode] === 'fill')
      const fixed = t.items.reduce(
        (total, n) => total + (n[dim[m].mode] === 'fill' ? 0 : n[m]),
        gap * (t.items.length - 1),
      )
      if (flexible.length) share(flexible, m, available - fixed)
      const remaining =
        available - fixed - flexible.reduce((sum, n) => sum + n[m], 0)
      const [start, step] = distribute(
        remaining,
        p.justify,
        t.items.length,
        gap,
      )
      let x = mainStart + start
      for (const n of t.items) {
        const align =
          n.alignSelf && n.alignSelf !== 'auto' ? n.alignSelf : p.alignItems
        if (
          n[dim[c].mode] === 'fill' ||
          (!n[dim[c].mode] && (align === 'stretch' || n.stretch))
        )
          n[c] = clamp(n, c, t.cross)
        n[mainPos] = x
        n[crossPos] =
          y +
          (align === 'center'
            ? (t.cross - n[c]) / 2
            : align === 'end'
              ? t.cross - n[c]
              : row && align === 'baseline'
                ? t.base - (n.type === 'text' ? (n.size || 16) * 0.88 : n.h)
                : 0)
        x += n[m] + step
      }
      y += t.cross + spacing
    }
  }
  function resolve(d, map, children, options, lines, width, textStep) {
    const bases = new Map(),
      groups = [],
      nodes = [],
      warnings = []
    const screen = options?.frame
    function collect(n, viewport) {
      if (!n) return
      const root = n.id === screen
      if (root) viewport = options.width ?? n.w
      for (const rule of n.breakpoints || []) {
        if (
          viewport >= (rule.minWidth ?? 0) &&
          viewport <= (rule.maxWidth ?? Infinity)
        )
          Object.assign(n, rule.set)
      }
      if (root && n.hidden) n.hidden = false
      if (n.hidden) return
      const original = options.base?.get(n.id)
      const b = { x: n.x, y: n.y, w: original?.w ?? n.w, h: original?.h ?? n.h }
      bases.set(n, b)
      const explicitW = root && options.width != null
      const explicitH = root && options.height != null && n.heightMode !== 'hug'
      if (explicitW) n.w = options.width
      if (explicitH) n.h = options.height
      n.w = clamp(n, 'w', n.w)
      n.h = clamp(n, 'h', n.h)
      nodes.push(n)
      const kids = children(d, n.id)
      if (kids.length || ['row', 'column', 'grid'].includes(n.layout)) {
        const group = {
          n,
          b,

          kids: [],
          stack: ['row', 'column', 'grid'].includes(n.layout),
          hug: (k) =>
            k === 'w'
              ? n.widthMode === 'hug' && !explicitW
              : n.heightMode === 'hug' && !explicitH,
        }
        groups.push(group)
        for (const child of kids) {
          collect(child, viewport)
          if (!child.hidden) group.kids.push(child)
        }
      }
    }
    for (const p of d.nodes)
      if (p.type === 'page') for (const n of children(d, p.id)) collect(n, n.w)
    function arrange({ n, b, kids, stack: flow, hug }) {
      if (flow) stack(n, kids, hug, bases)
      else
        for (const k of ['w', 'h'])
          if (hug(k)) {
            const pos = dim[k].pos
            n[k] = clamp(
              n,
              k,
              kids.reduce(
                (a, item) =>
                  item.absolute ? a : Math.max(a, item[pos] + item[k]),
                0,
              ),
            )
          }
      for (const child of kids)
        if ((child.absolute || !flow) && child.id !== screen) {
          const base = bases.get(child)
          if (child.constraintX || child.widthMode === 'fill')
            anchor(child, base, 'w', b.w, n.w)
          if (child.constraintY || child.heightMode === 'fill')
            anchor(child, base, 'h', b.h, n.h)
        }
    }
    // Measure intrinsic children from the leaves, then distribute parent space.
    // Width-dependent line breaks may feed back into a hugging ancestor.
    let changed = false
    const prev = new Float64Array(nodes.length * 2)
    for (let pass = 0; pass < 16; pass++) {
      for (const n of nodes)
        if (n.type === 'text') {
          if (n.widthMode === 'hug') {
            const measured = String(n.text ?? '')
              .split('\n')
              .reduce((s, v) => Math.max(s, Math.ceil(width(v, n))), 1)
            n.w = clamp(n, 'w', measured)
          }
          if (n.heightMode === 'hug')
            n.h = clamp(n, 'h', Math.ceil(lines(n).length * textStep(n)))
        }
      for (let i = groups.length - 1; i >= 0; i--) arrange(groups[i])
      for (const group of groups) arrange(group)
      changed = false
      let i = 0
      for (const n of nodes) {
        if (
          Math.abs(prev[i] - n.w) > 0.0001 ||
          Math.abs(prev[i + 1] - n.h) > 0.0001
        )
          changed = true
        prev[i++] = n.w
        prev[i++] = n.h
      }
      if (!changed) break
    }
    if (changed)
      warnings.push(
        'Layout did not settle. Check nested hug and fill dependencies.',
      )
    for (const n of nodes) {
      const parent = map.get(n.parent)
      n.ax = (parent?.ax || 0) + n.x
      n.ay = (parent?.ay || 0) + n.y
    }
    return warnings
  }
  // Pin free and absolute children when committing a canvas resize.
  function rebase(d, parent, change, children) {
    const seen = new Set()
    function visit(p, sizes) {
      if (seen.has(p.id)) return
      seen.add(p.id)
      for (const n of children(d, p.id)) {
        if (!n.absolute && ['row', 'column', 'grid'].includes(p.layout))
          continue
        const next = { ...n }
        for (const k of ['w', 'h'])
          if (
            sizes[k] != null &&
            sizes[k] !== p[k] &&
            (n[dim[k].pin] || n[dim[k].mode] === 'fill')
          )
            anchor(next, n, k, p[k], sizes[k])
        if (n.w !== next.w || n.h !== next.h) visit(n, next)
        Object.assign(n, next)
      }
    }
    visit(parent, change)
  }
  const api = { keys, validate, resolve, anchor, rebase }
  if (typeof module !== 'undefined') module.exports = api
  else root.FormaLayout = api
})(globalThis)
