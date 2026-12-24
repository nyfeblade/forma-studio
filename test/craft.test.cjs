const test = require('node:test')
const assert = require('node:assert/strict')
const E = require('../engine')
const craft = require('../craft.cjs')
const { PNG } = require('pngjs')
const { createVisual } = require('../visual.cjs')
const { vision } = require('../visual-critic.cjs')
function fixture() {
  const layer = (id, type, x, y, w, h, props = {}) => ({
    id,
    name: id,
    parent: 'screen',
    type,
    x,
    y,
    w,
    h,
    ...props,
  })
  const text = (id, text, x, y, w, size = 16, fill = '#17284c') =>
    layer(id, 'text', x, y, w, size * 2, { text, size, fill })
  return {
    name: 'Seats',
    revision: 1,
    tokens: { warning: '#bf240c' },
    nodes: [
      { id: 'main', name: 'Main', type: 'page' },
      layer('screen', 'frame', 0, 0, 1440, 900, {
        parent: 'main',
        fill: '#ffffff',
      }),
      text('title', 'Reserve seats', 16, 20, 272, 24),
      text('label', 'Seats', 16, 160, 70),
      text('count', '1', 180, 160, 28),
      text('hint', 'Up to 9 seats', 16, 202, 245, 14, '$warning'),
      layer('sub', 'rect', 116, 153, 46, 46, {
        fill: '#17284c',
        playAction: 'back',
      }),
      layer('add', 'rect', 210, 153, 46, 46, {
        fill: '#17284c',
        playAction: 'back',
      }),
      text('dec', '−', 116, 160, 46, 16, '#ffffff'),
      text('inc', '+', 210, 160, 46, 16, '#ffffff'),
      layer('graphic', 'path', 16, 75, 270, 70, {
        path: 'M0 0 Q50 -50 100 40',
        viewBox: '0 0 100 60',
        fill: 'none',
        stroke: '#0c435b',
        strokeWidth: 2,
      }),
    ],
  }
}
function analyze(d) {
  return craft.analyze(E.layout(d), 'screen').findings
}
test('a neighboring illustration cannot supply a distant stepper label', () => {
  const d = fixture()
  const label = d.nodes.find((n) => n.id === 'label')
  for (const n of d.nodes) {
    if (['sub', 'add', 'dec', 'inc', 'count'].includes(n.id)) n.x += 600
    if (['sub', 'add'].includes(n.id)) n.fill = '#ffffff'
  }
  assert.ok(
    analyze(d).some(
      (f) => f.code === 'control-group' && f.layers[0] === 'label',
    ),
  )
  d.nodes.push({
    type: 'group',
    id: 'art',
    name: 'Product label',
    parent: 'screen',
    x: 0,
    y: 0,
    w: 350,
    h: 330,
  })
  label.parent = 'art'
  assert.ok(!analyze(d).some((f) => f.code === 'control-group'))
})
test('coinciding visual risks are actionable, a single choice or intentional whitespace is not a veto', () => {
  const d = fixture()
  const original = analyze(d)
  assert.equal(craft.needsRevision(original), true)
  assert.deepEqual(original.find((f) => f.code === 'status-cue').layers, [
    'hint',
  ])
  assert.match(original.find((f) => f.code === 'vector-crop').evidence, /top/)
  assert.ok(original.find((f) => f.code === 'vertical-balance'))
  const hint = d.nodes.find((n) => n.id === 'hint')
  hint.text = 'Limit reached'
  d.nodes.find((n) => n.id === 'graphic').path = 'M0 0 Q50 80 100 0'
  const after = analyze(d)
  assert.deepEqual(
    after.map((f) => f.code),
    ['control-group', 'vertical-balance'],
  )
  assert.equal(craft.needsRevision(after), false)
  assert.deepEqual(
    craft.changes(
      [{ width: 1440, findings: original }],
      [{ width: 1440, findings: after }],
    )[0].cleared,
    ['status-cue', 'vector-crop'],
  )
  d.nodes.find((n) => n.id === 'add').hidden = true
  assert.deepEqual(
    analyze(d).map((f) => f.code),
    ['vertical-balance'],
  )
})
test('resolved instance evidence identifies the outer use without leaking raw layers in measurements', () => {
  const d = fixture()
  for (const n of d.nodes) if (n.parent === 'screen') n.parent = 'master'
  d.nodes.push(
    {
      id: 'master',
      name: 'Seats control',
      type: 'component',
      parent: 'main',
      x: 0,
      y: 0,
      w: 280,
      h: 250,
    },
    {
      id: 'use',
      name: 'Use',
      type: 'instance',
      parent: 'screen',
      ref: 'master',
      x: 20,
      y: 20,
      w: 280,
      h: 250,
    },
  )
  const r = craft.analyze(E.layout(d), 'screen')
  assert.deepEqual(r.findings.find((f) => f.code === 'status-cue').layers, [
    { instance: 'use', id: 'hint' },
  ])
  assert.doesNotMatch(JSON.stringify(r.measurement), /Up to 9/)
})
test('a configured comparison uses anonymous pairs and validates the preference', async (t) => {
  const answer = {
    reviews: [1, 2].map(() => ({ verdict: 'pass', findings: ['Legible.'] })),
    preferred: 2,
  }
  const config = {
    FORMA_CRITIC_URL: 'http://127.0.0.1:1234',
    FORMA_CRITIC_MODEL: 'mock',
  }
  const seen = []
  t.mock.method(global, 'fetch', async (url, opts) => {
    const payload = JSON.parse(opts.body)
    assert.equal(
      payload.messages[1].content.filter((p) => p.type === 'image_url').length,
      4,
    )
    assert.doesNotMatch(
      JSON.stringify(payload),
      /draft id|previous version|after version/i,
    )
    seen.push(
      payload.messages[1].content
        .filter((v) => v.type === 'image_url')
        .map((v) =>
          Buffer.from(v.image_url.url.split(',')[1], 'base64').toString(),
        ),
    )
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(answer) } }],
      }),
    }
  })
  const pair = [Buffer.from('one phone'), Buffer.from('one wide')]
  const other = [Buffer.from('two phone'), Buffer.from('two wide')]
  const call = () => vision([pair, other], 'Pick seats', config, true)
  const biased = await call()
  assert.deepEqual(seen, [
    ['one phone', 'one wide', 'two phone', 'two wide'],
    ['two phone', 'two wide', 'one phone', 'one wide'],
  ])
  assert.ok(
    biased.every(
      (r) =>
        r.verdict === 'revise' &&
        r.inconsistent &&
        r.preference === 'inconsistent',
    ),
  )
  assert.deepEqual(biased[0].disagreements, ['preference'])
  assert.deepEqual(
    biased[0].orders.map((o) => o.preference),
    ['weaker', 'preferred'],
  )
  answer.preferred = 'tie'
  assert.ok((await call()).every((r) => r.preference === 'tie'))
  delete answer.preferred
  await assert.rejects(call(), /preference/)
  answer.preferred = 3
  await assert.rejects(call(), /preference/)
  await assert.rejects(
    vision([pair], '', { ...config, FORMA_CRITIC_URL: 'http://example.org' }),
    /HTTPS/,
  )
})
test('refine reports paired renders and changes, refuses churn and a tie, and commits only a passing improvement', async () => {
  const doc = fixture()
  const edits = []
  let prefer = 'preferred'
  const visual = createVisual({
    conceptReviewer: async ([[first]]) => ({
      choice: PNG.sync.read(first).data[4 * 20] === 255 ? 'first' : 'second',
      reason: 'The narrower inset leaves more room for the title.',
    }),
    api: async (_, body) => {
      if (body) edits.push(body)
      return doc
    },
    render: async (d) => {
      const p = new PNG({ width: 50, height: 30 })
      const k = d.nodes.find((n) => n.id === 'title').x
      for (let i = 0; i < 1500; i++)
        p.data.set([i % 50 < k ? 10 : 255, 50, 100, 255], 4 * i)
      return PNG.sync.write(p)
    },
    review: async (groups, goal, config, comparison) => {
      if (prefer === 'offline') throw Error('outage')
      assert.equal(groups.length, 2)
      const distance = groups.map(
        ([buf]) =>
          PNG.sync.read(buf).data.filter((v, i) => i % 4 === 0 && v === 10)
            .length,
      )
      return groups.map((_, i) => ({
        verdict: 'pass',
        findings: ['Review'],
        ...(comparison
          ? {
              preference:
                prefer === 'tie'
                  ? 'tie'
                  : prefer === 'last'
                    ? i === 1
                      ? 'preferred'
                      : 'weaker'
                    : distance[i] === Math.max(...distance)
                      ? 'preferred'
                      : 'weaker',
            }
          : {}),
      }))
    },
  })
  const args = { revision: 1, frame: 'screen', goal: 'Change seats' }
  const before = await visual.run({ ...args, action: 'start' })
  assert.equal(before.before[1].needsRevision, true)
  const set = (id, props) => ({ op: 'set', id, props })
  const move = (x) => set('title', { x })
  const d = {
    name: 'Plan',
    composition: 'Small',
    typography: 'Large',
    imagery: 'Line',
    ops: [],
  }
  const read = (res) => JSON.parse(res.content[0].text).candidates[0]
  await assert.rejects(
    visual.run({
      ...args,
      action: 'directions',
      directions: [d, { ...d, ops: [move(32)] }],
    }),
    /too similar/,
  )
  const first = await visual.run({
    ...args,
    action: 'directions',
    directions: [
      d,
      { ...d, ops: [move(32), set('title', { size: 34, h: 80 })] },
    ],
  })
  assert.equal(read(first).verdict, 'revise')
  assert.equal(read(first).vision.preference, 'weaker')
  assert.equal(read(first).vision.inconsistent, false)
  const base = {
    revision: 1,
    id: 'A',
    reason: 'Keep the seat adjustment clear',
  }
  const commit = () => visual.run({ ...base, action: 'commit' })
  const refine = (...ops) => visual.run({ ...base, action: 'refine', ops })
  await assert.rejects(refine(move(20)), /visual select/)
  await visual.run({
    ...base,
    action: 'select',
    objections: [
      {
        id: 'A',
        width: 390,
        layer: 'hint',
        reason:
          'The red hint reads as an error before anyone has touched the stepper.',
      },
      {
        id: 'B',
        width: 1440,
        layer: 'title',
        reason:
          'The taller heading competes with the graphic. Move the title away from the artwork.',
      },
    ],
  })
  const churn = await refine(move(20))
  assert.equal(read(churn).verdict, 'revise')
  await assert.rejects(commit(), /blockers/)
  await assert.rejects(refine(move(16)), /repeats/)
  prefer = 'tie'
  const r = await refine(
    move(23),
    set('hint', { fill: '#17284c' }),
    set('graphic', { viewBox: '0 -40 100 100' }),
  )
  assert.equal(r.content.filter((x) => x.type === 'image').length, 4)
  assert.ok(read(r).changes[0].cleared.includes('status-cue'))
  await assert.rejects(commit(), /blockers/)
  assert.equal(edits.length, 0)
  prefer = 'last'
  const conflict = read(await refine(move(27)))
  assert.equal(conflict.vision.inconsistent, true)
  assert.equal(conflict.verdict, 'revise')
  await assert.rejects(commit(), /blockers/)
  prefer = 'offline'
  assert.equal(read(await refine(move(30))).vision.verdict, 'unavailable')
  await assert.rejects(commit(), /blockers/)
  prefer = 'preferred'
  const result = read(await refine())
  assert.equal(result.verdict, 'pass', JSON.stringify(result.views))
  await commit()
  assert.equal(edits.length, 1)
})
