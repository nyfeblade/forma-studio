const test = require('node:test')
const assert = require('node:assert/strict')
const { PNG } = require('pngjs')
const E = require('../engine')
const { createVisual } = require('../visual.cjs')
const { capture, prompts, compare, compareSet } = require('../exploration.cjs')

function listing() {
  const nodes = [
    { id: 'main', type: 'page', name: 'Test' },
    {
      id: 'list',
      parent: 'main',
      type: 'frame',
      name: 'Classes',
      x: 0,
      y: 0,
      w: 390,
      h: 650,
      fill: '#ffffff',
    },
  ]
  for (let i = 0; i < 3; i++) {
    const base = {
      parent: 'list',
      x: 16,
      y: 20 + 180 * i,
      name: 'Workshop',
      w: 280,
      h: 36,
      fill: '#111111',
      type: 'text',
      size: 18,
    }
    nodes.push(
      {
        ...base,
        id: 'name' + i,
        text: ['Painting', 'Printmaking', 'Drawing'][i],
      },
      { ...base, id: 'clock' + i, text: 10 + i + ':00', y: base.y + 46 },
      {
        ...base,
        id: 'go' + i,
        type: 'rect',
        h: 140,
        playAction: 'back',
        fill: 'none',
      },
    )
  }
  return { revision: 1, name: 'Classes', nodes }
}
const set = (id, props) => ({ op: 'set', id, props })
const row = (doc) =>
  doc.nodes.slice(2).map((n) =>
    set(n.id, {
      x: 8 + Number(n.id.at(-1)) * 120,
      y: n.id.startsWith('clock') ? 110 : 40,
      w: 105,
    }),
  )
