// Board-private implementation records. Derive review status from the
// design, including local component, token and asset dependencies.
const E = require('./engine')
const { createHash } = require('node:crypto')
const str = { type: 'string' },
  int = { type: 'integer' }
const tool = [
  'Inspect a layer at a width for layout, CSS, code mappings, tokens and interactions. Compare spacing with another layer, compare a saved version by ID, list status or mark ready, done, draft or annotate with note and code fields. For a summary, use inspect and report findings in chat. Change shared status only when explicitly requested. Writes require revision.',
  {
    action: {
      ...str,
      enum: [
        'list',
        'inspect',
        'ready',
        'done',
        'draft',
        'annotate',
        'compare',
      ],
    },
    id: str,
    width: int,
    height: int,
    compareTo: str,
    version: str,
    revision: int,
    note: str,
    component: str,
    source: str,
    snippet: str,
  },
  ['action'],
]
const hash = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
const px = (n) => Math.round(n * 100) / 100 + 'px'

function css(doc, n, parent) {
  const paint = (v) => E.color(doc, v)
  const size = (k) => {
    const axis = k === 'w' ? 'width' : 'height',
      mode = n[axis + 'Mode']
    if (mode === 'hug') return 'fit-content'
    if (
      mode === 'fill' &&
      parent?.layout === (k === 'w' ? 'row' : 'column') &&
      !n.absolute
    )
      return 'auto'
    return mode === 'fill' ? '100%' : px(n[k])
  }
  const rules = {
    width: size('w'),
    height: size('h'),
    'box-sizing': 'border-box',
  }
  const color = paint(n.fill)
  if (n.type === 'text') {
    rules['font-family'] =
      n.fontFamily ||
      (n.font === 'serif' ? 'Georgia, serif' : 'Inter, sans-serif')
    rules['font-size'] = px(n.size || 16)
    rules['font-weight'] = n.weight || 400
    rules['line-height'] = px(E.textStep(n))
    if (n.letterSpacing) rules['letter-spacing'] = px(n.letterSpacing)
    if (n.align) rules['text-align'] = n.align
  }
  if (color !== 'none')
    rules[n.type === 'text' ? 'color' : 'background-color'] = color
  if (n.gradient)
    rules.background =
      (n.gradient.type === 'radial'
        ? 'radial-gradient('
        : 'linear-gradient(' + (n.gradient.angle ?? 180) + 'deg, ') +
      n.gradient.stops
        .map((s) => paint(s.color) + ' ' + s.offset * 100 + '%')
        .join(', ') +
      ')'
  if (paint(n.stroke) !== 'none')
    rules.border = px(n.strokeWidth ?? 1) + ' solid ' + paint(n.stroke)
  if (n.radius || n.type === 'ellipse')
    rules['border-radius'] = n.type === 'ellipse' ? '50%' : px(n.radius)
  if (n.corners) rules['border-radius'] = n.corners.map(px).join(' ')
  if (n.fills?.length)
    rules.background = [
      ...[...n.fills]
        .reverse()
        .map((c) => 'linear-gradient(' + paint(c) + ', ' + paint(c) + ')'),
      rules.background || color,
    ].join(', ')
  if (n.shadow)
    rules['box-shadow'] = [
      px(n.shadow.x),
      px(n.shadow.y),
      px(n.shadow.blur),
      n.shadow.color,
    ].join(' ')
  if (n.blur) rules.filter = 'blur(' + px(n.blur) + ')'
  if (n.backdropBlur)
    rules['backdrop-filter'] = 'blur(' + px(n.backdropBlur) + ')'
  if (n.opacity != null) rules.opacity = n.opacity
  if (n.rotation) rules.transform = 'rotate(' + n.rotation + 'deg)'
  if (n.blendMode) rules['mix-blend-mode'] = n.blendMode
  if (n.clip) rules.overflow = 'hidden'
  if (n.scroll)
    rules.overflow =
      n.scroll === 'vertical'
        ? 'hidden auto'
        : n.scroll === 'horizontal'
          ? 'auto hidden'
          : 'auto'
  for (const [k, key] of Object.entries({
    minW: 'min-width',
    minH: 'min-height',
    maxW: 'max-width',
    maxH: 'max-height',
  }))
    if (n[k] != null) rules[key] = px(n[k])
  if (
    n.absolute ||
    (parent &&
      parent.type !== 'page' &&
      (!parent.layout || parent.layout === 'free'))
  ) {
    rules.position = 'absolute'
    rules.left = px(n.x)
    rules.top = px(n.y)
  } else if (
    parent &&
    ['row', 'column'].includes(parent.layout) &&
    n[parent.layout === 'row' ? 'widthMode' : 'heightMode'] === 'fill'
  )
    rules.flex = (n.grow || 1) + ' 1 ' + px(n.basis || 0)
  if (['column', 'row', 'grid'].includes(n.layout)) {
    rules.display = n.layout === 'grid' ? 'grid' : 'flex'
    if (n.layout === 'grid')
      rules['grid-template-columns'] = n.columns
        ? 'repeat(' + n.columns + ', minmax(0, 1fr))'
        : 'repeat(auto-fit, minmax(' + px(n.minColumnWidth || 160) + ', 1fr))'
    else rules['flex-direction'] = n.layout + (n.reverse ? '-reverse' : '')
    if (n.wrap) rules['flex-wrap'] = 'wrap'
    rules.gap = px(n.rowGap ?? n.gap ?? 0) + ' ' + px(n.columnGap ?? n.gap ?? 0)
    rules.padding = ['Top', 'Right', 'Bottom', 'Left']
      .map((s) => px(n['pad' + s] ?? n.pad ?? 0))
      .join(' ')
    rules['align-items'] = n.alignItems || 'start'
    rules['justify-content'] = n.justify || 'start'
  }
  if (n.columnSpan) rules['grid-column'] = 'span ' + n.columnSpan
  if (n.rowSpan) rules['grid-row'] = 'span ' + n.rowSpan
  return Object.entries(rules)
    .map(([k, v]) => k + ': ' + v + ';')
    .join('\n')
}
function fingerprint(prepared, id) {
  const { map, d } = prepared,
    result = {}
  function visit(key) {
    if (Object.hasOwn(result, key)) return
    const node = map.get(key)
    if (!node) return
    const kids = E.children(d, key).map((n) => n.id)
    const { ax, ay, ...properties } = node
    result[key] = hash([
      properties,
      kids,
      E.color(d, node.fill),
      E.color(d, node.stroke),
      node.fills?.map((c) => E.color(d, c)),
      node.gradient?.stops.map((s) => E.color(d, s.color)),
      node.asset && d.assets?.[node.asset],
      node.type === 'instance' && E.svg(d, key, {}, false, prepared),
    ])
    for (const k of kids) visit(k)
    for (const k of [
      node.ref,
      node.maskId,
      ...Object.values(node.variants || {}),
      ...Object.values(node.swaps || {}),
    ])
      if (k) visit(k)
  }
  visit(id)
  return result
}
function diff(before, after) {
  return {
    added: Object.keys(after).filter((k) => !Object.hasOwn(before, k)),
    removed: Object.keys(before).filter((k) => !Object.hasOwn(after, k)),
    modified: Object.keys(after).filter(
      (k) => Object.hasOwn(before, k) && before[k] !== after[k],
    ),
  }
}
const reads = ['list', 'inspect', 'compare']
function request(doc, a, actor, store) {
  const revision = doc.revision,
    records = doc.handoffs || {},
    prepared = E.layout(doc)
  function status(id) {
    const record = Object.hasOwn(records, id) ? records[id] : {}
    const { baseline, ...meta } = record
    const changes = baseline
      ? diff(baseline, fingerprint(prepared, id))
      : undefined
    return {
      ...meta,
      id,
      changes,
      status:
        changes && Object.values(changes).some((rows) => rows.length)
          ? 'changed'
          : record.status || 'draft',
    }
  }
  if (a.action === 'list')
    return {
      revision,
      items: doc.nodes
        .filter(
          (n) =>
            n.type === 'frame' ||
            n.type === 'component' ||
            Object.hasOwn(records, n.id),
        )
        .map((n) => ({ ...status(n.id), name: n.name, type: n.type })),
    }
  const { id } = a,
    node = prepared.map.get(id)
  if (!node || node.type === 'page') throw Error('Choose an existing layer.')
  const info = status(id)
  if (a.action === 'compare') {
    if (!a.version) throw Error('Choose a saved version ID.')
    const previous = E.validate(JSON.parse(store.recover(a.version)))
    return {
      revision,
      base: previous.revision,
      id,
      changes: diff(
        fingerprint(E.layout(previous), id),
        fingerprint(prepared, id),
      ),
    }
  }
  if (a.action === 'inspect') {
    let root = node
    while (prepared.map.get(root.parent)?.type !== 'page')
      root = prepared.map.get(root.parent)
    if (
      [a.width, a.height].some(
        (v) => v != null && (!Number.isInteger(v) || v < 1 || v > 16384),
      )
    )
      throw Error('Use viewport dimensions from 1 to 16384.')
    const { map, d } =
      a.width || a.height
        ? E.layout(doc, { frame: root.id, width: a.width, height: a.height })
        : prepared
    const n = map.get(id),
      parent = map.get(n.parent)
    const geometry = (v) =>
      v.ax == null
        ? null
        : { x: v.x, y: v.y, w: v.w, h: v.h, canvasX: v.ax, canvasY: v.ay }
    const target = map.get(a.compareTo)
    let distance
    if (a.compareTo) {
      if (!target || target.ax == null || n.ax == null)
        throw Error('Select two visible layers for measurement.')
      let p = target
      while (p.parent) p = map.get(p.parent)
      if (p.id !== root.parent) throw Error('Measure layers on one page.')
      distance = {
        x: Math.max(0, n.ax - target.ax - target.w, target.ax - n.ax - n.w),
        y: Math.max(0, n.ay - target.ay - target.h, target.ay - n.ay - n.h),
        dx: target.ax - n.ax,
        dy: target.ay - n.ay,
      }
    }
    const master = map.get(n.variants?.[n.variant] || n.ref)
    const read = (v) => ({
      id: v.id,
      name: v.name,
      type: v.type,
      geometry: geometry(v),
    })
    const pick = (keys) =>
      Object.fromEntries(keys.filter((k) => n[k] != null).map((k) => [k, n[k]]))
    return {
      revision,
      record: info,
      ...read(n),
      frame: root.id,
      hidden: n.ax == null || !!n.hidden,
      distance,
      css: css(d, n, parent),
      bindings: n.bindings || {},
      modes: Object.fromEntries(
        Object.entries(d.libraries || {}).map(([ns, v]) => [
          ns,
          n.effectiveModes?.[ns] || v.theme,
        ]),
      ),
      content: n.type === 'text' && !n.inputType ? n.text : undefined,
      constraints: pick([
        'widthMode',
        'heightMode',
        'constraintX',
        'constraintY',
        'breakpoints',
        'absolute',
        'layout',
        'grow',
        'wrap',
      ]),
      interactions: pick([
        'link',
        'playAction',
        'setKey',
        'branch',
        'afterLink',
        'afterMs',
        'interactions',
        'playTemplate',
        'initialValues',
        'stateKey',
        'inputType',
        'required',
        'transition',
        'motionKey',
      ]),
      master: master
        ? { ...read(master), record: status(master.id) }
        : undefined,
      children: E.children(d, id).map(read),
    }
  }
  if (
    !['annotate', 'ready', 'draft', 'done'].includes(a.action) ||
    revision !== a.revision
  )
    throw Error('Use a valid handoff action and current revision.')
  if (a.action === 'done' && info.status !== 'ready')
    throw Error(
      'Review the current design and mark ready before completing handoff.',
    )
  const entry = {
    ...(Object.hasOwn(records, id) ? records[id] : {}),
    by: actor,
    revision: revision + 1,
  }
  for (const k of ['note', 'component', 'source', 'snippet'])
    if (a[k] != null) {
      if (typeof a[k] !== 'string' || a[k].length > 8000)
        throw Error('Use text up to 8000 characters for ' + k)
      entry[k] = a[k]
    }
  if (a.action !== 'annotate') {
    entry.status = a.action
    if (a.action === 'draft') delete entry.baseline
    else entry.baseline = fingerprint(prepared, id)
  }
  return {
    revision: revision + 1,
    id,
    next: { ...doc, handoffs: { ...records, [id]: entry } },
  }
}
module.exports = { tool, request, reads }
