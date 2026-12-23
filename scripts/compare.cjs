// Offline, reproducible side-by-side component comparisons. Never load a board.
const { PNG } = require('pngjs')
const path = require('node:path'),
  fs = require('node:fs')
const kit = require('../essentials.json'),
  L = require('../libraries.cjs')
const { example, css } = require('../comparison.cjs')
function diff(a, b) {
  const x = PNG.sync.read(a),
    y = PNG.sync.read(b)
  if (x.width !== y.width || x.height !== y.height)
    throw Error('Unequal sample dimensions')
  const result = new PNG({ width: x.width, height: x.height })
  let n = 0
  for (let i = 0; i < x.data.length; i += 4) {
    const changed = [0, 1, 2, 3].some(
      (k) => Math.abs(x.data[i + k] - y.data[i + k]) > 24,
    )
    if (changed) n++
    result.data.set(changed ? [232, 39, 95, 255] : [233, 236, 241, 255], i)
  }
  return {
    percent: +((100 * n) / x.width / x.height).toFixed(2),
    delta: PNG.sync.write(result),
  }
}
async function run(output) {
  const browser = await require('playwright-core').chromium.launch({
    executablePath: require('../browser-path.cjs')(),
    chromiumSandbox: true,
  })
  try {
    const page = await browser.newPage({
      offline: true,
      reducedMotion: 'reduce',
      viewport: { width: 1120, height: 1024 },
    })
    const rows = []
    const html = L.request(
      { revision: 1 },
      { action: 'export', name: 'essentials', format: 'html' },
    ).data
    const style = html.split('<style>')[1].split('</style>')[0]
    for (const theme of Object.keys(kit.themes)) {
      const items = kit.nodes
        .filter((n) => n.guide)
        .flatMap((n) =>
          n.guide.states.map((state) => example(kit, n.id, state, theme)),
        )
      await page.setContent(
        '<!doctype html><html data-theme="' +
          theme +
          '"><style>' +
          style +
          css +
          'body{padding:0;display:block}.pair{display:flex;gap:24px;margin-bottom:20px}</style>' +
          items
            .map(
              (v) =>
                '<div class="pair" style="--w:' +
                v.width +
                'px;--h:' +
                v.height +
                'px"><div class="sample">' +
                v.svg +
                '</div><div class="sample">' +
                v.html +
                '</div></div>',
            )
            .join('') +
          '</html>',
      )
      await page.evaluate(() => document.fonts.ready.then(() => true))
      const full = PNG.sync.read(await page.screenshot({ fullPage: true }))
      const rects = await page
        .locator('.sample')
        .evaluateAll((nodes) =>
          nodes.map((el) => el.getBoundingClientRect().toJSON()),
        )
      const capture = (i) => {
        const { x, y, width, height } = rects[i]
        const image = new PNG({ width, height })
        PNG.bitblt(
          full,
          image,
          Math.round(x),
          Math.round(y),
          width,
          height,
          0,
          0,
        )
        return PNG.sync.write(image)
      }
      for (const [i, { component, state }] of items.entries()) {
        const a = capture(2 * i),
          b = capture(2 * i + 1),
          { percent, delta } = diff(a, b)
        rows.push({
          theme,
          component,
          state,
          percent,
          images: [a, b, delta].map((buf) => buf.toString('base64')),
        })
      }
    }
    const doc =
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forma · Essentials comparison</title><style>body{background:#f8f8fa;color:#1a1c21;max-width:1200px;margin:44px auto;padding:0 24px;font:15px/1.5 system-ui}h1{font-size:34px;letter-spacing:-1.3px;margin-bottom:6px}p{max-width:690px;color:#565864}section{margin:24px 0;background:white;border:1px solid #dddee4;border-radius:14px;padding:20px}h2{font-size:17px;margin:0 0 16px;text-transform:capitalize}span{float:right;font-weight:500;color:#666877}article{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:10px}figure{margin:0;background:#f6f6f8;padding:12px;border-radius:6px;font-size:13px}img{display:block;max-width:100%;margin:15px auto}select{padding:8px 14px;border-radius:6px}</style><h1>Forma Essentials</h1><p>Compare the same content and tokens in the canvas and a native browser control. Pink marks pixels that differ by more than 24 in any channel. Check focus rings, text metrics and native controls before deciding whether to change a component.</p><select aria-label="Theme" onchange="document.querySelectorAll(\'section\').forEach(s=>s.hidden=this.value!==s.dataset.theme)"><option>light</option><option>dark</option></select>' +
      rows
        .map(
          (r) =>
            '<section data-theme="' +
            r.theme +
            '" ' +
            (r.theme === 'dark' ? 'hidden' : '') +
            '><h2>' +
            r.component +
            ' · ' +
            r.state +
            '<span>' +
            r.percent +
            '% different</span></h2><article>' +
            r.images
              .map(
                (src, i) =>
                  '<figure>' +
                  ['Canvas', 'Browser', 'Difference'][i] +
                  '<img alt="' +
                  r.component +
                  ' ' +
                  r.state +
                  '" src="data:image/png;base64,' +
                  src +
                  '"></figure>',
              )
              .join('') +
            '</article></section>',
        )
        .join('') +
      '</html>'
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'index.html'), doc)
    fs.writeFileSync(
      path.join(output, 'results.json'),
      JSON.stringify(
        rows.map(({ images, ...stats }) => stats),
        null,
        2,
      ) + '\n',
    )
    console.log('Rendered ' + rows.length + ' comparisons in ' + output)
  } finally {
    await browser.close()
  }
}
if (require.main === module)
  run(path.resolve(process.argv[2] || '_comparison')).catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
module.exports = { diff }
