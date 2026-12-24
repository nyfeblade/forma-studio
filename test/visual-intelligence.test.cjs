const test = require('node:test'),
  assert = require('node:assert/strict')
const intelligence = require('../visual-intelligence.cjs')
const attention = require('../visual-attention.js')
const E = require('../engine.js')
const craft = require('../craft.cjs')
const box = { x: 0, y: 0, w: 96, h: 96 }
const buffer = () => new Uint8Array(96 * 96 * 4).fill(255)
const square = (data, x, y, w, h) => {
  for (let i = x; i < x + w; i++)
    for (let j = y; j < y + h; j++)
      data.set([36, 22, 14, 255], 4 * (j * 96 + i))
}
test('visual study identifies separation, avoids double-counting nested contrast and abstains on blank pixels', () => {
  const source = buffer(),
    design = buffer()
  assert.equal(attention.sample(source, 96, box).state, 'insufficient')
  square(source, 4, 4, 28, 23)
  square(source, 4, 69, 29, 20)
  square(design, 65, 68, 26, 25)
  const layer = { type: 'rect', x: 64, y: 66, w: 29, h: 29 }
  const result = attention.study(source, design, 96, box, [
    { id: 'paper', ...layer },
    { id: 'edge', ...layer },
  ])
  assert.equal(result.design.location, 'lower right')
  assert.equal(result.design.sequence.length, 1)
  assert.equal(result.design.sequence[0].relative, 100)
  assert.ok(
    result.source.pauses.some((p) => p.axis === 'height' && p.span >= 25),
  )
  assert.ok(result.transfer.some((t) => t.principle === 'Vertical rhythm'))
  assert.equal(
    attention.sample(source, 96, { x: 4, y: 4, w: 18, h: 18 }).state,
    'insufficient',
  )
})
const make = () => ({
  name: 'Bookings',
  revision: 5,
  nodes: [
    { id: 'page', name: 'Page', type: 'page' },
    {
      id: 'card',
      name: 'Event',
      parent: 'page',
      type: 'frame',
      x: 0,
      y: 0,
      w: 390,
      h: 844,
      fill: '#ffffff',
    },
    ...['headline', 'date', 'venue', 'door', 'tier', 'price'].map((id, i) => ({
      id,
      name: id,
      text: id,
      type: 'text',
      size: 16,
      weight: 400,
      fill: '#101010',
      parent: 'card',
      x: 12,
      y: [22, 72, 122, 177, 222, 272][i],
      w: 200,
      h: 23,
    })),
  ],
})
const view = (doc, width = 390) => {
  const p = E.layout(doc, { frame: 'card', width, height: 844 })
  const { layers, findings } = craft.analyze(p, 'card')
  const read = intelligence.analyze(p, 'card', layers, findings, null, {
    subject: 'headline',
  })
  return { read, findings, width, blockers: [] }
}
test('title and baseline repairs are native, independent of unrelated breakpoint properties, bounded by pins, bindings, locks and preserve', () => {
  const doc = make(),
    title = doc.nodes[2]
  const v = view(doc)
  const plans = () =>
    intelligence.plans(doc, 'card', { views: [v] }, { subject: 'headline' }, [
      'door',
    ]).variants
  assert.ok(
    v.findings.some((f) => f.code === 'baseline-rhythm' && f.adjustY === -5),
  )
  assert.equal(intelligence.review([v]).status, 'revise')
  const combined = intelligence.plans(doc, 'card', { views: [v] }).variants[0]
  assert.ok(combined.ops.find((op) => op.id === 'door' && op.props.y === 172))
  title.breakpoints = [{ minWidth: 740, set: { x: 15 } }]
  assert.ok(
    plans()[0].ops.every((op) => op.id === 'headline' && op.props.size > 16),
  )
  title.breakpoints[0].set = { size: 25, weight: 700 }
  assert.equal(plans().length, 0)
  delete title.breakpoints
  for (const protect of [
    { bindings: { size: 'body' } },
    { locked: true },
    { runs: [{ from: 0, to: 1, weight: 500 }] },
  ]) {
    Object.assign(title, protect)
    assert.equal(plans().length, 0)
    delete title[Object.keys(protect)[0]]
  }
  doc.preferences = [
    {
      frame: 'card',
      aspect: 'Type scale',
      stance: 'like',
      feedback: 'Keep the narrow size range',
    },
  ]
  assert.equal(plans().length, 0)
})
test('a deliberate exception is explicit and local, removing a control or moving a problem to another width cannot count as a gain', () => {
  const doc = make(),
    before = view(doc),
    same = view(doc)
  const exception = { id: 'baseline-rhythm@door', reason: 'Group change' }
  intelligence.qualify(same.findings, [exception])
  assert.ok(same.findings.find((f) => f.exception === exception.reason))
  assert.deepEqual(
    intelligence.diagnose([same]).map((f) => f.code),
    ['flat-type'],
  )
  assert.equal(
    before.findings.some((f) => f.exception),
    false,
  )
  const cleared = { ...before, findings: [] }
  assert.equal(
    intelligence.progression([before], [cleared]).status,
    'measured-gain',
  )
  assert.equal(intelligence.progression([before], [before]).status, 'unproven')
  assert.equal(
    intelligence.progression([before], [cleared, { ...before, width: 1440 }])
      .status,
    'regression',
  )
  before.read.controls = 1
  const change = intelligence.progression(
    [before],
    [{ ...cleared, read: { ...before.read, subject: undefined, controls: 0 } }],
  )
  assert.equal(change.status, 'regression')
  assert.equal(change.lost.length, 2)
  const missing = { ...cleared, read: { ...before.read, textCount: 1 } }
  assert.equal(
    intelligence.progression([before], [missing]).status,
    'regression',
  )
})
test('preserve guards against reflow of untouched descendants and new text overlaps across widths', () => {
  const doc = make()
  const risks = () => [
    ...intelligence.hazards(doc, 'card', new Set(['headline']), ['date']),
  ]
  const prev = risks()
  doc.nodes[2].h = 82
  doc.nodes[3].y += 2
  const added = risks().filter((s) => !prev.includes(s))
  assert.ok(added.some((s) => s.includes('overlap/date')))
  assert.equal(added.filter((s) => s.includes('protected geometry')).length, 4)
})
test('an equal peer row and button glyph do not create a false caption or alignment defect', () => {
  const doc = make()
  const [, , title, date, venue, door] = doc.nodes
  title.size = 38
  date.y = 94
  venue.y = 119
  venue.size = 23
  venue.text = '+'
  door.align = 'center'
  door.x += 5
  assert.ok(
    !view(doc).findings.some((f) =>
      ['split-group', 'near-alignment'].includes(f.code),
    ),
  )
  venue.text = 'Evening session'
  assert.ok(view(doc).findings.some((f) => f.code === 'split-group'))
})
