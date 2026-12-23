const test = require('node:test')
const assert = require('node:assert/strict')
const review = require('../comparison-review.js')
const w = 130,
  h = 150
const surface = () => new Uint8ClampedArray(4 * w * h).fill(255)
const paint = (image, x, y, width, height, red = 28, green = 26, blue = 90) => {
  for (let i = x; i < x + width; i++)
    for (let j = y; j < y + height; j++)
      image.set([red, green, blue, 255], (j * w + i) * 4)
}
const size = { width: w, height: h, offset: 0 }
const run = (frame, app, rest = {}, layers = [], proof) =>
  review.analyze(
    [app, frame],
    [{ ...size, ...rest }, size],
    w,
    h,
    { roles: ['app', 'frame'], layers },
    proof,
  )
test('app drift ignores noise and uncovered rows, and never treats an empty intersection as a match', () => {
  const f = surface(),
    a = surface(),
    proof = surface()
  paint(f, 1, 0, 80, 11)
  paint(f, 30, 130, 10, 20)
  paint(a, 0, 12, 2, 10, 231, 231, 231)
  const report = run(f, a, { offset: 11, height: 119 }, [], proof)
  assert.equal(report.implementation.changedPixels, 0)
  assert.equal(report.implementation.comparedPixels, 119 * w)
  assert.equal(proof[0], 204)
  assert.match(report.warnings.join(' '), /coverage/)
  assert.equal(run(f, a, { offset: h }).implementation.changedPct, null)
  paint(a, 15, 20, 8, 10)
  const d = run(f, a, { offset: 11, height: 119 }, [], proof).implementation
  assert.equal(d.changedPixels, 80)
  assert.deepEqual(
    [...proof.slice(4 * (20 * w + 15), 4 * (20 * w + 16))],
    [212, 22, 103, 255],
  )
  assert.equal(d.findings[0].code, 'hotspot')
})
test('unique two-axis edge translation resolves a repeated master by instance and refuses precision when resized', () => {
  const f = surface(),
    a = surface()
  const layers = [
    {
      id: 'name',
      instance: 'order1',
      type: 'text',
      size: 16,
      x: 26,
      y: 29,
      w: 74,
      h: 25,
    },
  ]
  function label(d, x, y) {
    for (let i = 0; i < 7; i++) {
      paint(d, x + 9 * i, y + 3 * (i % 3), 4, 14 - i)
      paint(d, x + 9 * i, y + 9, 7, 3)
    }
  }
  label(f, 30, 30)
  label(a, 35, 42)
  const [issue] = run(f, a, {}, layers).implementation.findings
  assert.equal(issue.instance, 'order1')
  assert.deepEqual(issue.offset, { dx: 5, dy: 12 })
  assert.equal(
    run(f, a, { width: w * 2, height: h * 2 }, layers).implementation
      .findings[0].offset,
    undefined,
  )
  const unchanged = run(f, f, {}, layers).implementation
  assert.deepEqual(unchanged.findings, [])
  assert.equal(unchanged.changedPct, 0)
})
test('a changed fill identifies a region, while reference pins study intent without scoring resemblance', () => {
  const f = surface(),
    a = surface()
  const layers = [
    { id: 'submit', type: 'control', x: 10, y: 22, w: 110, h: 42 },
  ]
  paint(f, 10, 22, 110, 42)
  paint(a, 10, 22, 110, 42, 255, 80, 52)
  const result = run(f, a, {}, layers)
  assert.equal(result.implementation.findings[0].code, 'surface')
  assert.match(result.implementation.findings[0].evidence, /#ff5034/)
  const region = { x: 0.1, y: 0.2, w: 0.5, h: 0.2, viewport: 'desktop' }
  const study = review.analyze(
    [f, a],
    [size, { width: 260, height: 300, offset: -5 }],
    w,
    h,
    {
      roles: ['frame', 'reference'],
      view: 'desktop',
      layers,
      pins: [
        { id: 'detail', stance: 'avoid', region },
        { id: 'other', region: { ...region, viewport: 'mobile' } },
      ],
    },
  )
  assert.equal(study.implementation, undefined)
  assert.deepEqual(study.reference.regions[0].bounds, {
    x: 13,
    y: 25,
    w: 65,
    h: 30,
  })
  assert.equal(study.reference.regions[0].stance, 'avoid')
  assert.match(study.reference.regions[1].unavailable, /mobile/)
  assert.ok(study.reference.observations.length)
})
test('review flags specific near-misses, uniform hierarchy and repeated panels', () => {
  const text = Array.from({ length: 5 }, (_, i) => ({
    type: 'text',
    size: 16,
    weight: 400,
    id: 'item' + i,
    x: i === 3 ? 25 : 20,
    y: i * 48,
    w: 88,
    h: 20,
  }))
  const rows = Array.from({ length: 4 }, (_, i) => ({
    type: 'rect',
    fill: '#cccccc',
    id: 'panel' + i,
    w: 180,
    h: 145,
    x: 10,
    y: i * 160,
  }))
  const issues = review.hierarchy([...text, ...rows])
  assert.equal(issues.find((f) => f.code === 'near-alignment').id, 'item3')
  assert.ok(issues.some((f) => f.code === 'flat-type'))
  assert.ok(issues.some((f) => f.code === 'repeated-panels'))
  assert.deepEqual(
    review.hierarchy([{ ...text[0], size: 28 }, ...text.slice(1, 3)]),
    [],
  )
})

test('automatic comparison respects frame scope, ties, supersession and pins', () => {
  const sources = [
    { id: 'a', image: true },
    { id: 'b', image: true },
    { id: 'c', image: true, frames: ['other'] },
    { id: 'd', image: true, frame: 'f', status: 'superseded' },
  ]
  assert.equal(review.pick(sources, 'f', [], false), undefined)
  assert.equal(review.pick(sources, 'f', [{ reference: 'b' }], false).id, 'b')
  assert.equal(
    review.pick(sources, 'other', [{ reference: 'b' }], false).id,
    'c',
  )
  assert.equal(review.pick(sources, 'other', [], true), undefined)
})

test('text evidence separates a backing fill, a true ink width change and a one-pixel shift', () => {
  const layers = [
    { id: 'surface', type: 'control', x: 8, y: 8, w: 105, h: 55 },
    { id: 'label', type: 'text', x: 15, y: 20, w: 90, h: 30, size: 22 },
  ]
  const button = (color, wide, dy = 0) => {
    const img = surface()
    paint(img, 8, 8, 105, 55, color, 12, 28)
    paint(img, 26, 26 + dy, wide, 14, 255, 255, 255)
    return img
  }
  const base = button(15, 60)
  const cases = [
    [button(200, 60), ['surface']],
    [button(15, 36), ['ink-size']],
    [button(15, 60, 1), []],
  ]
  for (const [app, codes] of cases) {
    const r = run(base, app, {}, layers).implementation
    assert.ok(r.changedPixels > 0)
    assert.deepEqual(
      r.findings.map((f) => f.code),
      codes,
    )
  }
})
test('pinned palette traces similar fills by layer, separate from drift', () => {
  const f = surface(),
    r = surface()
  paint(f, 2, 5, 22, 31)
  paint(r, 10, 12, 75, 81, 29, 31, 88)
  const report = review.analyze([f, r], [size, size], w, h, {
    roles: ['frame', 'reference'],
    view: 'desktop',
    layers: [{ id: 'orbit', fill: '#1c1a5a' }],
    pins: [
      {
        id: 'sun',
        stance: 'keep',
        region: { viewport: 'desktop', x: 0.15, y: 0.15, w: 0.4, h: 0.4 },
      },
    ],
  })
  const color = report.reference.regions[0].colors[0]
  assert.equal(color.similarFills[0].id, 'orbit')
  assert.ok(color.frameCoveragePct > 0)
  assert.equal(report.implementation, undefined)
})

test(
  'example capture serves a fixed local state at both sizes and supports a scroll anchor',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 35000 },
  async (t) => {
    const { adapter } = require('../examples/app-capture.cjs')
    const { once } = require('node:events')
    const { PNG } = require('pngjs')
    assert.throws(() => adapter('checkout', 'https://example.org/'))
    const listen = async (server) => {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      t.after(() => server.close())
      return 'http://127.0.0.1:' + server.address().port
    }
    const url = await listen(
      require('node:http').createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end(
          '<!doctype html><style>body{margin:0;height:3000px}#total{position:absolute;top:1100px;width:60px;height:32px;background:#006633}</style><div id="total"></div>',
        )
      }),
    )
    const endpoint =
      (await listen(adapter('checkout', url + '/checkout', 'total'))) +
      '/capture'
    const shot = async (state, width, anchorY) =>
      fetch(endpoint, {
        method: 'POST',
        headers: { 'X-Forma-Capture': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, width, height: 844, anchorY }),
      })
    assert.equal((await shot('other', 390)).status, 400)
    assert.equal((await shot('checkout', 3000)).status, 400)
    for (const width of [390, 1440]) {
      const r = await shot('checkout', width, 168)
      assert.equal(
        r.status,
        200,
        'Capture failed during ' + r.headers.get('x-forma-failure'),
      )
      assert.equal(r.headers.get('x-forma-anchor-y'), '168')
      assert.equal(r.headers.get('x-forma-state'), 'checkout')
      const png = PNG.sync.read(Buffer.from(await r.arrayBuffer()))
      assert.equal(png.width, width)
      assert.equal(png.height, 844)
      const i = (width * 172 + 8) * 4
      assert.deepEqual([...png.data.slice(i, i + 4)], [0, 102, 51, 255])
    }
  },
)
