const test = require('node:test')
const assert = require('node:assert/strict')
const E = require('../engine')
const C = require('../creative.cjs')
function book() {
  const d = {
    name: 'Atlas',
    revision: 4,
    tokens: { navy: '#122431', orange: '#e17125' },
    nodes: [
      { type: 'page', name: 'Page', id: 'page' },
      {
        type: 'frame',
        id: 'book',
        parent: 'page',
        name: 'Library',
        x: 0,
        y: 0,
        w: 390,
        h: 844,
        fill: '#fffaef',
      },
      {
        type: 'frame',
        id: 'shelf',
        parent: 'page',
        name: 'Shelf',
        x: 440,
        y: 0,
        w: 390,
        h: 844,
        fill: '#fffaef',
      },
      {
        type: 'text',
        id: 'title',
        parent: 'book',
        name: 'Title',
        text: 'North Sea',
        x: 20,
        y: 45,
        w: 220,
        h: 36,
        size: 24,
        fill: '$navy',
      },
      {
        type: 'rect',
        id: 'open',
        parent: 'book',
        name: 'Read',
        x: 20,
        y: 640,
        w: 160,
        h: 48,
        link: 'shelf',
        fill: '$navy',
      },
    ],
    references: [
      {
        id: 'printSource',
        name: 'Book cover',
        notes: 'Deep ink and a small mark',
        frames: ['book'],
      },
      { id: 'other', name: 'Elsewhere', notes: 'Shelf', frames: ['shelf'] },
      { id: 'old', name: 'Removed', notes: 'Old', status: 'superseded' },
      { id: 'app', name: 'Product', notes: 'Live', role: 'app' },
    ],
  }
  return d
}
const args = {
  frame: 'book',
  id: 'sea',
  reference: 'printSource',
  art: {
    format: 'cover',
    ink: '$navy',
    paper: '#FFF9DF',
    accent: '$orange',
    title: 'North\nSea',
    mark: '7',
    kicker: 'PORTS',
    detail: 'SECOND EDITION',
    motif: 'orbit',
    type: 'italic',
  },
}
test('four art media expand into native components with fitted copy, an editable print and no reference data', () => {
  const d = book(),
    original = JSON.stringify(d)
  for (const [format, motif] of [
    ['cover', 'orbit'],
    ['pouch', 'contour'],
    ['carton', 'rays'],
    ['print', 'none'],
  ]) {
    const s = C.prepare(d, { ...args, art: { ...args.art, format, motif } })
    const proof = C.proof(d, s)
    assert.deepEqual(E.measure(E.layout(proof.doc), proof.id).overflow, [])
    assert.equal(s.nodes.filter((n) => n.type === 'component').length, 2)
    assert.equal(
      s.nodes.some((n) => ['image', 'html'].includes(n.type) || E.isControl(n)),
      false,
    )
    assert.equal(s.nodes.find((n) => n.id === 'sea_face_title1').text, 'Sea')
    assert.ok(!JSON.stringify(s.nodes).includes('printSource'))
    assert.equal(C.describe(s).placement.node.ref, s.id)
    assert.ok(
      proof.doc.nodes.filter((n) => n.type === 'instance' && n.ref === s.face)
        .length >= 2,
    )
  }
  assert.equal(JSON.stringify(d), original)
})
test('source scope, locks, type, palette and author choices constrain the artwork', () => {
  const d = book()
  for (const reference of ['app', 'old', 'other', 'nonexistent'])
    assert.throws(
      () => C.prepare(d, { ...args, reference }),
      /active inspiration/,
    )
  for (const bad of [
    { title: 'W'.repeat(63) },
    { title: 'one\ntwo\nthree' },
    { ink: '$missing' },
    { paper: '$navy' },
    { image: 'p.png' },
    { format: 'widget' },
  ])
    assert.throws(() => C.prepare(d, { ...args, art: { ...args.art, ...bad } }))
  for (const id of ['book', 'old', 'clip/path'])
    assert.throws(() => C.prepare(d, { ...args, id }))
  const s = C.prepare(d, args)
  assert.throws(() => C.prepare(d, args, [s]), /reserved/)
  const data = C.brief(d, 'book', d.references, [d.references[0]])
  assert.equal(data.example.art.format, 'cover')
  assert.deepEqual(data.anchors, { subject: 'title', actions: ['open'] })
  d.preferences = [
    { reference: 'printSource', stance: 'avoid', feedback: 'Skip cover' },
  ]
  assert.equal(
    C.brief(d, 'book', d.references, [d.references[0]]).example,
    undefined,
  )
  assert.equal(C.brief(d, 'book', [], []).example, undefined)
})
test('only referenced masters are expanded, and a compact face can later be mounted without duplicating it', () => {
  const d = book(),
    s = C.prepare(d, args),
    a = C.describe(s).placement
  const expand = (ops) => C.expand(ops, [s], 'book', d.revision)
  assert.deepEqual(expand([]), [])
  const thumb = expand([
    {
      op: 'add',
      node: { ...a.node, id: 'small', ref: s.face, w: 240, h: 180 },
    },
  ])
  assert.deepEqual(
    thumb.filter((o) => o.node.type === 'component').map((o) => o.node.id),
    ['sea_face'],
  )
  const both = expand([...thumb, a])
  assert.equal(both.filter((o) => o.node.type === 'component').length, 2)
  assert.equal(expand(both).length, both.length)
  assert.doesNotThrow(() => E.apply(d, both))
  assert.throws(() => C.expand([a], [s], 'shelf', 4), /fresh/)
  assert.throws(() => C.expand([a], [s], 'book', 5), /fresh/)
  assert.throws(
    () => expand([a, { op: 'add', node: { id: 'sea_face' } }]),
    /already defines/,
  )
  d.nodes[0].locked = true
  assert.throws(
    () => E.checkLocks(d, E.apply(d, both), { ops: both }),
    /locked/,
  )
})
