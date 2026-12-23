// A repeatable local benchmark. Uses a disposable project, never an existing server.
const fs = require('node:fs'),
  os = require('node:os'),
  net = require('node:net')
const path = require('node:path'),
  { spawn } = require('node:child_process'),
  { once } = require('node:events')
const { chromium } = require('playwright-core')
const renderer = require('../renderer.cjs')
const nodes = [{ id: 'main', name: 'Load test', type: 'page' }]
for (let f = 0; f < 48; f++) {
  const parent = 'frame' + f
  nodes.push({
    id: parent,
    type: 'frame',
    name: parent,
    x: 420 * (f % 8),
    y: 840 * Math.floor(f / 8),
    w: 390,
    h: 800,
    parent: 'main',
    fill: '#ffffff',
  })
  for (let i = 0; i < 40; i++)
    nodes.push({
      id: 't' + f + '_' + i,
      name: 'Label ' + i,
      type: 'text',
      size: 13,
      weight: 500,
      text: 'Notice ' + i,
      fill: '#333333',
      x: 8,
      y: i * 20,
      w: 320,
      h: 20,
      parent,
    })
}
function report(label, samples) {
  const x = samples.slice().sort((a, b) => a - b),
    mid = x.length / 2
  console.log(
    label +
      ' median ' +
      ((x[mid] + x[mid - 1]) / 2).toFixed(1) +
      ' ms  [' +
      samples.map((v) => v.toFixed(1)).join(', ') +
      ']',
  )
}
async function run() {
  const tcp = net.createServer().listen(0, '127.0.0.1')
  await once(tcp, 'listening')
  const port = String(tcp.address().port)
  await new Promise((resolve) => tcp.close(resolve))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forma-benchmark-'))
  const file = path.join(dir, 'project.json')
  const doc = { revision: 1, nodes }
  fs.writeFileSync(file, JSON.stringify(doc))
  const server = spawn(
    process.execPath,
    [path.resolve(__dirname, '../studio.cjs'), 'serve'],
    {
      env: {
        ...process.env,
        FORMA_SERVER: '',
        FORMA_PORT: port,
        FORMA_PROJECT: file,
        FORMA_LIBRARY_DIR: path.join(dir, 'libraries'),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  let browser
  try {
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Temporary studio stopped')
      }),
    ])
    browser = await chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
    })
    page.on('pageerror', (e) => console.error(e.message))
    await page.goto('http://127.0.0.1:' + port)
    await page.waitForSelector('.art')
    const result = await page.evaluate(async () => {
      const redraw = [],
        edit = [],
        selectTimes = []
      const tick = () =>
        new Promise((resolve) => requestAnimationFrame(resolve))
      const measure = async (fn, list) => {
        await tick()
        const t = performance.now()
        await fn()
        document.querySelector('#stage').getBoundingClientRect()
        list.push(performance.now() - t)
      }
      for (let i = 0; i < 6; i++)
        await measure(() => {
          get('t4_8').x++
          render()
        }, redraw)
      for (let i = 0; i < 6; i++)
        await measure(() => select('t4_' + i), selectTimes)
      for (let i = 0; i < 6; i++)
        await measure(async () => {
          if (!(await apply([set('t4_8', { x: 20 + i })])))
            throw Error('Edit failed')
        }, edit)
      return { redraw, selectTimes, edit }
    })
    console.log(browser.version(), nodes.length + ' layers (48 frames)')
    report('Redraw one changed text layer and force layout', result.redraw)
    report('Select a layer and update inspector', result.selectTimes)
    report('Save edit via HTTP and refresh editor', result.edit)
    const font =
      'data:font/woff2;base64,' +
      fs.readFileSync(path.join(__dirname, '../inter.woff2')).toString('base64')
    const samples = []
    for (let i = 0; i <= 6; i++) {
      const t = performance.now()
      await renderer.render(doc, 'frame' + i, { font }, false, 2, true)
      samples.push(performance.now() - t)
    }
    console.log('Cold 2× PNG renderer ' + samples.shift().toFixed(1) + ' ms')
    report('Warm 2× PNG renderer', samples)
  } finally {
    await renderer.close()
    await browser?.close()
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
