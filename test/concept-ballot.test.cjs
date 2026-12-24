const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const ballot = require('../concept-ballot.cjs')
const item = (id, content = id) => ({
  id,
  name: 'Private title ' + id,
  ops: ['secret operation'],
  images: ['phone', 'desktop'].map((s) => Buffer.from(s + content)),
})
const reason = 'The second column makes the next action clear.'
const fresh = (ids = 'AB', cache = new Map()) =>
  ballot.begin(
    [...ids].map((id) => item(id)),
    4,
    cache,
  )
function resolve(b, choose) {
  while (ballot.pending(b)) {
    const shown = ballot.present(b).content
    const { id, revision } = JSON.parse(shown[0].text)
    const [first, second] = [2, 5].map((i) =>
      Buffer.from(shown[i].data, 'base64').toString().at(-1),
    )
    ballot.vote(b, { id, revision, choice: choose(first, second), reason })
  }
  return ballot.decision(b)
}
test('picking either position twice fails, a tie is distinct from a rejection, and one dissent vetoes a win', () => {
  for (const choice of ['first', 'second', 'tie', 'neither']) {
    const report = resolve(fresh(), () => choice)
    const biased = ['first', 'second'].includes(choice)
    assert.equal(report.inconsistent, biased)
    assert.equal(report.winner, null)
    assert.equal(
      report.outcome,
      biased ? 'inconsistent' : choice === 'tie' ? 'tie' : 'rejected',
    )
    assert.deepEqual(
      report.pairs[0].votes[0].order,
      report.pairs[0].votes[1].order.toReversed(),
    )
  }
  let n = 0
  assert.equal(
    resolve(fresh(), () => (n++ ? 'tie' : 'first')).inconsistent,
    true,
  )
})
test('all three pairs need both orders, no plurality, cycle or first fallback', () => {
  let seen = 0
  const cycle = resolve(fresh('ABC'), (a, b) => {
    seen++
    return ['AB', 'BC', 'CA'].includes(a + b) ? 'first' : 'second'
  })
  assert.equal(seen, 6)
  assert.equal(cycle.winner, null)
  assert.equal(cycle.outcome, 'cycle')
  const result = resolve(fresh('ABC'), (a, b) =>
    a === 'C' ? 'first' : b === 'C' ? 'second' : 'neither',
  )
  assert.equal(result.winner, 'C')
  assert.equal(result.pairs.length, 3)
  assert.equal(
    resolve(fresh('ABC'), (a, b) =>
      a === 'C' ? 'first' : b === 'C' ? 'second' : 'first',
    ).winner,
    null,
  )
})
test('unchanged pixel pairs retain normalized votes after relabeling and adding a challenger', () => {
  const cache = new Map()
  const prefer = (a, b) => (a > b ? 'first' : 'second')
  assert.equal(resolve(fresh('AB', cache), prefer).winner, 'B')
  const reordered = ballot.begin(
    [item('A', 'B'), item('B', 'A'), item('C')],
    4,
    cache,
  )
  let seen = 0
  const result = resolve(reordered, (a, b) => {
    seen++
    return choose(a, b)
  })
  function choose(a, b) {
    return a === 'B' ? 'first' : b === 'B' ? 'second' : prefer(a, b)
  }
  assert.equal(seen, 4)
  assert.equal(result.winner, 'A')
  assert.deepEqual(
    result.pairs.find((p) => p.reused).votes.map((v) => v.normalized),
    ['A', 'A'],
  )
})
test('the configured critic gets a new request per order containing only the brief and anonymous renders', async (t) => {
  const requests = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    requests.push(body)
    const images = body.messages[1].content
      .filter((i) => i.type === 'image_url')
      .map((i) =>
        Buffer.from(i.image_url.url.split(',')[1], 'base64').toString(),
      )
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                choice: images[0] === 'phoneA' ? 'first' : 'second',
                reason,
              }),
            },
          },
        ],
      }),
    )
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => server.close())
  const opt = {
    FORMA_CONCEPT_CRITIC_URL: 'http://127.0.0.1:' + server.address().port,
    FORMA_CONCEPT_CRITIC_MODEL: 'fixture',
  }
  const set = fresh()
  await ballot.independent(set, 'Find a route', ballot.configured(opt))
  assert.equal(requests.length, 2)
  assert.equal(ballot.decision(set).winner, 'A')
  for (const data of requests) {
    assert.deepEqual(
      data.messages.map((m) => m.role),
      ['system', 'user'],
    )
    assert.equal(data.messages[1].content.length, 7)
    assert.doesNotMatch(
      JSON.stringify(data),
      /Private title|secret operation|The second column makes/,
    )
  }
  assert.equal(ballot.configured({}), null)
  for (const url of [
    'http://example.org',
    'https://user@example.org',
    'file:///local',
  ]) {
    await assert.rejects(
      ballot.configured({ ...opt, FORMA_CONCEPT_CRITIC_URL: url })([], 'task'),
      /Invalid/,
    )
  }
})
test('a conflicting release reviewer blocks even an otherwise stable selection', () => {
  const report = resolve(fresh(), (a) => (a === 'B' ? 'first' : 'second'))
  const workspace = {
    revision: 4,
    items: [item('A'), { ...item('B'), vision: { inconsistent: true } }],
    selection: { select: { id: 'B' } },
    originality: {},
  }
  ballot.applyDecision(workspace, report)
  assert.deepEqual(workspace.ballotResult.releaseConflicts, ['B'])
  assert.equal(workspace.ballotResult.winner, null)
  assert.equal(workspace.selection.select, undefined)
  assert.equal(workspace.originality.needsAlternative, true)
})
test('an invalid or ambiguous operator setting cannot run an arbitrary command or silently use local votes', async () => {
  const settings = { FORMA_CONCEPT_CRITIC_CODEX: 'relative' }
  await assert.rejects(ballot.configured(settings)([], 'test'), /absolute path/)
  await assert.rejects(
    ballot.configured({ ...settings, FORMA_CONCEPT_CRITIC_MODEL: 'test' })(
      [],
      'test',
    ),
    /only one/,
  )
})
