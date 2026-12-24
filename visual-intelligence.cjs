// Evidence first. Style preferences are not a score. Never infer a product
// decision, supply new content, or write to the board from this module.
const E = require('./engine')
const attention = require('./visual-attention.js')
const { geometry } = require('./ux-review.cjs')
const round = Math.round
const key = (b) =>
  typeof b === 'string' ? b : (b.instance ? b.instance + '/' : '') + b.id
const target = (b) => (b.instance ? { instance: b.instance, id: b.id } : b.id)
const identity = (f) => f.code + '@' + f.layers.map(key).join(',')
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const directions = {
  'flat-type':
    'With no clear entry point, labels can feel as important as the decision.',
  'weak-subject':
    'Utility text competes with the subject before the user can orient.',
  'competing-leads': 'Two messages compete for the first read.',
  'action-priority':
    'Equal emphasis can make a secondary path look like the next step.',
  'near-alignment':
    'A small break in the shared edge can read as an unintended indent.',
  'baseline-rhythm':
    'Unequal intervals can imply a grouping the content does not have.',
  'repeated-panels':
    'Identical surfaces can make unrelated tasks seem interchangeable.',
  'vertical-balance':
    'The composition may feel stranded at one edge of a large viewport.',
  'repeated-focus':
    'A repeated headline can displace useful decision information.',
  'control-group':
    'Editing a value can look more important than completing the task.',
  'status-cue':
    'Neutral guidance can look like a failure before the user acts.',
  'vector-crop': 'An accidental flat edge can interrupt the silhouette.',
  'type-rhythm':
    'Small differences between many text roles make the hierarchy harder to learn.',
  'split-group':
    'A supporting line may look more closely tied to the following section than to its heading.',
  'action-contrast':
    'The primary control may blend into its surrounding surface.',
}
function brightness(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return
  return color
    .slice(1)
    .match(/../g)
    .reduce((a, v, i) => {
      const x = parseInt(v, 16) / 255
      return (
        a +
        [0.2126, 0.7152, 0.0722][i] *
          (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      )
    }, 0)
}
function contrast(a, b) {
  const x = brightness(a),
    y = brightness(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
function rhythm(text, findings, p) {
  // Estimate one-line baselines using the same offsets as the native renderer.
  const rows = new Map()
  for (const t of text) {
    if (t.h > t.lineHeight * 1.8 || t.w < 40 || t.instance) continue
    const id = [
      p.map.get(t.id)?.parent,
      round(t.x),
      t.size,
      t.lineHeight,
      t.weight,
    ].join('/')
    if (!rows.has(id)) rows.set(id, [])
    rows.get(id).push(t)
  }
  for (const list of rows.values()) {
    if (list.length < 5) continue
    list.sort((a, b) => a.y - b.y)
    const gaps = list.slice(1).map((b, i) => round(b.y - list[i].y))
    const beat = median(gaps)
    if (beat < list[0].lineHeight || beat > 130) continue
    for (let i = 1; i < list.length - 1; i++) {
      const drift = gaps[i - 1] - beat
      if (
        Math.abs(drift) < 3 ||
        Math.abs(drift) > Math.min(14, 0.28 * beat) ||
        Math.abs(gaps[i] - beat + drift) > 1
      )
        continue
      if (gaps.filter((g) => Math.abs(g - beat) <= 1).length < gaps.length - 2)
        continue
      findings.push({
        code: 'baseline-rhythm',
        layers: [list[i].id],
        adjustY: -drift,
        evidence:
          list[i].id +
          ' has adjacent baseline intervals of ' +
          gaps[i - 1] +
          ' and ' +
          gaps[i] +
          ' px. Peers repeat at ' +
          beat +
          ' px.',
        repair:
          'Test a ' +
          Math.abs(drift) +
          ' px move ' +
          (drift > 0 ? 'up' : 'down') +
          ' unless the row intentionally breaks the group.',
      })
      return
    }
  }
}
function analyze(p, frame, layers, findings, image, focus = {}, measurement) {
  const root = p.map.get(frame)
  const visible = layers.filter((b) => b.w > 0 && b.h > 0)
  for (const id of new Set(Object.values(focus))) {
    const layer = p.map.get(id)
    if (
      layer?.type !== 'instance' ||
      layer.opacity === 0 ||
      visible.some((b) => b.id === id)
    )
      continue
    const b = (measurement || E.measure(p, frame)).bounds.find(
      (b) => b.id === id && !b.instance,
    )
    if (b && b.x < root.w && b.y < root.h && b.x + b.w > 0 && b.y + b.h > 0)
      visible.push({ ...b, type: 'instance' })
  }
  const text = visible.filter(
    (b) =>
      b.type === 'text' &&
      b.size &&
      (b.instance || p.map.get(b.id)?.text?.trim()),
  )
  const actions = visible.filter(
    (b) => b.type === 'control' && b.w >= 96 && b.h >= 32 && b.h <= 96,
  )
  const single = (id, list) => {
    const v = list.filter((b) => b.id === id)
    if (v.length === 1) return v[0]
  }
  const leads = text.filter(
    (b) =>
      !b.instance &&
      /(^|[-_ ])(heading|headline|title|hero|subject|display)([-_ ]|$)/i.test(
        b.id,
      ),
  )
  const subject = focus.subject
    ? single(focus.subject, visible)
    : leads.length === 1
      ? leads[0]
      : text[0]?.size > text[1]?.size * 1.2
        ? text[0]
        : undefined
  const action = focus.action
    ? single(focus.action, visible)
    : actions.length === 1
      ? actions[0]
      : undefined
  const read = image
    ? attention.sample(
        image.data,
        image.width,
        { x: 0, y: 0, w: image.width, h: image.height },
        visible,
      )
    : null
  const seq = read?.sequence || []
  const observations = [],
    ambiguity = []
  if (focus.subject && !subject)
    ambiguity.push(
      'Subject ' +
        focus.subject +
        ' is missing, hidden, repeated or outside the analyzed viewport.',
    )
  if (focus.action && !action)
    ambiguity.push(
      'Action ' +
        focus.action +
        ' is missing, hidden, repeated or outside the analyzed viewport.',
    )
  if (
    focus.action &&
    action &&
    !action.instance &&
    !E.isControl(p.map.get(action.id))
  )
    ambiguity.push(
      'Action ' +
        focus.action +
        ' has no interaction. Check the hit target in Play.',
    )
  const main = text.filter((t) => t !== subject)
  if (subject?.size && main.length >= 3) {
    const body = median(main.map((b) => b.size))
    const weight = median(main.map((b) => b.weight))
    const ratio = +(subject.size / body).toFixed(2)
    observations.push(
      key(subject) +
        ' uses ' +
        subject.size +
        ' px type against a ' +
        body +
        ' px supporting median (' +
        ratio +
        '×).',
    )
    if (
      ratio < 1.24 &&
      subject.weight < weight + 140 &&
      !findings.some((f) => f.code === 'flat-type')
    ) {
      findings.push({
        code: 'weak-subject',
        layers: [target(subject)],
        evidence: observations.at(-1),
        repair:
          'Test one stronger lead within the available measure. Leave supporting text readable.',
      })
    }
    const peer = main.find(
      (t) =>
        t.size >= subject.size * 0.92 &&
        t.size >= body * 1.45 &&
        t.weight >= subject.weight - 80 &&
        Math.abs(t.y - subject.y) > subject.h,
    )
    if (
      peer &&
      focus.subject &&
      seq.some((s) => key(s) === key(peer)) &&
      subject.size >= body * 1.45
    )
      findings.push({
        code: 'competing-leads',
        layers: [target(subject), target(peer)],
        evidence:
          key(peer) +
          ' and ' +
          key(subject) +
          ' both use display type (' +
          peer.size +
          ' and ' +
          subject.size +
          ' px). ' +
          key(peer) +
          ' is among the three strongest contrast regions.',
        repair:
          'Test a quieter secondary heading. Preserve equal prominence for a deliberate comparison.',
      })
    const column = main
      .filter((t) => {
        const n = p.map.get(t.id)
        return (
          !subject.instance &&
          !t.instance &&
          n.parent === p.map.get(subject.id)?.parent &&
          !E.isControl(n) &&
          n.text.trim().length > 2
        )
      })
      .filter(
        (t) =>
          Math.abs(t.x - subject.x) <= 3 && t.y >= subject.y + subject.h - 1,
      )
      .sort((a, b) => a.y - b.y)
    if (column.length >= 2 && subject.size > body * 1.3) {
      const [caption, next] = column
      const gap = round(caption.y - subject.y - subject.h)
      const following = round(next.y - caption.y - caption.h)
      if (
        gap >= 24 &&
        gap > following * 2.5 &&
        following >= 0 &&
        caption.size < subject.size &&
        next.size > caption.size * 1.22
      )
        findings.push({
          code: 'split-group',
          layers: [target(subject), target(caption), target(next)],
          evidence:
            'The gap after ' +
            key(subject) +
            ' is ' +
            gap +
            ' px. ' +
            key(caption) +
            ' sits just ' +
            following +
            ' px above ' +
            key(next) +
            '.',
          repair:
            'Check which heading owns this line. If it belongs above, move it closer and put the larger pause between groups.',
        })
    }
  }
  if (action) {
    const bg = E.color(p.d, root.fill)
    const ratio = contrast(action.fill, bg)
    const layer = p.map.get(action.id)
    if (
      focus.action &&
      !action.instance &&
      layer?.parent === frame &&
      action.type === 'control' &&
      ratio < 1.6 &&
      !layer.stroke &&
      !layer.gradient &&
      !root.gradient
    )
      findings.push({
        code: 'action-contrast',
        layers: [target(action)],
        evidence:
          key(action) +
          ' has a nominal fill contrast of ' +
          ratio.toFixed(2) +
          ' against the frame.',
        repair:
          'Inspect the actual background and label. Test a clearer edge or distinct fill if the action disappears.',
      })
    const idx = seq.findIndex((b) => key(b) === key(action))
    if (idx >= 0)
      observations.push(
        key(action) +
          ' ranks ' +
          (idx + 1) +
          ' among resolved contrast regions. Check that this supports the task.',
      )
  } else if (actions.length > 1)
    ambiguity.push(
      'Several possible actions. Specify focus.action to distinguish a primary choice from peers.',
    )
  if (!subject && text.length >= 4)
    ambiguity.push(
      'No unambiguous subject. Supply focus.subject or keep deliberate peer hierarchy.',
    )
  rhythm(text, findings, p)
  if (seq.length > 1) {
    const a = seq[0],
      b = seq[1]
    observations.push(
      b.relative >= 85
        ? key(a) +
            ' and ' +
            key(b) +
            ' have similar visual pull. Decide whether they belong at the same level.'
        : key(a) +
            ' separates from ' +
            key(b) +
            ' in contrast at thumbnail scale. Check whether it deserves the first read.',
    )
  }
  if (findings.some((f) => f.code === 'repeated-panels') && seq.length)
    observations.push(
      'Try removing one enclosing surface around ' +
        key(seq[0]) +
        ' and compare grouping through spacing alone. Preserve deliberate collections.',
    )
  const strengths = []
  if (
    subject?.size &&
    main.length >= 3 &&
    subject.size >= median(main.map((t) => t.size)) * 1.6 &&
    !findings.some((f) => f.code === 'competing-leads')
  )
    strengths.push({
      layers: [target(subject)],
      relationship:
        'A distinct type scale separates the subject from supporting information.',
      check:
        'Keep the size contrast if the heading still fits at the smallest width.',
    })
  if (
    action &&
    action.fill &&
    action.fill !== 'none' &&
    actions.length > 1 &&
    actions.every((b) => b === action || b.fill !== action.fill)
  )
    strengths.push({
      layers: [target(action)],
      relationship: 'Only this control uses its fill among the large actions.',
      check: 'Keep this distinction if it consistently signals the next step.',
    })
  if (
    subject &&
    action &&
    subject !== action &&
    Math.abs(subject.x - action.x) < 2 &&
    subject.y + subject.h <= action.y
  )
    strengths.push({
      layers: [target(subject), target(action)],
      relationship:
        'The subject and the action share a leading edge. The eye can scan down one column.',
      check: 'Protect that edge when the layout reflows.',
    })
  // Strong contrast is often intentional in an illustration. Ask for a
  // counterfactual comparison instead of treating decoration as a defect.
  const leading = seq[0]
  let challenge
  if (
    leading &&
    subject &&
    key(subject) !== key(leading) &&
    !seq.some((t) => key(t) === key(subject)) &&
    (!action || key(action) !== key(leading)) &&
    ['ellipse', 'path', 'rect', 'image', 'group'].includes(leading.type)
  ) {
    const targetName = [key(subject), ...(action ? [key(action)] : [])].join(
      ' and ',
    )
    challenge = {
      layers: [target(leading), target(subject)],
      evidence:
        key(leading) +
        ' carries the strongest resolved contrast. ' +
        key(subject) +
        ' is outside the first three regions.',
      hypothesis:
        'Does the dominant element explain the subject, or would this still look like the same template with a different brand?',
      experiment:
        'Keep the strongest identifying detail of ' +
        key(leading) +
        '. Test a second composition that brings it closer to ' +
        key(subject) +
        ' or reduces its visual weight. Compare how quickly you can identify ' +
        targetName +
        ' at thumbnail size.',
    }
  } else if (leading && action && subject) {
    challenge = {
      layers: [target(subject), target(action)],
      evidence: 'The strongest resolved region is ' + key(leading) + '.',
      hypothesis: 'Can someone explain the decision from the screen alone?',
      experiment:
        'Read the path from ' +
        key(subject) +
        ' to ' +
        key(action) +
        '. Temporarily cover the brand. Identify one product-specific relationship that still carries the design. If none remains, try a composition led by the real content.',
    }
  }
  return {
    strengths,
    challenge,
    explicit: Object.keys(focus),
    textCount: text.length,
    controls: visible.filter((b) => !b.instance && E.isControl(p.map.get(b.id)))
      .length,
    subject: subject && target(subject),
    action: action && target(action),
    emphasis: read,
    observations,
    ambiguity,
  }
}

// Scope intentional exceptions to a specific finding and its targets.
// Keep both the measurement and the reason visible on every affected view.
function qualify(findings, exceptions = []) {
  for (const f of findings) {
    const reason = exceptions.find((x) => x.id === identity(f))?.reason
    if (reason) f.exception = reason
  }
}
function active(v) {
  return (v.findings || []).filter((f) => !f.exception)
}
function diagnose(views) {
  const issues = new Map()
  for (const v of views)
    for (const f of active(v)) {
      const id = identity(f)
      if (!issues.has(id))
        issues.set(id, {
          id,
          code: f.code,
          layers: f.layers,
          widths: [],
          impact: directions[f.code] || 'Inspect the affected region.',
          evidence: f.evidence,
          experiment: f.repair,
        })
      issues.get(id).widths.push(v.width)
    }
  const list = [...issues.values()]
  const importance = (f) =>
    f.widths.length +
    ([
      'weak-subject',
      'flat-type',
      'action-contrast',
      'action-priority',
      'competing-leads',
      'control-group',
      'status-cue',
    ].includes(f.code)
      ? 3
      : 0)
  return list.sort((a, b) => importance(b) - importance(a))
}
function progression(before, after) {
  const records = (views) =>
    views.flatMap((v) => active(v).map((f) => v.width + ' / ' + identity(f)))
  const prior = new Set(records(before)),
    now = new Set(records(after))
  const cleared = [...prior].filter((f) => !now.has(f)),
    introduced = [...now].filter((f) => !prior.has(f))
  const remaining = [...prior].filter((f) => now.has(f))
  const count = (views) => views.reduce((sum, v) => sum + v.blockers.length, 0)
  const fewer = count(after) < count(before)
  const lost = []
  for (const v of after) {
    const old = before.find((o) => o.width === v.width)
    if (v.blockers.length > (old?.blockers.length || 0))
      lost.push(v.width + ' / additional blocker')
    if (!old?.read || !v.read) continue
    for (const role of ['subject', 'action']) {
      const was = old.read[role],
        now = v.read[role]
      if (
        old.read.explicit?.includes(role) &&
        was &&
        (!now || key(now) !== key(was))
      )
        lost.push(v.width + ' / lost ' + role + ' ' + key(was))
    }
    if (old.read.textCount >= 4 && v.read.textCount < old.read.textCount * 0.75)
      lost.push(v.width + ' / over a quarter of the text layers disappeared')
    if (old.read.controls > v.read.controls)
      lost.push(v.width + ' / fewer visible controls')
  }
  return {
    cleared,
    remaining,
    introduced,
    lost,
    blockerChange: count(after) - count(before),
    status:
      lost.length || introduced.length
        ? 'regression'
        : cleared.length || fewer
          ? 'measured-gain'
          : 'unproven',
  }
}

// Generate bounded alternatives in native properties. Never detach a token,
// change a string, alter behavior, adjust a master or rewrite a breakpoint.
function plans(doc, frame, item, focus = {}, preserve = []) {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n])),
    root = nodes.get(frame)
  const issues = diagnose(item.views)
  const blocked = new Set(preserve)
  const pins = E.preferencesFor(doc, frame)
  const sensitive = (re) =>
    pins.some((p) => re.test([p.aspect, p.feedback].join(' ')))
  const skip = [],
    suggestions = []
  const typeLocked = sensitive(
    /typography|font|type scale|weight|headline|type size|letter.?spacing/i,
  )
  const colorLocked = sensitive(/contrast|colou?r|palette|tone|paint|accent/i)
  const spacingLocked = sensitive(
    /spacing|rhythm|inset|grid|gutter|align|composition|arrangement|layout/i,
  )
  function eligible(n, props = {}) {
    if (
      !n ||
      n.runs?.length ||
      n.inputType ||
      n.stateKey ||
      n.rotation ||
      (n.bindings && Object.keys(n.bindings).length)
    )
      return false
    if (
      n.breakpoints?.some((b) =>
        Object.keys(props).some((k) => Object.hasOwn(b.set, k)),
      )
    )
      return false
    let current = n,
      found = false
    while (current) {
      if (
        blocked.has(current.id) ||
        current.locked ||
        current.hidden ||
        current.visibleWhen ||
        current.type === 'component' ||
        current.type === 'instance'
      )
        return false
      if (current.id === frame) found = true
      current = nodes.get(current.parent)
    }
    return found
  }
  const views = item.views.filter((v) => v.read)
  const lead = focus.subject || views[0]?.read.subject
  const add = (f, id, props, kind) => {
    const n = nodes.get(id)
    if (
      !eligible(n, props) ||
      suggestions.some((s) => s.op.id === id && s.kind === kind)
    )
      return
    suggestions.push({ issue: f.id, kind, op: { op: 'set', id, props } })
  }
  function background(n) {
    for (let b = nodes.get(n.parent); b; b = nodes.get(b.parent)) {
      if (b.gradient || b.opacity < 1) return
      if (b.fill && b.fill !== 'none') return E.color(doc, b.fill)
      if (b.id === frame) break
    }
  }
  const direct = doc.nodes.filter((n) => n.parent === frame && !n.hidden)
  const body = direct.filter(
    (n) => n.type === 'text' && n.text?.trim() && n.id !== lead && !n.inputType,
  )
  for (const f of issues) {
    const n = nodes.get(f.layers[0])
    const before = suggestions.length
    if (
      ['flat-type', 'weak-subject'].includes(f.code) &&
      !typeLocked &&
      !blocked.has(lead) &&
      typeof lead === 'string'
    ) {
      const t = nodes.get(lead)
      if (
        t?.type === 'text' &&
        t.parent === frame &&
        eligible(t) &&
        !E.isControl(t) &&
        body.length >= 3 &&
        views.every((v) => v.read.subject === lead) &&
        E.lines(t).length === 1
      ) {
        const base = median(body.map((b) => b.size || 16))
        const size = Math.max(
          t.size || 16,
          Math.min(round(base * 1.72), round((t.size || 16) * 1.85)),
        )
        const weight = Math.max(
          t.weight || 400,
          Math.min(740, median(body.map((b) => b.weight || 400)) + 220),
        )
        const lineHeight = Math.max(Math.ceil(size * 1.16), t.lineHeight || 0)
        const props = { size, weight, lineHeight }
        if (t.h < lineHeight) props.h = lineHeight
        if (!t.letterSpacing && !(t.fontFamily || t.font === 'serif'))
          props.letterSpacing = -round(size * 2.2) / 100
        add(f, lead, props, 'scale')
        add(f, lead, { weight }, 'weight')
      }
    }
    if (f.code === 'competing-leads' && !typeLocked && focus.subject) {
      const peer = nodes.get(f.layers[1])
      if (
        peer?.type === 'text' &&
        peer.parent === frame &&
        eligible(peer) &&
        !E.isControl(peer) &&
        E.lines(peer).length === 1
      ) {
        const size = Math.max(
          16,
          round((nodes.get(focus.subject)?.size || 16) * 0.75),
        )
        if (size < peer.size) add(f, peer.id, { size }, 'subordinate')
      }
    }
    if (
      ['near-alignment', 'baseline-rhythm'].includes(f.code) &&
      !spacingLocked &&
      n?.type === 'text' &&
      n.parent === frame &&
      (!root.layout || root.layout === 'free') &&
      !E.isControl(n) &&
      (!n.align || n.align === 'left') &&
      E.lines(n).length === 1
    ) {
      if (
        f.code === 'near-alignment' &&
        (!n.constraintX || n.constraintX === 'left')
      ) {
        const peers = direct.filter(
          (b) =>
            b !== n &&
            b.type === 'text' &&
            b.size === n.size &&
            b.weight === n.weight &&
            Math.abs(b.x - n.x) <= 7 &&
            b.align === n.align,
        )
        const x = median(peers.map((b) => b.x))
        if (peers.filter((b) => b.x === x).length >= 3 && x !== n.x)
          add(f, n.id, { x }, 'inset')
      } else if (
        f.code === 'baseline-rhythm' &&
        (!n.constraintY || n.constraintY === 'top')
      ) {
        const drift = views.flatMap((v) =>
          v.findings.filter((b) => identity(b) === f.id).map((b) => b.adjustY),
        )
        if (drift.length && drift.every((x) => x === drift[0]))
          add(f, n.id, { y: n.y + drift[0] }, 'rhythm')
      }
    }
    if (
      f.code === 'status-cue' &&
      !colorLocked &&
      n &&
      eligible(n) &&
      n.fill &&
      !E.isControl(n)
    ) {
      const bg = background(n)
      const fills = doc.nodes
        .filter(
          (b) =>
            b.parent === n.parent &&
            b.type === 'text' &&
            b.fill &&
            b.fill !== n.fill &&
            b.fill.startsWith('$') === n.fill.startsWith('$'),
        )
        .map((t) => t.fill)
      const tone = fills
        .filter((v) => {
          const c = E.color(doc, v)
          if (!(contrast(c, bg) >= 4.5)) return false
          const rgb = c
            .slice(1)
            .match(/../g)
            .map((x) => parseInt(x, 16))
          return Math.max(...rgb) - Math.min(...rgb) < 70
        })
        .sort(
          (a, b) =>
            contrast(E.color(doc, a), bg) - contrast(E.color(doc, b), bg),
        )[0]
      if (tone) add(f, n.id, { fill: tone }, 'hint')
    }
    if (
      f.code === 'vertical-balance' &&
      !spacingLocked &&
      !preserve.length &&
      root.layout === 'column' &&
      (!root.justify || root.justify === 'start') &&
      direct.length >= 2 &&
      direct.length <= 4 &&
      direct.every((b) => b.type === 'group' && !b.absolute && !b.locked) &&
      !root.scroll
    ) {
      const body = direct[1]
      // Keep the masthead at its natural inset where the second group
      // can center its own contents within the available height.
      if (
        direct.length === 2 &&
        body.layout === 'column' &&
        (!body.justify || body.justify === 'start') &&
        !body.heightMode &&
        !body.minH &&
        !body.maxH
      )
        add(
          f,
          body.id,
          { heightMode: 'fill', minH: body.h, justify: 'center' },
          'balance',
        )
      else add(f, root.id, { justify: 'center' }, 'balance')
    }
    if (f.code === 'control-group' && !colorLocked) {
      const pair = []
      for (const id of f.layers.slice(-2)) {
        const label = nodes.get(id)
        if (
          !label ||
          !eligible(label) ||
          !['+', '−', '-', '–'].includes(label.text?.trim())
        )
          continue
        const surface = doc.nodes.find(
          (b) =>
            b.parent === label.parent &&
            ['ellipse', 'rect'].includes(b.type) &&
            b.w >= 43 &&
            b.w <= 76 &&
            b.h >= 43 &&
            b.h <= 76 &&
            b.fill &&
            b.fill !== 'none' &&
            Math.abs(b.x + b.w / 2 - label.x - label.w / 2) < 4 &&
            Math.abs(b.y + b.h / 2 - label.y - label.h / 2) < 4,
        )
        if (
          !surface ||
          surface.gradient ||
          !eligible(surface) ||
          surface.hidden ||
          surface.opacity === 0
        )
          continue
        const bg = background(label)
        if (
          contrast(E.color(doc, surface.fill), bg) >= 4.5 &&
          E.color(doc, label.fill) === bg
        )
          pair.push({ surface, label })
      }
      for (const { surface, label } of pair) {
        const props = { fill: label.fill, stroke: surface.fill, strokeWidth: 1 }
        if (
          !eligible(surface, props) ||
          !eligible(label, { fill: surface.fill })
        )
          continue
        add(f, surface.id, props, 'light-control')
        add(f, label.id, { fill: surface.fill }, 'glyph')
      }
    }
    if (
      f.code === 'action-priority' &&
      !colorLocked &&
      focus.action &&
      f.layers.includes(focus.action) &&
      !root.gradient
    ) {
      const other = nodes.get(f.layers.find((id) => id !== focus.action))
      if (
        other?.type === 'rect' &&
        other.parent === frame &&
        eligible(other) &&
        !other.gradient &&
        other.fill?.startsWith('#') &&
        contrast(other.fill, root.fill) >= 4.5
      ) {
        const labels = body.filter(
          (t) =>
            t.x >= other.x &&
            t.x + t.w <= other.x + other.w &&
            t.y >= other.y &&
            t.y + t.h <= other.y + other.h,
        )
        if (
          labels.length === 1 &&
          eligible(other, {
            fill: root.fill,
            stroke: other.fill,
            strokeWidth: 1,
          }) &&
          eligible(labels[0], { fill: other.fill }) &&
          labels[0].fill?.startsWith('#')
        ) {
          add(
            f,
            other.id,
            { fill: root.fill, stroke: other.fill, strokeWidth: 1 },
            'outline',
          )
          add(f, labels[0].id, { fill: other.fill }, 'outline-label')
        }
      }
    }
    if (suggestions.length === before) skip.push(f.id)
  }
  const variants = []
  const push = (options) => {
    const ids = new Set()
    const batch = options.filter((v) => !ids.has(v.op.id) && ids.add(v.op.id))
    if (!batch.length) return
    const ops = batch.map((b) => b.op)
    if (variants.some((v) => JSON.stringify(v.ops) === JSON.stringify(ops)))
      return
    variants.push({ ops, addresses: [...new Set(batch.map((b) => b.issue))] })
  }
  push(suggestions.filter((v) => v.kind !== 'weight'))
  push(suggestions.filter((v) => v.kind !== 'scale'))
  if (suggestions.some((v) => v.kind === 'balance'))
    push(suggestions.filter((v) => v.kind !== 'weight' && v.kind !== 'balance'))
  for (const f of issues)
    push(suggestions.filter((v) => v.issue === f.id && v.kind !== 'weight'))
  return { variants: variants.slice(0, 4), manual: skip, issues }
}
const checks = [
  [320, 640],
  [390, 844],
  [768, 900],
  [1440, 900],
]
function hazards(doc, frame, ids, preserve = []) {
  const risks = new Set()
  for (const [width, height] of checks) {
    const p = E.layout(doc, { frame, width, height })
    const { problems } = geometry(p, frame)
    for (const b of problems)
      risks.add([width, b.id, b.instance, b.reason, b.axis].join('/'))
    const m = E.measure(p, frame),
      root = p.map.get(frame)
    const visible = m.bounds.filter((b) => b.id !== frame && b.w > 0 && b.h > 0)
    for (const b of visible) {
      const layer = p.map.get(b.instance || b.id)
      if (layer?.locked || preserve.includes(layer?.id))
        risks.add(
          [width, key(b), 'protected geometry', b.x, b.y, b.w, b.h].join('/'),
        )
      if (b.instance || !ids.has(b.id)) continue
      const n = p.map.get(b.id)
      if (n.type !== 'text') continue
      if (E.lines(n).length > 1) risks.add(width + '/' + b.id + '/wrapped')
      if (b.y < 0 || b.y + b.h > root.h || b.x < 0 || b.x + b.w > root.w)
        risks.add(width + '/' + b.id + '/viewport')
      for (const other of visible) {
        if (other === b) continue
        const o = p.map.get(other.id)
        if (
          o.parent !== n.parent ||
          (!E.isControl(o) &&
            !['text', 'image', 'instance', 'group'].includes(o.type))
        )
          continue
        if (
          Math.min(b.x + b.w, other.x + other.w) >
            Math.max(b.x, other.x) + 0.5 &&
          Math.min(b.y + b.h, other.y + other.h) > Math.max(b.y, other.y) + 0.5
        )
          risks.add([width, b.id, 'overlap', key(other)].join('/'))
      }
    }
  }
  return risks
}
function review(views) {
  const issues = diagnose(views)
  const checks = views.filter((v) => v.read)
  const guards = [...new Set(checks.flatMap((v) => v.read.ambiguity))]
  const strongest = checks
    .map((v) => v.read.emphasis?.sequence?.[0])
    .filter(Boolean)
  if (strongest.length === 2 && key(strongest[0]) !== key(strongest[1]))
    guards.push(
      'First contrast region changes from ' +
        key(strongest[0]) +
        ' on phone to ' +
        key(strongest[1]) +
        ' on desktop. Check whether the change serves the task.',
    )
  const simultaneous = checks.some(
    (v) =>
      active(v).some((f) =>
        [
          'weak-subject',
          'flat-type',
          'action-priority',
          'competing-leads',
          'action-contrast',
        ].includes(f.code),
      ) && new Set(active(v).map((f) => f.code)).size >= 2,
  )
  const suggested = issues[0]
  const experiment = suggested
    ? {
        change: suggested.experiment,
        verify:
          'At ' +
          suggested.widths.join(' and ') +
          ' px compare ' +
          suggested.layers.map(key).join(', ') +
          '. Can the intended subject, decision and next action be found without sacrificing a useful detail?',
        preserve: checks.map((v) => ({
          width: v.width,
          relationships: v.read.strengths,
        })),
      }
    : null
  return {
    experiment,
    status:
      views.some((v) => v.blockers.length) || simultaneous
        ? 'revise'
        : issues.length
          ? 'inspect'
          : 'undetermined',
    priority: issues[0] || null,
    questions: guards,
    caveat:
      'Contrast estimates describe visible pull, not human gaze. Check relevance, character and deliberate exceptions in the renders.',
  }
}
module.exports = {
  qualify,
  analyze,
  review,
  diagnose,
  progression,
  plans,
  hazards,
  identity,
}
