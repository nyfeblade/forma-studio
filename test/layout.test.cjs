const test = require('node:test')
const assert = require('node:assert/strict')
const E = require('../engine')
const L = require('../libraries.cjs')
const P = require('../proposals.cjs')
const design = (...nodes) =>
  E.validate({
    revision: 1,
    nodes: [
      { id: 'page', type: 'page' },
      ...nodes.map((n) => ({
        type: 'rect',
        parent: 'frame',
        x: 0,
        y: 0,
        w: 100,
        h: 50,
        ...n,
      })),
    ],
  })
const frame = { id: 'frame', type: 'frame', parent: 'page', w: 400, h: 300 }
const get = (d, width, height) =>
  E.layout(d, { frame: 'frame', width, height }).map
test('wrapped, weighted fill redistributes surplus when min and max limits bind', () => {
  const d = design(
    {
      ...frame,
      layout: 'row',
      heightMode: 'hug',
      wrap: true,
      pad: 10,
      gap: 10,
      rowGap: 20,
      alignItems: 'center',
    },
    ...['a', 'b', 'c'].map((id, i) => ({
      id,
      widthMode: 'fill',
      minW: 90,
      maxW: i === 0 ? 100 : null,
      grow: i + 1,
    })),
  )
  const x = get(d, 690)
  assert.equal(x.get('a').w, 100)
  assert.equal(x.get('b').w, 220)
  assert.equal(x.get('c').w, 330)
  const y = get(d, 240)
  assert.equal(y.get('c').y, 80)
  assert.equal(y.get('frame').h, 140)
  assert.equal(y.get('b').x, 110)
  assert.equal(d.nodes[1].w, 400)
  assert.throws(
    () => E.apply(d, [{ op: 'set', id: 'b', props: { minW: 300, maxW: 200 } }]),
    /min\/max/,
  )
})
test('free and absolute children keep pins, scale and stretch after a committed resize', () => {
  const d = design(
    frame,
    {
      id: 'right',
      x: 290,
      y: 240,
      constraintX: 'right',
      constraintY: 'bottom',
    },
    {
      id: 'center',
      x: 150,
      y: 125,
      constraintX: 'center',
      constraintY: 'center',
    },
    {
      id: 'stretch',
      x: 10,
      y: 12,
      w: 380,
      constraintX: 'stretch',
      constraintY: 'scale',
    },
  )
  const m = get(d, 600, 600)
  assert.equal(m.get('right').x, 490)
  assert.equal(m.get('right').y, 540)
  assert.equal(m.get('center').x, 250)
  assert.equal(m.get('center').y, 275)
  assert.equal(m.get('stretch').w, 580)
  assert.equal(m.get('stretch').h, 100)
  assert.equal(m.get('stretch').y, 24)
  const next = E.apply(d, [
    { op: 'set', id: 'frame', props: { w: 600, h: 600 } },
  ])
  assert.deepEqual([...E.layout(next).map.values()], [...m.values()])
  const row = design(
    { ...frame, layout: 'row', heightMode: 'hug', padTop: 6, padBottom: 8 },
    { id: 'a', h: 16 },
    { id: 'b', absolute: true, constraintX: 'right', x: 300 },
  )
  assert.equal(get(row, 300).get('b').x, 200)
  assert.equal(get(row, 300).get('frame').h, 30)
})
test('long copy increases nested hug height and hidden children do not affect layout', () => {
  const d = design(
    { ...frame, layout: 'column', heightMode: 'hug', pad: 12 },
    {
      id: 'group',
      type: 'group',
      layout: 'column',
      widthMode: 'fill',
      heightMode: 'hug',
      gap: 20,
    },
    {
      parent: 'group',
      id: 'label',
      type: 'text',
      text: 'This is one much longer translated sentence that wraps',
      size: 16,
      widthMode: 'fill',
      heightMode: 'hug',
    },
    {
      id: 'hide',
      parent: 'group',
      breakpoints: [{ maxWidth: 320, set: { hidden: true } }],
    },
  )
  const m = get(d, 164)
  assert.equal(m.get('frame').h, m.get('label').h + 24)
  assert.ok(m.get('label').h > get(d, 640).get('label').h)
  assert.throws(
    () =>
      E.apply(d, [
        {
          op: 'set',
          id: 'label',
          props: { breakpoints: [{ minWidth: 2, set: { parent: 'page' } }] },
        },
      ]),
    /breakpoint field/,
  )
})
test('variants keep overrides across slots and nested swaps and after a package round trip', () => {
  const d = design(
    frame,
    { id: 'badge', type: 'component', parent: 'page' },
    { id: 'label', type: 'text', text: 'Basic', parent: 'badge', slot: 'name' },
    {
      id: 'pro',
      type: 'component',
      parent: 'page',
      responsive: true,
      layout: 'row',
    },
    {
      id: 'title',
      type: 'text',
      text: 'Pro',
      parent: 'pro',
      slot: 'name',
      widthMode: 'fill',
    },
    { id: 'card', type: 'component', parent: 'page' },
    {
      id: 'nested',
      type: 'instance',
      ref: 'badge',
      parent: 'card',
      variants: { active: 'pro' },
      variantKey: 'state',
      overrides: { label: 'Sam' },
    },
    { id: 'test', type: 'instance', ref: 'card', swaps: { nested: 'pro' } },
  )
  assert.match(E.svg(d, 'frame'), />Sam</)
  assert.throws(
    () =>
      E.apply(d, [
        { op: 'set', id: 'test', props: { swaps: { nested: 'card' } } },
      ]),
    /Circular component/,
  )
  const bundle = L.pack(d, { name: 'kit', componentIds: ['card'] })
  const portable = E.apply(
    { nodes: [{ id: 'p', type: 'page' }] },
    L.install(bundle, 'ui'),
  )
  const prepared = E.layout(portable)
  prepared.state = new Map([['state', 'active']])
  assert.match(E.svg(portable, 'ui_card', {}, true, prepared), />Sam</)
  assert.equal(prepared.map.get('ui_nested').variants.active, 'ui_pro')
  assert.throws(
    () =>
      E.apply(d, [
        { op: 'set', id: 'nested', props: { variants: { recursive: 'card' } } },
      ]),
    /Circular component/,
  )
})
test('mixed styles preserve escaped copy and weights in SVG and HTML', () => {
  const d = design(frame, {
    id: 'copy',
    type: 'text',
    text: 'A < B',
    runs: [{ from: 2, to: 5, weight: 835, fill: '#224433', underline: true }],
  })
  for (const output of [
    E.svg(d, 'frame'),
    require('../web-export.cjs').frameHTML(d, 'frame', {}),
  ]) {
    assert.match(output, /font-weight:835/)
    assert.match(output, /&lt; B/)
  }
})
test('vector operations keep source layers and edit handles in viewBox units', () => {
  const d = design(
    frame,
    { id: 'a', fill: '#336688' },
    { id: 'b', type: 'ellipse', x: 55 },
  )
  for (const mode of ['union', 'subtract', 'intersect', 'exclude']) {
    const combined = E.apply(d, [
      { op: 'boolean', id: 'result', ids: ['a', 'b'], mode },
    ])
    assert.equal(combined.nodes[2].hidden, true)
    const n = combined.nodes.at(-1)
    assert.ok(n.path && n.w > 0)
    assert.notEqual(
      E.apply(combined, [
        { op: 'point', id: 'result', part: 'handleIn', index: 0, x: 8, y: 12 },
      ]).nodes.at(-1).path,
      n.path,
    )
  }
  assert.equal(d.nodes[2].hidden, undefined)
})
test('conflicts block acceptance, shared master impact includes all uses, private evidence never exports', () => {
  const d = design(
    frame,
    { id: 'master', type: 'component', parent: 'page' },
    { id: 'one', type: 'instance', ref: 'master' },
    { id: 'two', type: 'instance', ref: 'master' },
  )
  const { next, proposal } = P.request(
    d,
    {
      action: 'create',
      revision: 1,
      goal: 'Improve contrast',
      reason: 'Private evidence',
      frames: ['frame'],
      criteria: ['Read text'],
      ops: [{ op: 'set', id: 'master', props: { fill: '#fafafa' } }],
    },
    'Author',
  )
  assert.deepEqual(proposal.impact.instances, ['one', 'two'])
  assert.doesNotMatch(JSON.stringify(E.exportDesign(next)), /Private evidence/)
  const altered = E.apply(next, [
    { op: 'set', id: 'master', props: { fill: '#000000' } },
  ])
  assert.throws(
    () =>
      P.request(
        altered,
        { action: 'accept', id: proposal.id, revision: 1 },
        'Reviewer',
      ),
    /Another edit/,
  )
})
test('responsive grid spans reserve rows, redistribute tracks and collapse to a single column', () => {
  const d = design(
    {
      ...frame,
      layout: 'grid',
      heightMode: 'hug',
      minColumnWidth: 120,
      gap: 10,
    },
    {
      id: 'lead',
      columnSpan: 2,
      rowSpan: 2,
      heightMode: 'fill',
      widthMode: 'fill',
    },
    { id: 'top', widthMode: 'fill' },
    { id: 'bottom', widthMode: 'fill' },
    { id: 'last', widthMode: 'fill' },
  )
  const wide = get(d, 410),
    narrow = get(d, 230)
  assert.equal(wide.get('lead').w, 270)
  assert.equal(wide.get('lead').h, 110)
  assert.equal(wide.get('top').x, 280)
  assert.equal(wide.get('bottom').y, 60)
  assert.equal(wide.get('last').y, 120)
  assert.equal(narrow.get('top').x, 0)
  assert.equal(narrow.get('last').w, 230)
})

