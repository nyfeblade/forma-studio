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
  doc.nodes
    .slice(2)
    .map((n) =>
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
function harness() {
  const doc = listing()
  const calls = []
  const visual = createVisual({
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