const layout = (d) => capture(E.layout(d), 'list').layout
test('prompts use actual attributes and stay stable per session, structure ignores labels, recolors and a headline alone', () => {
  const doc = listing()
  const first = prompts(doc, 'list', 0)
  assert.deepEqual(first, prompts(doc, 'list', 0))
  assert.deepEqual(first.evidence.compare, ['clock0', 'clock1', 'clock2'])
  assert.notEqual(first.routes[0].premise, first.routes[1].premise)
  assert.notDeepEqual(first.routes, prompts(doc, 'list', 1).routes)
  const a = layout(doc)
  const b = layout(
    E.apply(doc, [set('name0', { size: 34, y: 124, fill: '#880000' })]),
  )
  for (const n of b.anchors) if (!n.control) n.id += 'New'
  const result = compare(a, b, 390)
  assert.equal(result.status, 'similar')
  assert.equal(result.shared, 9)
  assert.equal(
    compare(a, layout(E.apply(doc, row(doc))), 390).status,
    'different',
  )
  const sparse = { anchors: a.anchors.slice(0, 2) }
  assert.equal(compare(sparse, sparse, 390).status, 'inconclusive')
})
test('exchanging details inside the same repeated regions is a variation, one-width convergence triggers a challenge and lost controls are named', () => {
  const doc = listing(),
    a = layout(doc)
  const b = layout(
    E.apply(
      doc,
      doc.nodes
        .filter((n) => n.id.startsWith('clock'))
        .map((n) => set(n.id, { y: n.y + 72 })),
    ),
  )
  assert.equal(compare(a, b, 390).stableChoices.length, 3)
  const rowLayout = layout(E.apply(doc, row(doc)))
  const item = (id, small, large) => ({
    id,
    layouts: [small, large],
    views: [{ width: 390 }, { width: 1440 }],
  })
  const items = [item('A', a, a), item('B', b, rowLayout)]
  const res = compareSet(items, 1)
  assert.ok(res.retry.branch)
  assert.equal(res.comparisons[0].status, 'one-width')
  assert.equal(res.comparisons[0].views[0].status, 'similar')
  const c = item('C', { ...rowLayout, actions: 2 }, rowLayout)
  const trio = compareSet([...items, c], 1)
  assert.equal(trio.comparisons.length, 3)
  assert.equal(trio.needsAlternative, false)
  assert.equal(trio.comparisons[1].losses[0].fewerControls, 'C')
  assert.equal(
    compareSet([items[0], item('B', b, b), item('C', a, b)], 1)
      .needsAlternative,
    true,
  )
})
function harness(
  conceptReviewer = async ([[first], [second]]) => ({
    choice:
      PNG.sync.read(first).data.indexOf(240) <
      PNG.sync.read(second).data.indexOf(240)
        ? 'first'
        : 'second',
    reason: 'The times sit closer to the title in these rows.',
  }),
) {
  const doc = listing()
  const calls = []
  const visual = createVisual({
    conceptReviewer,
    api: async (_, body) => {
      assert.equal(body, undefined)
      return doc
    },
    render: async (d) => {
      const node = (id) => d.nodes.find((n) => n.id === id)
      const r = node('name0').size + node('name1').x / 2
      const png = new PNG({ width: 60, height: 60 })
      for (let i = 0; i < 3600; i++)
        png.data.set([i % 60 < r % 60 ? 20 : 240, 70, 110, 255], 4 * i)
      calls.push(r)
      return PNG.sync.write(png)
    },
    review: async () => null,
  })
  const direction = {
    name: 'One',
    typography: 'Small display',
    composition: 'Aligned',
    imagery: 'None',
    ops: [],
  }
  const plan = {
    action: 'directions',
    revision: 1,
    goal: 'Compare times',
    frame: 'list',
    directions: [
      direction,
      { ...direction, name: 'Two', ops: [set('name0', { size: 36 })] },
    ],
  }
  return { calls, doc, visual, plan }
}
const data = (r) => JSON.parse(r.content[0].text)
test('private alternatives require a real counterproposal, can branch once, retain peers, and expire on revision change', async () => {
  const { doc, calls, visual, plan } = harness()
  const result = data(await visual.run(plan))
  assert.equal(result.originality.needsAlternative, true)
  assert.ok(
    result.candidates.every((c) => !c.layouts && c.judgment.length === 2),
  )
  const edit = {
    id: 'A',
    revision: 1,
    reason: 'Move to columns',
    ops: row(doc),
  }
  for (const action of ['improve', 'commit', 'refine'])
    await assert.rejects(visual.run({ ...edit, action }), /diverge/)
  const diverge = { ...edit, action: 'diverge', branch: true }
  await assert.rejects(
    visual.run({ ...diverge, ops: [set('gone', { x: 1 })] }),
    /gone|missing/i,
  )
  const peer = harness()
  await assert.rejects(peer.visual.run(diverge), /private direction/)
  assert.equal(calls.length, 4)
  const out = data(await visual.run(diverge))
  assert.equal(calls.length, 6)
  assert.equal(out.added, 'C')
  assert.equal(out.originality.needsAlternative, false)
  assert.equal(out.candidates.length, 3)
  const size = (id) => visual.draft(doc, id, 'list').nodes[2].size
  assert.equal(size('A'), 18)
  assert.equal(size('B'), 36)
  assert.equal(visual.draft(doc, 'C', 'list').nodes[5].x, 128)
  assert.equal(doc.nodes[5].x, 16)
  await assert.rejects(visual.run(diverge), /three/)
  doc.revision++
  await assert.rejects(
    visual.run({ ...diverge, revision: 2 }),
    /private direction/,
  )
  assert.throws(() => visual.draft(doc, 'A', 'list'), /current draft/)
})
test('private ballots reverse the cached images without disclosing identities, withhold inconsistent wins and reject stale votes', async () => {
  const { doc, calls, visual, plan } = harness()
  await visual.run(plan)
  const poll = () =>
    visual.run({
      action: 'blind',
      drafts: ['A', 'B'],
      revision: 1,
      width: 1440,
    })
  const vote = (r, choice) =>
    visual.run({
      action: 'reveal',
      id: data(r).id,
      choice,
      reason: 'Easier comparison',
    })
  const first = await poll()
  const other = await vote(first, 'A')
  assert.equal(data(first).source, undefined)
  assert.equal(data(other).source, undefined)
  assert.ok(first.content[2].data === other.content[4].data)
  const bad = await vote(other, 'A')
  assert.equal(bad.inconsistent, true)
  assert.equal(bad.won, null)
  const good = await vote(await vote(await poll(), 'A'), 'B')
  assert.equal(good.inconsistent, false)
  assert.deepEqual(good.source, { draft: 'A', against: 'B' })
  assert.equal(calls.length, 4)
  const stale = await poll()
  const out = data(
    await visual.run({
      action: 'diverge',
      revision: 1,
      id: 'B',
      reason: 'Change comparison axis',
      ops: row(doc),
    }),
  )
  assert.equal(out.replaced, 'B')
  assert.equal(out.candidates.length, 2)
  assert.equal(out.originality.needsAlternative, false)
  await assert.rejects(vote(stale, 'A'), /changed/)
  visual.reset()
  await assert.rejects(poll(), /current private/)
})

