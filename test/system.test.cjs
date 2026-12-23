const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs')
const E = require('../engine'),
  L = require('../libraries.cjs'),
  T = require('../tokens')
const { frameHTML } = require('../web-export.cjs')
const base = require('../example.json'),
  kit = require('../essentials.json')
const installed = () => E.apply(base, L.install(kit, 'ui'))
const set = (id, props) => ({ op: 'set', id, props })
test('typed aliases and themes survive a package round trip and resolve in SVG and CSS', () => {
  const d = installed()
  assert.deepEqual(L.pack(d, { namespace: 'ui' }), kit)
  assert.equal(T.check(kit).size, 29)
  assert.match(
    T.css(kit, 'kit'),
    /--kit-button-background: var\(--kit-color-action\)/,
  )
  assert.match(T.css(kit), /letter-spacing: -0.8px/)
  const change = {
    op: 'setToken',
    namespace: 'ui',
    path: 'primitive.brand',
    value: { colorSpace: 'srgb', components: [1, 0, 0] },
  }
  const edited = E.apply(d, [change])
  assert.match(E.svg(edited, 'ui_button'), /#ff0000/)
  assert.match(E.svg(d, 'ui_button'), /#5334cc/)
  const dark = E.apply(edited, [
    { op: 'theme', namespace: 'ui', theme: 'dark' },
  ])
  assert.match(E.svg(dark, 'ui_button'), /#b7a7ff/)
  const packed = L.pack(dark, { namespace: 'ui' })
  assert.equal(packed.themes.light.button.background.$value, '{color.action}')
  const target = E.apply(base, L.install(packed, 'second'))
  assert.equal(target.libraries.second.theme, 'dark')
  assert.match(E.svg(target, 'second_button'), /#b7a7ff/)
  const bound = E.apply(target, [
    set('intro', {
      bindings: { typography: 'second.type.title', fill: 'second.color.text' },
    }),
  ])
  assert.match(E.svg(bound, 'intro'), /font-weight="760" letter-spacing="-0.8"/)
  const detached = E.apply(bound, [set('intro', { letterSpacing: -2 })])
  assert.match(
    E.svg(detached, 'intro'),
    /font-weight="760" letter-spacing="-2"/,
  )
  assert.deepEqual(bound.nodes.find((n) => n.id === 'intro').bindings, {
    typography: 'second.type.title',
    fill: 'second.color.text',
  })
  assert.throws(
    () => E.apply(d, [{ ...change, value: '{color.action}' }]),
    /Circular.*brand/,
  )
  assert.throws(
    () => E.apply(d, [{ ...change, value: '{brand.absent}' }]),
    /brand.absent.*primitive.brand/,
  )
  assert.throws(
    () => E.apply(d, [set('intro', { bindings: { size: 'ui.color.text' } })]),
    /dimension/,
  )
  assert.throws(() => E.apply(d, L.install(kit, 'ui')), /unused/)
  assert.throws(
    () => T.compile({ a: { $type: 'color', $value: '#f00' } }),
    /color at a/,
  )
})
test('a portable master includes its nested dependency and remaps overrides but excludes private project data', () => {
  const d = installed()
  d.references = [
    { id: 'private', name: 'Private reference', notes: 'No distribution' },
  ]
  const pkg = L.pack(d, {
    name: 'alert',
    namespace: 'ui',
    componentIds: ['ui_dialog'],
  })
  assert.equal(pkg.nodes.filter((n) => n.type === 'component').length, 2)
  assert.doesNotMatch(JSON.stringify(pkg), /No distribution|Trailhead|Discover/)
  const project = E.apply(base, L.install(pkg, 'copy'))
  assert.match(E.svg(project, 'copy_dialog'), /Send invitations/)
  const own = L.pack(d, { name: 'brand', componentIds: ['button'] })
  const other = E.apply(base, L.install(own, 'brand'))
  assert.match(E.svg(other, 'brand_button'), /#d4f676/)
  assert.throws(() => L.validate({ ...pkg, schemaVersion: 2 }), /v1/)
  assert.throws(
    () =>
      L.validate({
        ...pkg,
        nodes: [{ type: 'html', html: 'test', id: 'demo' }],
      }),
    /Unsupported/,
  )
})
test('shared images, crop geometry, gradients, shadow and blur render and export without notes', () => {
  const src =
    'data:image/webp;base64,' +
    fs.readFileSync(path.resolve(__dirname, '../peaks.webp')).toString('base64')
  const img = {
    type: 'image',
    parent: 'discover',
    src,
    x: 10,
    y: 10,
    w: 100,
    h: 100,
  }
  const d = E.apply(base, [
    { op: 'add', node: { ...img, id: 'photo', focalX: 1, cropZoom: 2 } },
    { op: 'add', node: { ...img, id: 'duplicate', focalX: 0 } },
    set('headline', {
      letterSpacing: -1.75,
      weight: 850,
      font: 'sans',
      shadow: { x: 2, y: 3, blur: 8, color: '#00000066' },
      gradient: {
        type: 'linear',
        angle: 45,
        stops: [
          { offset: 0, color: '#123456' },
          { offset: 1, color: '#ffffff' },
        ],
      },
      blur: 1,
      backdropBlur: 6,
    }),
    {
      op: 'comment',
      frame: 'discover',
      id: 'pin',
      x: 4,
      y: 19,
      text: 'Private feedback',
    },
  ])
  assert.equal(Object.keys(d.assets).length, 1)
  assert.equal(JSON.stringify(d).split(src).length, 2)
  assert.deepEqual(
    E.imageBox(
      d.nodes.find((n) => n.id === 'photo'),
      src,
    ),
    { x: -200, y: -50, w: 300, h: 200 },
  )
  const svg = E.svg(d, 'discover', { font: 'data:font/woff2;base64,aaaa' })
  for (const match of [
    /font-weight:100 900/,
    /font-weight="850"/,
    /letter-spacing="-1.75"/,
    /linearGradient/,
    /feGaussianBlur/,
    /feDropShadow/,
  ])
    assert.match(svg, match)
  const html = frameHTML(d, 'discover', { font: 'font', 'hiker.webp': src })
  assert.match(html, /linear-gradient\(45deg/)
  assert.match(html, /letter-spacing:-1.75px/)
  assert.match(html, /backdrop-filter:blur\(6px\)/)
  assert.doesNotMatch(
    html + svg + JSON.stringify(E.exportDesign(d)),
    /Private feedback/,
  )
  assert.throws(() => E.apply(d, [set('photo', { focalX: 2 })]), /focalX/)
})
test('negative tracking participates in line wrapping', () => {
  const n = { size: 20, text: 'AB CD', w: 43 }
  assert.equal(E.lines(n).length, 2)
  assert.equal(E.lines({ ...n, letterSpacing: -2 }).length, 1)
})

test(
  'Essentials demo supports mobile, keyboard confirmation, preserved roles and retrying only failed recipients',
  { timeout: 42000, skip: process.env.FORMA_RENDER_TESTS !== '1' },
  async () => {
    const { data } = L.request(base, {
      action: 'export',
      name: 'essentials',
      format: 'html',
    })
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      const page = await browser.newPage({
        offline: true,
        viewport: { width: 360, height: 800 },
      })
      page.setDefaultTimeout(5000)
      await page.setContent(data)
      await page.evaluate(() => document.fonts.ready.then(() => true))
      const overflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      assert.equal(await overflow(), false)
      await page.click('#theme')
      assert.equal(await page.getAttribute('html', 'data-theme'), 'dark')
      await page.click('#review')
      assert.equal(
        await page.locator('input:focus[aria-invalid=true]').count(),
        1,
      )
      await page.fill('input', 'a@example.org')
      await page.click('#add')
      const other = page.locator('input').nth(1)
      await other.fill('b@example.org')
      await page.locator('select').nth(1).selectOption('Editor')
      await page.click('#review')
      assert.equal(await page.locator('dialog[open] #cancel:focus').count(), 1)
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('#review:focus').count(), 1)
      await page.keyboard.press('Enter')
      await page.click('#send')
      await page.waitForSelector('#review:enabled')
      assert.match(await page.textContent('#status'), /One invitation failed/)
      assert.equal(await other.inputValue(), 'b@example.org')
      assert.equal(await overflow(), false)
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.click('#review')
      assert.deepEqual(await page.locator('dialog li').allTextContents(), [
        'b@example.org · Editor',
      ])
      await page.click('#send')
      await page.waitForSelector('#add:enabled')
      assert.match(await page.textContent('#status'), /All invitations sent/)
      assert.equal(await page.locator('[data-sent]').count(), 2)
    } finally {
      await browser.close()
    }
  },
)

test(
  'PNG export uses distinct real Inter weights',
  { timeout: 40000, skip: process.env.FORMA_RENDER_TESTS !== '1' },
  async () => {
    const renderer = require('../renderer.cjs')
    const font =
      'data:font/woff2;base64,' +
      fs
        .readFileSync(path.resolve(__dirname, '../inter.woff2'))
        .toString('base64')
    const counts = []
    try {
      for (const weight of [400, 500, 700, 800, 850, 900]) {
        const d = {
          nodes: [
            { id: 'a', type: 'page' },
            {
              id: 'title',
              parent: 'a',
              x: 0,
              y: 0,
              w: 500,
              h: 86,
              fill: '#000000',
              type: 'text',
              text: 'Forma Studio',
              size: 65,
              weight,
              letterSpacing: -2,
            },
          ],
        }
        const png = await renderer.render(d, 'title', { font }, false, 1, true)
        const { data } = require('pngjs').PNG.sync.read(png)
        counts.push(data.filter((v, i) => i % 4 === 0 && v < 155).length)
      }
      assert.ok(
        counts.every((n, i) => !i || n > counts[i - 1]),
        counts.join(', '),
      )
    } finally {
      await renderer.close()
    }
  },
)

test('document replacement cannot bypass a page lock and inverse restores original order', () => {
  const current = E.apply(base, [set('main', { locked: true })])
  assert.throws(
    () =>
      E.checkLocks(current, base, {
        document: base,
        ops: [set('main', { locked: false })],
      }),
    /locked/,
  )
  const { inverse } = require('../history.cjs')
  const removed = E.apply(base, [{ op: 'remove', id: 'detail' }])
  assert.deepEqual(inverse(removed, removed, base), base)
})