test('measure locates overflow inside a responsive instance even if its own bounds fit', () => {
  const d = design(
    frame,
    {
      id: 'label',
      type: 'component',
      parent: 'page',
      x: 930,
      w: 200,
      h: 100,
      responsive: true,
    },
    {
      id: 'seal',
      type: 'ellipse',
      parent: 'label',
      x: 10,
      y: 10,
      w: 30,
      h: 30,
      breakpoints: [{ minWidth: 360, set: { y: 90 } }],
    },
    {
      id: 'product',
      type: 'instance',
      ref: 'label',
      x: 20,
      y: 20,
      w: 360,
      h: 100,
      constraintX: 'stretch',
    },
    { id: 'other', type: 'instance', ref: 'label', y: 140, w: 200, h: 100 },
  )
  const before = JSON.stringify(d)
  const read = (width) =>
    E.measure(E.layout(d, { frame: 'frame', width }), 'frame')
  assert.deepEqual(read(399).overflow, [])
  const tablet = read(768)
  assert.deepEqual(tablet.overflow, [
    { id: 'seal', instance: 'product', parent: 'label', axis: 'y' },
  ])
  assert.deepEqual(
    tablet.bounds
      .filter((n) => n.id === 'seal')
      .map((n) => [n.instance, n.x, n.y]),
    [
      ['product', 30, 110],
      ['other', 10, 150],
    ],
  )
  assert.equal(JSON.stringify(d), before)
})