const concepts = require('../concepts.cjs')
const objections = [
  {
    id: 'A',
    layer: 'clock1',
    width: 390,
    reason: 'The second time is too far from its class. Align them.',
  },
  {
    id: 'B',
    layer: 'name0',
    width: 1440,
    reason: 'The longest title has a cramped column. Widen it.',
  },
]
const choice = {
  action: 'select',
  revision: 1,
  id: 'B',
  reason: 'The parallel time line makes classes easier to compare.',
  objections,
}
test('a translated ledger is one idea even across a heading, while reorganizing its rows is a new idea', () => {
  const make = (n, x, y) => ({
    id: 'x' + n,
    copy: 'record' + n,
    x,
    y,
    w: 0.08,
    h: 0.04,
    size: 14,
  })
  const list = Array.from({ length: 12 }, (_, i) =>
    make(i, 0.12 + (i % 3) * 0.3, 0.42 + Math.floor(i / 3) * 0.1),
  )
  const frame = (anchors) => ({ actions: 0, anchors })
  const a = frame([...list, make(12, 0.4, 0.15), make(13, 0.4, 0.22)])
  const shifted = frame(
    a.anchors.map((t, i) => ({ ...t, y: t.y + (i < 12 ? -0.3 : 0.5) })),
  )
  const same = compare(a, shifted, 1440)
  assert.equal(same.status, 'similar')
  assert.equal(same.intactBlock.unchanged, 12)
  assert.ok(same.changedRelationships >= 20)
  const reworded = frame(
    a.anchors.map((t, i) => ({ ...t, id: 'y' + i, copy: 'class' + i })),
  )
  assert.equal(compare(a, reworded, 390).sameTemplate, true)
  const columns = frame(
    a.anchors.map((t, i) => ({
      ...t,
      x: 0.16 + 0.42 * Math.floor(i / 7),
      y: 0.09 + 0.12 * (i % 7),
    })),
  )
  assert.equal(compare(a, columns, 1440).status, 'different')
})
test('selection checks actual evidence, protects rejected drafts, expires across clients and keeps votes off the board', async () => {
  const { visual, plan, doc } = harness(),
    bytes = JSON.stringify(doc)
  plan.directions[1].ops = row(doc)
  const out = data(await visual.run(plan))
  assert.equal(out.selection.next, 'select')
  assert.equal(out.selection.select.objections.length, 2)
  for (const action of ['improve', 'refine', 'commit'])
    await assert.rejects(visual.run({ ...choice, action }), /visual select/)
  await assert.rejects(harness().visual.run(choice), /current private/)
  for (const bad of [
    { layer: 'fake' },
    { width: 768 },
    { reason: objections[0].reason },
    { id: 'A' },
  ])
    await assert.rejects(
      visual.run({
        ...choice,
        objections: [objections[0], { ...objections[1], ...bad }],
      }),
      /objection/,
    )
  await assert.rejects(visual.run({ ...choice, revision: 0 }), /revision/)
  assert.deepEqual((await visual.run(choice)).rejected, ['A'])
  await assert.rejects(visual.run({ ...choice, id: 'A' }), /Choose once/)
  for (const action of ['improve', 'refine', 'commit'])
    await assert.rejects(
      visual.run({ action, revision: 1, id: 'A', reason: choice.reason }),
      /Rejected concept/,
    )
  assert.equal(JSON.stringify(doc), bytes)
  const edit = data(
    await visual.run({
      action: 'refine',
      revision: 1,
      id: 'B',
      reason: choice.reason,
      ops: [set('name0', { size: 24 })],
    }),
  )
  assert.ok(edit.candidates[0].iteration)
  visual.reset()
  await assert.rejects(visual.run(choice), /current private/)
})
test('a reviewer can reject all and require another experiment without saving', async () => {
  const { visual, plan, doc } = harness()
  plan.directions[1].ops = row(doc)
  await visual.run(plan)
  const none = await visual.run({ ...choice, id: 'none' })
  assert.deepEqual(none.rejected, ['A', 'B'])
  await assert.rejects(visual.run(choice), /diverge/)
  await assert.rejects(
    visual.run({ action: 'improve', revision: 1, id: 'B' }),
    /diverge/,
  )
  assert.equal(doc.revision, 1)
})
test('a blank or unusable challenger cannot qualify a sibling for selection', async () => {
  const { visual, plan, doc } = harness()
  plan.directions[1].ops = [
    ...row(doc),
    ...[0, 1, 2].map((i) => set('go' + i, { hidden: true })),
  ]
  const out = data(await visual.run(plan))
  assert.deepEqual(out.selection.rejected, ['B'])
  assert.equal(out.selection.next, 'diverge')
  assert.match(out.selection.candidates[1].reasons[0], /actions/)
  await assert.rejects(visual.run(choice), /diverge/)
})
test('saturated fields need overlapping evidence, pins protect deliberate treatments and the heuristic never picks a winner', () => {
  const image = new PNG({ width: 60, height: 60 })
  for (let i = 0; i < 3600; i++) image.data.set([220, 48, 51, 255], i * 4)
  const l = layout(listing())
  assert.equal(concepts.emphasis(l, image).challenge, undefined)
  l.anchors.find((t) => !t.control).size = 80
  const emphasis = concepts.emphasis(l, image)
  assert.ok(emphasis.challenge)
  const items = ['A', 'B'].map((id) => ({
    id,
    layouts: [l, l],
    views: [
      { width: 390, emphasis },
      { width: 1440, emphasis },
    ],
  }))
  const source = () => ({
    comparisons: [{ ids: ['A', 'B'], status: 'different' }],
    decision: 'Inspect.',
  })
  const original = source()
  const gate = concepts.review(items, original, 1, [l, l])
  assert.equal(gate.next, 'diverge')
  assert.equal(original.retry.branch, true)
  assert.deepEqual(gate.rejected, [])
  assert.equal(concepts.review(items, source(), 1, [l, l], true).next, 'select')
})
test('concept previews honor scoped references, supersession, desktop-only evidence and private image boundaries', async () => {
  const { plan, doc } = harness()
  plan.directions[1].ops = row(doc)
  const src =
    'data:image/png;base64,' +
    PNG.sync.write(new PNG({ width: 24, height: 24 })).toString('base64')
  doc.references = [
    { id: 'kept', name: 'Screen', src, frame: 'list' },
    { id: 'old', name: 'Old', src, status: 'superseded' },
    { id: 'other', name: 'Else', src, frame: 'other' },
    { id: 'app', name: 'App', src, role: 'app' },
  ]
  for (const id of ['old', 'other', 'app'])
    assert.throws(() => concepts.source(doc, 'list', id), /active/)
  assert.equal(concepts.source(doc, 'list').id, 'kept')
  doc.references = doc.references.slice(0, 1)
  const { visual } = harness()
  const intro = await visual.run({ action: 'start', frame: 'list' })
  assert.equal(intro.conceptReview.evidence[0].fields.length, 3)
  const seen = []
  const client = createVisual({
    conceptReviewer: async ([[first], [second]]) => ({
      choice: Buffer.compare(first, second) > 0 ? 'first' : 'second',
      reason: 'Compare the grouping of the two visible columns.',
    }),
    api: async () => doc,
    render: async (d) => {
      let png = new PNG({ width: 30, height: 30 })
      for (let i = 0; i < 900; i++)
        png.data.set([i % 2 ? 220 : 110, 48, d.nodes[5].x, 255], 4 * i)
      return PNG.sync.write(png)
    },
    normalize: async (images, w, h, labels) => {
      seen.push([images.includes(src), labels.length])
      return {
        pngs: ['local'],
        sources: images.map(() => ({ cropped: false })),
      }
    },
    review: async (images) => {
      assert.equal(images.length, 2)
      assert.ok(
        images.every(
          (pair) => pair.length === 2 && pair.every((b) => Buffer.isBuffer(b)),
        ),
      )
      return null
    },
  })
  const out = data(await client.run({ ...plan, reference: 'kept' }))
  assert.deepEqual(seen, [
    [false, 2],
    [true, 3],
  ])
  assert.ok(!JSON.stringify(out.selection).includes(src))
  assert.equal(out.selection.comparisons[1].reference, 'kept')
})
test('a rejected pair stays rejected after branching and cannot return as an identical refinement', async () => {
  const { visual, plan, doc } = harness(async ([[first]]) => ({
    choice: PNG.sync.read(first).data[4 * 24] === 20 ? 'first' : 'second',
    reason: 'Vertical stacking makes the time easier to find.',
  }))
  plan.directions[1].ops = row(doc)
  await visual.run(plan)
  await visual.run({ ...choice, id: 'none' })
  const retry = data(
    await visual.run({
      action: 'diverge',
      id: 'B',
      revision: 1,
      reason: 'Change the priority and class placement.',
      ops: [set('name0', { size: 32 })],
    }),
  )
  assert.deepEqual(retry.selection.declined, ['A'])
  await assert.rejects(visual.run({ ...choice, id: 'A' }), /diverge/)
  await visual.run(plan)
  await visual.run({ ...choice, id: 'A' })
  await assert.rejects(
    visual.run({ ...choice, action: 'refine', id: 'A', ops: row(doc) }),
    /repeats/,
  )
})
test('the local source comparison measures the reference column alone and respects the viewport, colors and actual evidence', () => {
  const sheet = new PNG({ width: 600, height: 260 })
  for (let i = 0; i < sheet.width * sheet.height; i++)
    sheet.data.set(
      [250, i % 600 < 300 && i >= 600 * 60 ? 250 : 60, 250, 255],
      i * 4,
    )
  const report = {
    pngs: [PNG.sync.write(sheet).toString('base64')],
    sources: [{ width: 720, height: 480 }],
  }
  const metric = concepts.benchmark(report, 'example', 1440, 300, 200)
  assert.equal(metric.accentPct, 0)
  assert.equal(concepts.benchmark(report, 'example', 390, 300, 600), undefined)
  const item = {
    views: [
      {
        width: 1440,
        emphasis: {
          lead: 'headline',
          outsideAccentPct: 24,
          challenge: 'Inspect',
        },
      },
    ],
  }
  assert.equal(concepts.challenge(item, [metric]).layer, 'headline')
  assert.equal(concepts.challenge(item, [{ ...metric, width: 390 }]), undefined)
  assert.equal(
    concepts.challenge(item, [{ ...metric, accentPct: 22 }]),
    undefined,
  )
  assert.equal(
    concepts.challenge(item, [metric], 'Keep the approved backdrop.').exception,
    'Keep the approved backdrop.',
  )
})
test('a matching quiet source holds a noisy direction through selection and refinement, with a narrow deliberate exception', async () => {
  const doc = listing()
  const plain = new PNG({ width: 480, height: 336 })
  const encoded = PNG.sync.write(plain).toString('base64')
  doc.references = [
    {
      id: 'reference',
      name: 'Prior design',
      src: 'data:image/png;base64,' + encoded,
      frame: 'list',
    },
  ]
  const { plan } = harness()
  plan.ops = [set('name0', { size: 76 })]
  plan.directions[1].ops = [...row(doc), set('name0', { size: 20 })]
  const edits = []
  const visual = createVisual({
    conceptReviewer: async ([[first]]) => ({
      choice: PNG.sync.read(first).data[4 * 12 + 1] === 5 ? 'first' : 'second',
      reason: 'The color identifies each process at a glance.',
    }),
    api: async (_, body) => {
      if (body) edits.push(body)
      return doc
    },
    normalize: async (images) => ({
      pngs: [encoded],
      sources: images.map(() => ({ width: 480, height: 300, cropped: false })),
    }),
    render: async (d) => {
      const png = new PNG({ width: 60, height: 60 })
      const x = d.nodes.find((n) => n.id === 'name1').x % 60
      for (let i = 0; i < 3600; i++)
        png.data.set([240, i % 60 < x ? 5 : 75, 45, 255], i * 4)
      return PNG.sync.write(png)
    },
    review: async () => null,
  })
  const first = data(await visual.run(plan))
  assert.equal(first.selection.next, 'select')
  assert.equal(
    first.selection.candidates[0].mustResolve.id,
    'reference-emphasis',
  )
  assert.equal(first.selection.candidates[1].mustResolve, undefined)
  const pick = { ...choice, id: 'A' }
  await assert.rejects(
    visual.run({
      ...pick,
      exceptions: [{ id: 'wrong', reason: choice.reason }],
    }),
    /exact/,
  )
  const selected = await visual.run(pick)
  assert.equal(selected.mustResolve.reference, 'reference')
  const change = {
    action: 'refine',
    id: 'A',
    revision: 1,
    reason: 'Increase the gutter for secondary items.',
    ops: [set('name1', { x: 36 })],
  }
  const revised = data(await visual.run(change)).candidates[0]
  assert.equal(revised.verdict, 'revise')
  assert.ok(revised.challenge)
  await assert.rejects(
    visual.run({ ...change, action: 'commit' }),
    /broad accent/,
  )
  await visual.run(plan)
  const exceptions = [
    {
      id: 'reference-emphasis',
      reason:
        'The approved class colors identify the selected printing process.',
    },
  ]
  await visual.run({ ...pick, exceptions })
  assert.equal(
    data(await visual.run(change)).candidates[0].challenge.exception,
    exceptions[0].reason,
  )
  assert.equal(edits.length, 0)
})
test('private directions withhold names, votes and drafts until reversal, block biased advancement and invalidate prior tokens', async () => {
  const { doc, visual, plan } = harness(null)
  plan.directions[1].ops = row(doc)
  const first = await visual.run(plan)
  const meta = data(first)
  assert.equal(meta.pending, true)
  assert.equal(meta.candidates, undefined)
  assert.doesNotMatch(JSON.stringify(first), /Small display|Aligned|name1/)
  assert.throws(() => visual.draft(doc, 'B', 'list'), /pending/)
  for (const action of ['select', 'refine', 'commit', 'improve', 'diverge'])
    await assert.rejects(visual.run({ ...choice, action }), /pending/)
  const v = {
    action: 'vote',
    id: meta.id,
    revision: 1,
    choice: 'first',
    reason: 'A clearer path between times and workshops.',
  }
  await assert.rejects(visual.run({ ...v, choice: 'A' }), /Vote first/)
  await assert.rejects(visual.run({ ...v, reason: 'fine' }), /Vote first/)
  await assert.rejects(harness(null).visual.run(v), /current anonymous/)
  const next = await visual.run(v)
  assert.notEqual(data(next).id, v.id)
  assert.ok(!JSON.stringify(next).includes(v.reason))
  for (const i of [2, 3])
    assert.equal(first.content[i].data, next.content[i + 3].data)
  await assert.rejects(visual.run(v), /current anonymous/)
  const held = data(await visual.run({ ...v, id: data(next).id }))
  assert.equal(held.blindReview.inconsistent, true)
  assert.equal(held.blindReview.winner, null)
  assert.equal(held.selection.next, 'diverge')
  assert.equal(held.selection.select, undefined)
  for (const action of ['select', 'refine', 'commit', 'improve'])
    await assert.rejects(visual.run({ ...choice, action }), /diverge/)
  await visual.run({ action: 'discard' })
  assert.equal(data(await visual.run(plan)).blindReview.pairs[0].reused, true)
  const repaired = await visual.run({
    action: 'diverge',
    revision: 1,
    id: 'B',
    reason: 'Make the reading path clearer.',
    ops: [set('name0', { size: 26 })],
  })
  assert.equal(data(repaired).pending, true)
  doc.revision++
  await assert.rejects(visual.run({ ...v, id: data(repaired).id }), /revision/)
})
test('automatic rejection and outage fail closed and the only selectable concept is the verified winner', async () => {
  for (const invalid of ['neither', 'bad', 'error']) {
    const { visual, plan, doc } = harness(async () => {
      if (invalid === 'error') throw Error('private service details')
      return {
        choice: invalid,
        reason: 'The times and title collide on both phones.',
      }
    })
    plan.directions[1].ops = row(doc)
    if (invalid === 'neither') {
      const result = data(await visual.run(plan))
      assert.equal(result.blindReview.outcome, 'rejected')
      assert.equal(result.originality.needsAlternative, true)
    } else await assert.rejects(visual.run(plan), /unavailable or invalid/)
    await assert.rejects(visual.run(choice), /diverge|private directions/)
  }
  const { visual, plan, doc } = harness()
  plan.directions[1].ops = row(doc)
  const report = data(await visual.run(plan))
  assert.equal(report.blindReview.winner, 'B')
  assert.equal(report.selection.select.id, 'B')
  await assert.rejects(visual.run({ ...choice, id: 'A' }), /blind winner/)
  assert.deepEqual((await visual.run(choice)).rejected, ['A'])
})
