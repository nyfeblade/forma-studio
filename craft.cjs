// Evidence for a second look, never a prediction of human taste.
// Work in resolved frame coordinates, including responsive overrides.
const E = require('./engine')
const review = require('./comparison-review.js')
const midX = (b) => b.x + b.w / 2
const midY = (b) => b.y + b.h / 2
function rgb(paint) {
  return /^#[a-f0-9]{6}$/i.test(paint)
    ? paint
        .slice(1)
        .match(/../g)
        .map((s) => parseInt(s, 16))
    : null
}
function clipped(node) {
  // Evaluate Bézier extrema, not the bounding box of their control points.
  if (!node.path || node.path.length > 100000) return
  const [x, y, w, h] = (node.viewBox || '0 0 24 24')
    .trim()
    .split(/[ ,]+/)
    .map(Number)
  const scope = new (require('paper').PaperScope)()
  try {
    scope.setup([1, 1])
    scope.settings.insertItems = false
    const b = new scope.CompoundPath(node.path).bounds
    const sides = [
      (x - b.left) / w,
      (y - b.top) / h,
      (b.right - x - w) / w,
      (b.bottom - y - h) / h,
    ]
    return ['left', 'top', 'right', 'bottom'].filter((_, i) => sides[i] > 0.01)
  } catch {
    return
  } finally {
    scope.remove()
  }
}
function analyze(p, frame, { paths = true } = {}) {
  const resolved = new WeakMap()
  const measurement = E.measure(p, frame, (b, n) => resolved.set(b, n))
  const findings = inspect(p, frame, measurement.bounds, resolved, paths)
  const layers = review.layers(E, p, frame, measurement, resolved)
  for (const item of review.hierarchy(layers))
    findings.push({
      ...item,
      advisory: true,
      layers: [
        item.instance ? { id: item.id, instance: item.instance } : item.id,
      ],
    })
  return { measurement, findings, layers }
}
function inspect(p, frame, bounds, resolved, paths) {
  const { w, h } = p.map.get(frame)
  const layers = [],
    findings = []
  const add = (code, targets, evidence, repair) =>
    findings.push({
      code,
      layers: targets.map((t) =>
        t.instance ? { instance: t.instance, id: t.id } : t.id,
      ),
      evidence,
      repair,
    })
  for (const b of bounds) {
    if (
      b.id === frame ||
      b.x >= w ||
      b.y >= h ||
      b.x + b.w <= 0 ||
      b.y + b.h <= 0
    )
      continue
    const n = resolved.get(b)
    if (!n || n.hidden || n.opacity === 0 || n.visibleWhen) continue
    layers.push({
      ...b,
      n,
      ink: rgb(E.color(p.d, n.fill)),
      label: n.type === 'text' ? n.text?.trim() : null,
    })
  }
  const text = layers.filter((b) => b.label)
  const interactive = layers.filter((b) => E.isControl(b.n))
  const wide = w >= 960
  const task = interactive.length && text.length >= 4
  if (task) {
    // Look for competing, visually identical actions on the same row.
    // Ignore tabs and repeated lists in separate containers.
    const buttons = interactive.filter(
      (b) =>
        b.w >= 112 &&
        b.h >= 40 &&
        b.h <= 80 &&
        b.ink &&
        b.n.type !== 'text' &&
        !b.n.inputType &&
        b.n.fill !== p.map.get(frame).fill,
    )
    if (buttons.length === 2) {
      const [a, b] = buttons
      if (
        a.instance === b.instance &&
        a.n.parent === b.n.parent &&
        a.ink.join() === b.ink.join() &&
        Math.abs(midY(a) - midY(b)) < 5 &&
        Math.abs(a.w - b.w) < 30 &&
        Math.abs(midX(a) - midX(b)) >= Math.min(a.w, b.w)
      ) {
        add(
          'action-priority',
          [a, b],
          'Two adjacent actions have matching fill, size and placement.',
          'If one is primary, reduce the emphasis of the alternative without shrinking its target. Keep genuine peer choices equal.',
        )
      }
    }
    const siblings = (a, b) =>
      a.instance === b.instance && a.n.parent === b.n.parent
    const plus = text.find((b) => b.label === '+')
    const minus =
      plus &&
      text.find(
        (b) =>
          siblings(plus, b) &&
          /^[–−-]$/.test(b.label) &&
          Math.abs(midY(plus) - midY(b)) < 10 &&
          Math.abs(midX(plus) - midX(b)) < 220,
      )
    if (minus) {
      const [first, last] = [minus, plus].sort((a, b) => a.x - b.x)
      const surfaces = new Set()
      const weighted = [first, last].map((b) =>
        layers.some((bg) => {
          if (
            !siblings(b, bg) ||
            !['ellipse', 'rect'].includes(bg.n.type) ||
            !bg.ink ||
            Math.min(bg.w, bg.h) < 43 ||
            Math.max(bg.w, bg.h) > 76 ||
            Math.abs(midX(bg) - midX(b)) > 4 ||
            Math.abs(midY(bg) - midY(b)) > 4
          )
            return false
          surfaces.add(b)
          // A dark glyph on a light outlined surface has high text
          // contrast but does not carry the weight of a filled button.
          let parent = p.map.get(bg.n.parent)
          while (parent && (!parent.fill || parent.fill === 'none'))
            parent = p.map.get(parent.parent)
          const surface = rgb(E.color(p.d, parent?.fill))
          if (
            surface &&
            surface.every((value, i) => Math.abs(value - bg.ink[i]) <= 16)
          )
            return false
          return (
            b.ink &&
            Math.abs(bg.ink.reduce((a, v, i) => a + v - b.ink[i], 0)) > 380
          )
        }),
      )
      const heavy = surfaces.size === 2 && weighted.some(Boolean)
      const side = text
        .filter(
          (b) =>
            siblings(first, b) &&
            b.x + b.w <= first.x &&
            Math.abs(midY(b) - midY(first)) < 13,
        )
        .sort((a, b) => b.x + b.w - a.x - a.w)[0]
      const gap = side ? Math.round(first.x - side.x - side.w) : 0
      if (heavy || gap > 160)
        add(
          'control-group',
          side ? [side, first, last] : [first, last],
          [
            heavy ? 'A filled step control carries primary-action weight.' : '',
            gap > 160
              ? 'The nearest inline label box ends ' + gap + ' px away.'
              : '',
          ]
            .filter(Boolean)
            .join(' '),
          'Bring label, value and controls together. Try a light shared enclosure or smaller glyphs while retaining large hit areas and focus states.',
        )
    }
    // Index control rows to bound cost on large pages.
    const controlRows = new Set(
      interactive.map((b) => Math.floor(midY(b) / 100)),
    )
    const helper = text.find(
      (b) =>
        b.ink &&
        b.ink[0] > 135 &&
        b.ink[0] > 1.65 * Math.max(b.ink[1], b.ink[2]) &&
        /\b(limit of|maximum of|up to|at least|minimum of|between \d+|must contain|no more than)\b/i.test(
          b.label,
        ) &&
        !/\b(error|reached|invalid|exceeded|failed)\b/i.test(b.label) &&
        [-1, 0, 1].some((offset) =>
          controlRows.has(Math.floor(midY(b) / 100) + offset),
        ),
    )
    if (helper)
      add(
        'status-cue',
        [helper],
        'A standing constraint appears in red beside a control on first render.',
        'Use a quieter readable hint. Reserve an alert treatment for an actual boundary or error and verify both states in Play.',
      )
    const display = text.reduce((a, b) => (a.n.size > b.n.size ? a : b))
    const normalize = (s) => s.toLowerCase().replace(/\s+/g, ' ')
    const duplicate = text.find(
      (b) =>
        b !== display &&
        display.label.length >= 5 &&
        normalize(b.label) === normalize(display.label) &&
        display.n.size >= 2.5 * b.n.size,
    )
    if (duplicate)
      add(
        'repeated-focus',
        [display, duplicate],
        'The largest message repeats verbatim at ' +
          display.n.size +
          ' and ' +
          duplicate.n.size +
          ' px.',
        'Check which instance identifies the subject. Integrate the identity with the task and use the other space for useful hierarchy. Keep necessary confirmation details.',
      )
    if (wide) {
      const content = layers.filter(
        (b) =>
          b.label ||
          E.isControl(b.n) ||
          (['image', 'instance', 'path'].includes(b.n.type) &&
            b.w * b.h < w * h * 0.8),
      )
      const end = content.reduce((a, b) => (a.y + a.h > b.y + b.h ? a : b))
      const start = content.reduce((a, b) => (a.y < b.y ? a : b))
      const gap = h - end.y - end.h
      if (gap > 0.3 * h && gap > 3 * (start.y + 1))
        add(
          'vertical-balance',
          [start, end],
          'Content starts at ' +
            Math.round(start.y) +
            ' px and leaves ' +
            Math.round(gap) +
            ' px below on a ' +
            w +
            ' × ' +
            h +
            ' screen.',
          'Check the optical center of the main group below the header. Rebalance scale or placement on desktop. Keep intentional breathing room, avoid filler.',
        )
    }
    if (paths) {
      const candidates = layers.filter(
        (b) =>
          b.n.type === 'path' &&
          b.w > 150 &&
          b.h > 50 &&
          b.n.stroke &&
          b.n.stroke !== 'none' &&
          b.n.fill === 'none' &&
          b.w < w * 0.95,
      )
      for (const b of candidates.slice(0, 8)) {
        const edges = clipped(b.n)
        if (!edges?.length) continue
        add(
          'vector-crop',
          [b],
          'The stroke extends beyond its own viewBox at the ' +
            edges.join(' and ') +
            '.',
          'Inspect the actual cut. Preserve deliberate bleed. For accidental flat spots, fit the curve extrema plus stroke in the viewBox.',
        )
        break
      }
    }
  }
  if (text.length >= 5 && new Set(text.map((t) => t.n.size || 16)).size >= 8)
    add(
      'type-rhythm',
      text.slice(0, 4),
      'Eight or more type sizes share one viewport.',
      'Merge near-duplicate text roles. Separate identity, task, value and utility with space and weight.',
    )
  return findings
}
function needsRevision(findings) {
  // A single design choice (including generous whitespace) is never a veto.
  const codes = new Set(findings.filter((f) => !f.advisory).map((f) => f.code))
  return (
    (codes.has('control-group') && codes.has('status-cue')) ||
    (codes.size >= 3 &&
      ['control-group', 'status-cue', 'repeated-focus', 'action-priority'].some(
        (c) => codes.has(c),
      ))
  )
}
function changes(before, after) {
  return [
    ...after,
    ...before
      .filter((v) => !after.some((n) => n.width === v.width))
      .map((v) => ({ width: v.width, blockers: [] })),
  ].map((v) => {
    const previous = before.find((a) => a.width === v.width)
    const keys = (view) => (view?.findings || []).map((f) => f.code)
    const a = keys(previous),
      b = keys(v)
    return {
      width: v.width,
      blockersBefore: previous?.blockers?.length || 0,
      blockersAfter: v.blockers?.length || 0,
      cleared: a.filter((c) => !b.includes(c)),
      remaining: b.filter((c) => a.includes(c)),
      introduced: b.filter((c) => !a.includes(c)),
    }
  })
}
// Compare the lead and the action on content-rich screens. Ignore IDs, copy,
// palette, and tiny nudges. Small fixtures still use the pixel/geometry test.
function composition(p, frame, bounds) {
  const { w, h } = p.map.get(frame)
  const shown = bounds.filter(
    (b) =>
      !b.instance &&
      b.id !== frame &&
      b.x < w &&
      b.y < h &&
      b.x + b.w > 0 &&
      b.y + b.h > 0,
  )
  const layer = (b) => p.map.get(b.id)
  const words = shown.filter(
    (b) => layer(b).type === 'text' && layer(b).text?.trim(),
  )
  const controls = shown.filter((b) => E.isControl(layer(b)))
  if (words.length < 5 || !controls.length) return null
  const lead = words.reduce((a, b) =>
    (layer(a).size || 16) >= (layer(b).size || 16) ? a : b,
  )
  const action = controls.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b))
  const art = shown.some(
    (b) =>
      ['image', 'path'].includes(layer(b).type) && b.w * b.h > 0.024 * w * h,
  )
  return {
    art,
    size: layer(lead).size || 16,
    x: (midX(lead) - midX(action)) / w,
    y: (midY(lead) - midY(action)) / h,
    width: action.w / w,
  }
}
function distinct(a, b) {
  const pairs = a.map((v, i) => [v, b[i]]).filter(([x, y]) => x && y)
  return (
    !pairs.length ||
    pairs.some(
      ([x, y]) =>
        x.art !== y.art ||
        Math.abs(x.x - y.x) >= 0.12 ||
        Math.abs(x.y - y.y) >= 0.1 ||
        Math.abs(x.width - y.width) >= 0.18 ||
        Math.max(x.size, y.size) >= 1.25 * Math.min(x.size, y.size),
    )
  )
}
module.exports = { analyze, needsRevision, changes, composition, distinct }