test('measure uses active variants, nested scaling, overrides and the outer instance ID', () => {
  const d = design(
    frame,
    { id: 'blank', type: 'component', parent: 'page' },
    { id: 'card', type: 'component', parent: 'page', x: 800, w: 100, h: 50 },
    { id: 'badge', type: 'component', parent: 'page', x: 600, w: 50, h: 25 },
    {
      id: 'nested',
      type: 'instance',
      ref: 'badge',
      parent: 'card',
      x: 10,
      y: 8,
      w: 25,
      h: 25,
    },
    {
      id: 'label',
      type: 'text',
      parent: 'badge',
      x: 4,
      y: 3,
      w: 32,
      h: 18,
      size: 12,
      text: '12',
    },
    {
      id: 'outer',
      type: 'instance',
      x: 30,
      y: 50,
      w: 200,
      h: 100,
      ref: 'blank',
      variants: { active: 'card' },
      variantKey: 'mode',
      overrides: { label: 'an intentionally long replacement' },
    },
  )
  const prepared = E.layout(d)
  assert.ok(!E.measure(prepared, 'frame').bounds.some((n) => n.id === 'label'))
  const visible = E.measure(
    { ...prepared, state: new Map([['mode', 'active']]) },
    'frame',
  )
  assert.deepEqual(
    visible.bounds.find((n) => n.id === 'label'),
    { id: 'label', instance: 'outer', x: 54, y: 72, w: 32, h: 36 },
  )
  assert.ok(
    visible.overflow.some(
      (n) => n.instance === 'outer' && n.id === 'label' && n.reason === 'text',
    ),
  )
})
