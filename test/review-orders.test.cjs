const assert = require('node:assert/strict')
const test = require('node:test')
const { orderCheck, reviewOrders } = require('../review-orders.cjs')
const { createVisual } = require('../visual.cjs')

test('reverse votes are resolved by design, including ties and abstentions', () => {
  for (const [x, y, outcome, winner] of [
    [1, 2, 'winner', 1],
    [2, 1, 'winner', 2],
    [1, 1, 'inconsistent', null],
    [2, 2, 'inconsistent', null],
    ['tie', 'tie', 'tie', null],
    ['tie', 1, 'inconsistent', null],
    [2, 'tie', 'inconsistent', null],
  ]) {
    const r = orderCheck(x, y)
    assert.equal(r.outcome, outcome)
    assert.equal(r.winner, winner)
    assert.equal(r.inconsistent, outcome === 'inconsistent')
  }
  assert.throws(() => orderCheck(0, 2))
  assert.throws(() => orderCheck(1, 3))
  assert.equal(orderCheck(3, 1, 3).winner, 3)
})
const grade = (preference, verdict = 'pass') => ({
  preference,
  verdict,
  findings: ['Evidence'],
})
const preferred = grade('preferred'),
  weaker = grade('weaker'),
  tie = grade('tie')
test('consistent preference does not override conflicting verdicts or unavailable peers', async () => {
  const pair = ['X', 'Y']
  const run = (forward, back) =>
    reviewOrders(pair, async ([id]) => (id === 'X' ? forward : back), true)
  const stable = await run([preferred, weaker], [weaker, preferred])
  assert.deepEqual(
    stable.map((r) => r.preference),
    ['preferred', 'weaker'],
  )
  assert.deepEqual(
    stable[0].orders.map((o) => o.position),
    [1, 2],
  )
  assert.equal(stable[0].verdict, 'pass')
  const conflict = await run(
    [preferred, weaker],
    [grade('weaker', 'revise'), preferred],
  )
  assert.deepEqual(conflict[0].disagreements, ['other-verdict'])
  assert.deepEqual(conflict[1].disagreements, ['verdict'])
  assert.ok(conflict.every((r) => r.verdict === 'revise' && r.inconsistent))
  const mixed = await run([tie, tie], [preferred, weaker])
  assert.ok(mixed.every((r) => r.inconsistent))
  for (const bad of [
    null,
    [],
    [weaker],
    [preferred, preferred],
    [tie, preferred],
    [{}, {}],
  ]) {
    await assert.rejects(run([preferred, weaker], bad))
  }
  await assert.rejects(
    reviewOrders(
      pair,
      async ([id]) => {
        if (id === 'Y') throw Error('timeout')
        return [preferred, weaker]
      },
      true,
    ),
    /timeout/,
  )
  assert.equal(await run(null, null), null)
})
test('direction reviews map evidence by candidate, and a solo critique only calls once', async () => {
  const calls = []
  const results = await reviewOrders(
    ['X', 'Y', 'Z'],
    async (ids) => {
      calls.push(ids.join(''))
      return ids.map((id, i) => ({
        verdict: i === 0 ? 'revise' : 'pass',
        findings: [id],
      }))
    },
    false,
  )
  assert.deepEqual(calls, ['XYZ', 'ZYX'])
  assert.deepEqual(
    results.map((r) => r.inconsistent),
    [true, false, true],
  )
  assert.deepEqual(
    results.map((r) => r.orders.map((o) => o.findings[0])),
    [
      ['X', 'X'],
      ['Y', 'Y'],
      ['Z', 'Z'],
    ],
  )
  let count = 0
  await reviewOrders(
    ['single'],
    async () => {
      count++
      return [tie]
    },
    false,
  )
  assert.equal(count, 1)
})
function session(review) {
  const doc = {
    revision: 2,
    nodes: ['one', 'two'].map((id) => ({ type: 'frame', id })),
  }
  const api = async (_, body) => {
    assert.equal(body, undefined)
    return doc
  }
  return {
    doc,
    ...createVisual({ api, render: async (_, id) => Buffer.from(id), review }),
  }
}
const begin = { action: 'blind', frame: 'one', compareTo: 'two' }
const vote = (id, choice) => ({
  action: 'reveal',
  id,
  choice,
  reason: 'Clearer reading order',
})
const read = (r) => JSON.parse(r.content[0].text)
test('manual blind trials use fresh ids, never reveal early, swap the actual pixels and flag position voting', async () => {
  const s = session(async () => {
    throw Error('must not transmit')
  })
  for (const [a, b, outcome] of [
    ['A', 'A', 'inconsistent'],
    ['B', 'tie', 'inconsistent'],
    ['A', 'B', 'winner'],
    ['B', 'A', 'winner'],
    ['tie', 'tie', 'tie'],
  ]) {
    const first = await s.run(begin)
    const id = read(first).id
    const second = await s.run(vote(id, a))
    assert.notEqual(id, read(second).id)
    for (const r of [first, second]) {
      const value = read(r)
      assert.equal(value.pending, true)
      for (const field of [
        'design',
        'frame',
        'source',
        'choice',
        'reason',
        'votes',
      ])
        assert.equal(value[field], undefined)
    }
    const images = (r) =>
      r.content.filter((x) => x.type === 'image').map((x) => x.data)
    assert.deepEqual(images(first).reverse(), images(second))
    await assert.rejects(s.run(vote(id, a)), /current blind/)
    const result = await s.run(vote(read(second).id, b))
    assert.equal(result.outcome, outcome)
    assert.equal(result.won, outcome === 'winner' ? a === result.design : null)
    assert.equal(result.inconsistent, outcome === 'inconsistent')
    assert.equal(result.images, undefined)
    await assert.rejects(s.run(vote(read(second).id, b)), /current blind/)
  }
  const roundTwo = read(await s.run(vote(read(await s.run(begin)).id, 'B')))
  s.doc.revision++
  await assert.rejects(s.run(vote(roundTwo.id, 'A')), /current blind/)
})
test('independent blind comparisons keep identity out of both requests, refuse reference uploads and never guess a winner on failure', async () => {
  const opts = { ...begin, independent: true, goal: 'Compare' }
  const calls = []
  const s = session(async (groups, goal) => {
    calls.push(groups.map(([buf]) => buf.toString()))
    assert.equal(goal, 'Compare')
    return groups.map(([buf]) =>
      buf.toString() === 'one' ? preferred : weaker,
    )
  })
  await assert.rejects(
    s.run({ ...opts, compareTo: undefined, reference: 'r' }),
    /two board frames/,
  )
  assert.equal(calls.length, 0)
  const result = await s.run(opts)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].slice().reverse(), calls[1])
  assert.equal(result.won, true)
  assert.equal(result.choice, result.design)
  const biased = await session(async () => [weaker, preferred]).run(opts)
  assert.equal(biased.inconsistent, true)
  assert.equal(biased.won, null)
  await assert.rejects(session(async () => null).run(opts), /Configure/)
  await assert.rejects(
    session(async () => {
      throw Error('private details')
    }).run(opts),
    /Both orders/,
  )
})
