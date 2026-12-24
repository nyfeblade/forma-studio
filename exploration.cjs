// Compare what the user reads and operates. Keep copy and geometry private.
// A changed surface, illustration or name alone cannot reorganize a decision.
const E = require('./engine')
const concepts = require('./concepts.cjs')
const pct = (a, b) => Math.round((100 * a) / Math.max(1, b))
const bySize = (a, b) => b.size - a.size || a.y - b.y || a.x - b.x
const labels = (list) => list.map((o) => o.id).slice(0, 4)
const times = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/
const money = /[$€£¥]\s*\d/
function capture(p, frame) {
  const { w, h } = p.map.get(frame)
  const entries = []
  let actions = 0,
    words = 0
  const { bounds } = E.measure(p, frame, (b, n) => {
    if (
      b.id === frame ||
      n.opacity === 0 ||
      n.visibleWhen ||
      b.w <= 0 ||
      b.h <= 0 ||
      b.x >= w ||
      b.y >= h ||
      b.x + b.w <= 0 ||
      b.y + b.h <= 0
    )
      return
    const control = E.isControl(n)
    const copy = n.type === 'text' && !n.inputType ? n.text?.trim() : ''
    if (!control && !copy) return
    if (control) actions++
    else words++
    const id = b.instance ? b.instance + '/' + b.id : b.id
    const size = copy ? Math.round(((n.size || 16) * b.h) / n.h) : 0
    entries.push({
      id,
      control,
      copy: (copy || '').slice(0, 128).toLowerCase(),
      size,
      x: (b.x + b.w / 2) / w,
      y: (b.y + b.h / 2) / h,
      w: b.w / w,
      h: b.h / h,
    })
  })
  // Cap the quadratic comparison even for large repeated instances.
  const selected = entries.sort(bySize)
  const anchors = [
    ...selected.filter((a) => a.control).slice(0, 24),
    ...selected.filter((a) => !a.control).slice(0, 40),
  ]
  return { bounds, layout: { anchors, actions, words, w, h } }
}
function prompts(doc, frame, seed) {
  const { anchors = [], actions = 0 } = frame
    ? capture(E.layout(doc, { frame, width: 390, height: 844 }), frame).layout
    : {}
  const text = anchors.filter((a) => a.copy && !a.control)
  const timed = text.filter((n) => times.test(n.copy))
  const amounts = text.filter((n) => money.test(n.copy))
  const data = timed.length >= 2 ? timed : amounts.length >= 2 ? amounts : []
  const axis =
    timed.length >= 2
      ? 'time'
      : amounts.length >= 2
        ? 'price'
        : 'the attribute that changes the choice'
  const line =
    actions >= 2
      ? 'How quickly can a visitor compare the options, then act on the right one?'
      : 'What information convinces a visitor to take the next step?'
  const compare = data.length || actions >= 2
  const briefs = compare
    ? [
        [
          'Aligned index',
          'Make ' +
            axis +
            ' the spine. Let the values set the rhythm of compact rows across a common edge. Connect each value to its own control. Test whether someone can scan down just that edge.',
        ],
        [
          'Parallel portraits',
          'Give each option its own vertical field with equal emphasis. Derive a different editable silhouette or type composition from each item’s meaning. Use a shared baseline for comparison. On phones collapse to horizontal slices with a legible identifying fragment. Avoid identical boxes with interchangeable icons.',
        ],
        [
          'Shared surface',
          'Use one continuous graphic field or meaningful scale that links the actual values. Integrate the names and actions directly into it. A timeline needs accurate intervals. Avoid ornamental charts and invented data. Recompose the reading axis on phones.',
        ],
        [
          'Type as navigation',
          'Turn the actual options into the primary interactive typography. Make their words determine the shape of the page. Use negative space or scale to lead into aligned supporting facts. Make each target unmistakable.',
        ],
      ]
    : [
        [
          'Decision first',
          'Start with the live value or action and put its strongest supporting evidence directly on the same axis. Let the subject unfold from it. Can the user act without a hero section?',
        ],
        [
          'Subject first',
          'Use one meaningful silhouette or a distinctive piece of real content to define the edge, crop or baseline where the action belongs. Give that relationship a different shape on phones.',
        ],
        [
          'Sequence',
          'Use a continuous reading path. Let each piece of evidence lead to the next until it terminates at the action. Change the grouping of the evidence and test where a reader might abandon the sequence.',
        ],
        [
          'Working surface',
          'Make the central object or changing state itself the workspace. Attach controls directly to what they affect. Preserve familiar interactions and make the current state legible before the first click.',
        ],
      ]
  // Stable for this connection. Vary the starting experiment across agents
  // without randomizing the judgment or changing the product's constraints.
  const i = seed % briefs.length
  return {
    evidence: {
      compare: labels(data),
      subjectCandidates: labels(text),
      actions: labels(anchors.filter((a) => a.control)),
    },
    test: line,
    challenge: compare
      ? 'Go beyond a gallery versus the same items as a list. In one version remove the repeating card boundary. Let the real data organize a single visual idea across items. Try a shared drawing, aligned decision matrix or negative space cut by the type. Design another mobile concept too. If repeats converge at one size use diverge with branch:true to explore a third before refinement.'
      : 'Try a version where the product-specific idea determines the structure of the controls. Can you remove an entire explanatory region by making the relationship visible?',

    routes: [
      i,
      (i + 1 + (Math.floor(seed / briefs.length) % 3)) % briefs.length,
    ].map((k) => ({ premise: briefs[k][0], experiment: briefs[k][1] })),
    constraint:
      'Try the two premises or invent stronger opposites. Keep facts, actions, accessibility, references and approved direction constant. Give each an unmistakable idea rooted in this content. Share data and behavior, not container geometry. Reverse at least one important grouping or reading path. Explain which task each could win and how it could fail. Compare the rendered evidence before choosing.',
  }
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
function relation(a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  if (
    Math.abs(dy) <= Math.min(0.055, Math.max(0.018, (a.h + b.h) * 0.34)) &&
    Math.abs(dx) > 0.055
  )
    return dx > 0 ? 'left of' : 'right of'
  if (Math.abs(dx) < 0.055 && Math.abs(dy) < 0.03) return 'overlaps'
  return dy > 0 ? 'above' : 'below'
}
// A pair of anchors can be regrouped even if its reading order is preserved.
function pairs(list) {
  let changed = 0,
    total = 0
  const examples = []
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = list[i],
        [c, d] = list[j]
      const first = relation(a, c),
        second = relation(b, d)
      const near = distance(a, c),
        far = distance(b, d)
      total++
      if (
        first !== second ||
        (Math.min(near, far) < 0.21 && Math.max(near, far) > 0.36)
      ) {
        changed++
        if (examples.length < 2)
          examples.push({
            layers: [a.id, c.id],
            from: first,
            to: second,
            ...(first === second
              ? { grouping: near < far ? 'separated' : 'closer' }
              : {}),
          })
      }
    }
  return { changed, total, examples }
}
function match(a, b) {
  const available = new Set(b)
  const result = []
  // Reserve stable IDs first, then recover renamed, uniquely labelled layers.
  for (const key of ['id', 'copy']) {
    const left = a.filter((x) => !result.some((row) => row[0] === x))
    for (const x of left) {
      if (!x[key]) continue
      const same = (y) => x.control === y.control && x[key] === y[key]
      const choices = [...available].filter(same)
      if (choices.length === 1 && left.filter(same).length === 1) {
        result.push([x, choices[0]])
        available.delete(choices[0])
      }
    }
  }
  return result
}
// Rearranging metadata inside the same repeated click targets can change
// many pairwise relationships while leaving the actual choices identical.
function repeated(shared) {
  const contains = (c, t) =>
    Math.abs(c.x - t.x) <= c.w / 2 && Math.abs(c.y - t.y) <= c.h / 2
  const controls = shared.filter(([a]) => a.control)
  const same = controls.filter(([a, b]) => {
    if (
      distance(a, b) > 0.06 ||
      Math.abs(a.w - b.w) > 0.09 ||
      Math.abs(a.h - b.h) > 0.09
    )
      return false
    const contents = shared.filter(
      ([x, y]) => !x.control && (contains(a, x) || contains(b, y)),
    )
    return (
      contents.length >= 2 &&
      contents.filter(([x, y]) => contains(a, x) && contains(b, y)).length >=
        0.8 * contents.length
    )
  })
  if (same.length >= 3 && same.length >= 0.8 * controls.length)
    return labels(same.map(([a]) => a))
}
function compare(a, b, width) {
  const shared = match(a.anchors, b.anchors)
  const moved = shared.filter(
    ([x, y]) => distance(x, y) >= 0.095 || Math.abs(x.w - y.w) >= 0.21,
  )
  const structure = pairs(shared)
  const stableChoices = repeated(shared)
  const multi =
    shared.length >= 5 &&
    (shared.length >= 9 ||
      shared.filter(([x, y]) => x.copy.length > 1 && y.copy.length > 1)
        .length >= 4) &&
    shared.length >= 0.5 * Math.max(a.anchors.length, b.anchors.length)
  // Do not reward one displaced headline connected to every other element.
  const sameTemplate =
    shared.length < 0.5 * Math.max(a.anchors.length, b.anchors.length) &&
    concepts.sameTemplate(a, b)
  const intactBlock = multi && concepts.intact(shared, a, b)
  const regrouped =
    multi &&
    !intactBlock &&
    !stableChoices &&
    moved.length >= Math.max(2, Math.ceil(0.2 * shared.length)) &&
    structure.changed >= Math.max(2, 0.105 * structure.total)
  return {
    width,
    shared: shared.length,
    stableChoices,
    ...(intactBlock ? { intactBlock } : {}),
    moved: moved.length,
    changedRelationships: structure.changed,
    totalRelationships: structure.total,
    examples: structure.examples,
    ...(sameTemplate ? { sameTemplate } : {}),
    status: sameTemplate
      ? 'similar'
      : !multi
        ? 'inconclusive'
        : regrouped
          ? 'different'
          : 'similar',
  }
}
function evidence(item) {
  return item.layouts.map((layout, i) => {
    const v = item.views[i],
      { anchors, actions, w } = layout
    const controls = anchors.filter((n) => n.control)
    const lead = anchors.filter((n) => n.copy && !n.control).sort(bySize)[0]
    const first = v.read?.emphasis?.sequence?.[0]
    const signals = []
    if (controls.length >= 2) {
      const spans = (axis) =>
        Math.max(...controls.map((o) => o[axis])) -
        Math.min(...controls.map((o) => o[axis]))
      const run =
        spans('x') < 0.1
          ? 'stacked'
          : spans('y') < 0.08
            ? 'side by side'
            : 'distributed'
      signals.push(
        'Controls ' +
          labels(controls).join(', ') +
          ' are ' +
          run +
          '. Check which facts each belongs to before tapping.',
      )
    }
    if (anchors.length >= 5) {
      const top = Math.min(...anchors.map((x) => x.y - x.h / 2)),
        bottom = 1 - Math.max(...anchors.map((x) => x.y + x.h / 2))
      if (Math.max(top, bottom) > 0.25)
        signals.push(
          'The ' +
            (top > bottom ? 'first' : 'last') +
            ' ' +
            pct(Math.max(top, bottom), 1) +
            '% of the frame contains no sampled text or controls. Check whether the image or space earns that area.',
        )
      const spread =
        Math.max(...anchors.map((x) => x.x + x.w / 2)) -
        Math.min(...anchors.map((x) => x.x - x.w / 2))
      if (w >= 960 && spread < 0.4)
        signals.push(
          'Text and controls occupy only ' +
            pct(spread, 1) +
            '% of the width. Compare a wider reading path without stretching prose.',
        )
    }
    if (controls.length >= 3) {
      // Find unusually small controls in context, without equating an
      // unobtrusive style with a poor hit target.
      const small = controls.filter((c) => c.w * w < 32 || c.h * layout.h < 32)
      if (small.length)
        signals.push(
          'Check the hit area around ' +
            labels(small).join(', ') +
            '. At least one axis is under 32 px. Retain the visible mark and enlarge the interaction area if these are the only targets.',
        )
    }
    if (lead && first && first.id !== lead.id)
      signals.push(
        'The largest type is ' +
          lead.id +
          ' but the strongest local contrast is ' +
          first.id +
          '. Check which explains the choice at a glance.',
      )
    const risk = v.blockers[0] || v.read?.ambiguity?.[0] || v.concerns[0]
    return {
      width: v.width,
      actions,
      lead: lead?.id,
      firstContrast: first?.id,
      signals,
      ...(risk ? { risk } : {}),
    }
  })
}
function compareSet(items, revision) {
  const comparisons = []
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i],
        b = items[j]
      const views = a.layouts.map((v, k) =>
        compare(v, b.layouts[k], a.views[k].width),
      )
      const distinct = views.filter((v) => v.status === 'different')
      const variation = views.every((v) => v.status === 'similar')
      const losses = views.flatMap((v, k) => {
        const x = a.layouts[k].actions,
          y = b.layouts[k].actions
        return x === y
          ? []
          : [
              {
                width: v.width,
                fewerControls: x < y ? a.id : b.id,
                counts: [x, y],
                check:
                  'Check for lost choices or a deliberate progressive disclosure in Play.',
              },
            ]
      })
      comparisons.push({
        ids: [a.id, b.id],
        views,
        losses,
        status: variation
          ? 'variation'
          : distinct.length === 2
            ? 'different'
            : distinct.length
              ? 'one-width'
              : 'inconclusive',
      })
    }
  const one = comparisons.some((c) => c.status === 'one-width')
  // Two peers with identical repeated targets on one viewport deserve
  // another experiment. Allow deliberate convergence after trying a third.
  const locked =
    items.length === 2 &&
    one &&
    comparisons[0].views.find((v) => v.stableChoices || v.intactBlock)
  const close = locked
    ? comparisons[0]
    : comparisons.every((c) => c.status === 'variation')
      ? comparisons[0]
      : null
  return {
    comparisons,
    needsAlternative: !!close,
    ...(close
      ? {
          retry: {
            action: 'diverge',
            id: close.ids[1],
            branch: items.length === 2,
            revision,
            reason: 'Describe the new organizing idea',
            ops: [],
          },
        }
      : {}),
    decision: close?.views.some((v) => v.intactBlock)
      ? 'The same group moves together. Inspect intactBlock.examples. Test a different relationship inside the group. For example, split an index into a focused record with its own action and a compact queue, or group records by what is due. Reordering intact sections is insufficient. Use diverge before refining.'
      : locked
        ? 'The same choices (' +
          locked.stableChoices.join(', ') +
          ') still occupy the same containers at ' +
          locked.width +
          ' px. Test a third premise at that width before refining. Use diverge with branch:true, a draft id and incremental ops. Preserve all choices. Try a shared visual field with aligned columns for decisive facts or a different reading path. Keep the strongest of all three, including an earlier draft if clearer.'
        : close
          ? 'These are variations. Keep the stronger draft. Use diverge on its sibling with incremental ops. Change who shares a row, which information leads and how controls relate to it. Recheck both widths before refining.'
          : one
            ? 'The layouts clearly diverge at one width. Check whether convergence at the other serves the user. Otherwise try diverge before refining.'
            : 'Compare the strongest objection to each layout. Favor clear task paths, meaningful details and accurate content. Use diverge if the weaker alternative is a straw man.',
    standard:
      'Compare each candidate’s reading path, what it sacrifices and one specific quality the other handles better. Explain the deciding tradeoff at commit. A structural difference cannot establish quality. Inconclusive means inspect the renders directly.',
  }
}
module.exports = { capture, prompts, compare, evidence, compareSet }
