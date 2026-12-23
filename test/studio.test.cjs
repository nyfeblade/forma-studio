const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const { once } = require('node:events')
const { spawn, execFileSync } = require('node:child_process')
const { createInterface } = require('node:readline')
const studio = path.resolve(__dirname, '../studio.cjs')
const E = require('../engine.js')

async function temporaryWorkspace(t) {
  const dir = fs.mkdtempSync(
    path.join(require('node:os').tmpdir(), 'forma test '),
  )
  const server = net.createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = String(server.address().port)
  await new Promise((resolve) => server.close(resolve))
  const env = {
    ...process.env,
    FORMA_PROJECT: path.join(dir, 'my project.json'),
    FORMA_PORT: port,
  }
  const children = new Set()
  t.after(async () => {
    for (const child of children)
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.kill()
        await exited
      }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  function launch(mode) {
    const child = spawn(process.execPath, [studio, mode], {
      env,
      cwd: dir,
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    children.add(child)
    child.once('exit', () => children.delete(child))
    return child
  }
  function client() {
    const child = launch('mcp')
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]()
    let id = 0
    async function request(method, params = {}) {
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n',
      )
      const line = await lines.next()
      assert.equal(line.done, false)
      const answer = JSON.parse(line.value)
      assert.equal(answer.id, id)
      assert.equal(answer.error, undefined)
      return answer.result
    }
    async function tool(name, args = {}) {
      const res = await request('tools/call', { name, arguments: args })
      if (res.isError) throw Error(res.content[0].text)
      const item = res.content[0]
      if (item.type === 'image') return Buffer.from(item.data, 'base64')
      return name === 'guide' ? item.text : JSON.parse(item.text)
    }
    async function init() {
      const result = await request('initialize', {
        protocolVersion: '2025-06-18',
        clientInfo: { name: 'test', version: '1' },
        capabilities: {},
      })
      assert.equal(result.serverInfo.name, 'forma')
      child.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'notifications/initialized',
        }) + '\n',
      )
    }
    async function close() {
      const exited = once(child, 'exit')
      child.stdin.end()
      assert.equal((await exited)[0], 0)
    }
    return { request, tool, init, close }
  }
  return { launch, client, base: 'http://127.0.0.1:' + port, env, dir }
}
test(
  'stdio starts the editor, applies one atomic revision, rejects stale edits and persists undo',
  { timeout: 30000 },
  async (t) => {
    const { client, base, env, dir } = await temporaryWorkspace(t)
    const cfg = JSON.parse(
      execFileSync(process.execPath, [studio, 'config'], { cwd: dir, env }),
    ).mcpServers.forma
    assert.equal(cfg.args[0], studio)
    assert.equal(cfg.env.FORMA_PORT, env.FORMA_PORT)
    const c = client()
    await c.init()
    assert.equal((await c.request('tools/list')).tools.length, 12)
    assert.match(await c.tool('guide'), /critique/i)
    assert.match(await (await fetch(base)).text(), /Forma Studio/)
    const doc = await c.tool('inspect')
    const batch = {
      revision: doc.revision,
      ops: [{ op: 'set', id: 'intro', props: { text: 'A new path' } }],
    }
    const result = await c.tool('apply', batch)
    assert.equal(result.revision, doc.revision + 1)
    await assert.rejects(c.tool('apply', batch), /Revision conflict/)
    const joined = client()
    await joined.init()
    assert.equal(
      (await joined.tool('inspect')).nodes.find((n) => n.id === 'intro').text,
      'A new path',
    )
    await joined.close()
    await c.tool('undo', { revision: result.revision })
    assert.equal((await c.tool('review')).revision, doc.revision + 2)
    await c.close()
    assert.deepEqual(
      JSON.parse(fs.readFileSync(env.FORMA_PROJECT, 'utf8')).nodes,
      doc.nodes,
    )
    const next = client()
    await next.init()
    assert.equal((await next.tool('inspect')).revision, doc.revision + 2)
    await next.close()
  },
)
test(
  'agent can join a standalone editor and exit without stopping it',
  { timeout: 20000 },
  async (t) => {
    const { launch, client, base } = await temporaryWorkspace(t)
    const editor = launch('serve')
    await once(editor.stdout, 'data')
    const c = client()
    await c.init()
    assert.equal((await c.tool('inspect')).revision, 1)
    await c.close()
    assert.equal((await fetch(base + '/health')).status, 200)
    assert.equal((await fetch(base + '/project.json')).status, 404)
    assert.equal(
      (
        await fetch(base + '/doc', {
          headers: { Origin: 'https://example.org' },
        })
      ).status,
      400,
    )
  },
)
test('document validation rejects cycles without mutating the original', () => {
  const d = require('../example.json')
  assert.throws(
    () =>
      E.apply(d, [
        { op: 'set', id: 'discover', props: { parent: 'discover' } },
      ]),
    /Circular/,
  )
  assert.equal(d.nodes.find((n) => n.id === 'discover').parent, 'main')
  assert.match(E.svg(d, 'discover'), /The Dolomites/)
})
test(
  'Chromium renders a frame and measures text contrast',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 65000 },
  async (t) => {
    const { client } = await temporaryWorkspace(t)
    const c = client()
    await c.init()
    const png = await c.tool('snapshot', { id: 'discover' })
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.ok(png.length > 10000)
    const rows = await c.tool('contrast', { id: 'discover' })
    assert.ok(rows.some((row) => row.id === 'headline' && row.samples > 10))
    await c.close()
  },
)
test(
  'references are shared across agents, scoped, reversible and separate from artwork',
  { timeout: 30000 },
  async (t) => {
    const { client, env, dir, base } = await temporaryWorkspace(t)
    env.FORMA_REFERENCE_DIR = dir
    const bytes = fs.readFileSync(path.join(__dirname, '../hiker.webp'))
    fs.writeFileSync(path.join(dir, 'hero.webp'), bytes)
    const c = client()
    await c.init()
    const d = await c.tool('inspect')
    const record = await c.tool('record_reference', {
      revision: d.revision,
      name: 'Hero treatment',
      filename: 'hero.webp',
      frame: 'discover',
      focus: 'Composition',
      notes: 'Keep text off the focal point.',
      source: 'https://example.org/hero',
    })
    const id = record.reference.id
    assert.equal(record.reference.image, true)
    assert.equal(record.reference.src, undefined)
    await assert.rejects(
      c.tool('record_reference', {
        name: 'Unknown revision',
        notes: 'test',
        revision: 999,
      }),
      /conflict/,
    )
    await assert.rejects(
      c.tool('record_reference', {
        name: 'Invalid path',
        filename: '../hero.webp',
        revision: 2,
      }),
      /inbox/,
    )
    await assert.rejects(
      c.tool('record_reference', {
        name: 'Invalid image',
        src: 'data:image/png;base64,AAAA',
        revision: 2,
      }),
      /header/,
    )
    await assert.rejects(
      c.tool('record_reference', {
        name: 'Invalid frame',
        notes: 'test',
        frame: 'missing',
        revision: 2,
      }),
      /Unknown reference frame/,
    )
    await assert.rejects(
      c.tool('record_reference', {
        name: 'Unsafe source',
        source: 'javascript:alert(1)',
        revision: 2,
      }),
      /HTTP/,
    )
    fs.unlinkSync(path.join(dir, 'hero.webp'))
    await c.close()
    const other = client()
    await other.init()
    const search = await other.tool('references', {
      query: 'FOCAL example.org',
      frame: 'discover',
    })
    assert.deepEqual(
      search.references.map((r) => r.id),
      [id],
    )
    assert.equal(search.references[0].source, 'https://example.org/hero')
    assert.equal(search.references[0].origin, 'hero.webp')
    assert.equal(search.references[0].notes, 'Keep text off the focal point.')
    assert.equal(search.references[0].focus, 'Composition')
    assert.equal(search.references[0].frame, 'discover')
    assert.equal(
      (await other.tool('references', { query: 'notpresent' })).references
        .length,
      0,
    )
    fs.writeFileSync(path.join(dir, 'hero.webp'), bytes)
    const body = await other.request('tools/call', {
      name: 'references',
      arguments: { id },
    })
    assert.equal(body.content[1].mimeType, 'image/webp')
    assert.deepEqual(Buffer.from(body.content[1].data, 'base64'), bytes)
    assert.equal(
      (await other.tool('references', { frame: 'detail' })).references.length,
      0,
    )
    assert.equal(
      (await other.tool('review')).inspect.find((n) => n.id === 'discover')
        .referenceIds[0],
      id,
    )
    const asset = await fetch(base + '/reference?id=' + id)
    assert.equal(asset.headers.get('content-type'), 'image/webp')
    assert.deepEqual(Buffer.from(await asset.arrayBuffer()), bytes)
    const exported = await other.tool('inspect', { full: true })
    assert.ok(exported.references[0].src.startsWith('data:image/webp;base64,'))
    assert.equal(E.svg(exported, 'detail'), E.svg(d, 'detail'))
    assert.equal((await other.tool('inspect')).references[0].src, undefined)
    assert.equal(E.svg(exported, 'discover'), E.svg(d, 'discover'))
    assert.equal(E.exportDesign(exported).references, undefined)
    assert.equal(
      E.exportDesign(await other.tool('inspect')).references,
      undefined,
    )
    assert.deepEqual(E.review(exported), E.review(d))
    assert.equal(
      JSON.stringify(E.exportDesign(exported)).includes('example.org/hero'),
      false,
    )
    const edit = await other.tool('apply', {
      revision: 2,
      ops: [{ op: 'editReference', id, props: { notes: 'Study scale.' } }],
    })
    assert.equal(
      (await other.tool('references')).references[0].notes,
      'Study scale.',
    )
    const removed = await other.tool('apply', {
      revision: edit.revision,
      ops: [{ op: 'removeReference', id }],
    })
    assert.equal((await other.tool('references')).references.length, 0)
    await other.tool('undo', { revision: removed.revision })
    await other.close()
    const restarted = client()
    await restarted.init()
    assert.equal(
      (await restarted.tool('references')).references[0].notes,
      'Study scale.',
    )
    const saved = JSON.parse(
      execFileSync(
        process.execPath,
        [
          studio,
          'add-reference',
          path.join(dir, 'hero.webp'),
          'Test CLI',
          'detail',
        ],
        { env },
      ),
    )
    assert.equal(saved.reference.frame, 'detail')
    const note = await restarted.tool('record_reference', {
      name: 'Direction',
      revision: saved.revision,
      notes: 'Bring links closer together.',
    })
    assert.equal(note.reference.image, false)
    assert.equal(
      (await restarted.tool('references', { frame: 'detail' })).references
        .length,
      2,
    )
    await restarted.close()
  },
)
test(
  'agents can capture a baseline and compare it with a new frame',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 65000 },
  async (t) => {
    const { client } = await temporaryWorkspace(t)
    const c = client()
    await c.init()
    const old = await c.tool('record_reference', {
      name: 'Before',
      capture: 'discover',
      revision: 1,
    })
    const guide = await c.tool('references', { query: 'before' })
    assert.equal(guide.references[0].origin, 'Forma · discover · revision 1')
    await c.tool('apply', {
      revision: old.revision,
      ops: [{ op: 'set', id: 'headline', props: { text: 'Summit day' } }],
    })
    const result = await c.request('tools/call', {
      name: 'references',
      arguments: { id: old.reference.id, compareTo: 'discover' },
    })
    assert.deepEqual(
      result.content.map((x) => x.type),
      ['text', 'image', 'text', 'image'],
    )
    assert.notEqual(result.content[1].data, result.content[3].data)
    await c.close()
  },
)

test('built-in skills work as MCP prompts, topic guides and portable files', async (t) => {
  const { client, dir } = await temporaryWorkspace(t)
  const c = client()
  await c.init()
  const { prompts } = await c.request('prompts/list')
  assert.deepEqual(
    prompts.map((p) => p.name),
    ['forma-references', 'forma-design', 'forma-review', 'forma-team'],
  )
  execFileSync(process.execPath, [studio, 'install-skills', dir])
  for (const { name } of prompts) {
    const { messages } = await c.request('prompts/get', {
      name,
      arguments: { task: 'Review the catalog' },
    })
    const topic = await c.tool('guide', { topic: name.slice(6) })
    assert.ok(messages[0].content.text.startsWith(topic))
    assert.ok(messages[0].content.text.includes('Review the catalog'))
    const disk = fs.readFileSync(
      path.join(dir, '.agents', 'skills', name, 'SKILL.md'),
      'utf8',
    )
    assert.ok(disk.includes(topic))
  }
  const local = path.join(dir, '.agents', 'skills', 'forma-design', 'SKILL.md')
  fs.writeFileSync(local, 'user edits')
  execFileSync(process.execPath, [studio, 'install-skills', dir])
  assert.equal(fs.readFileSync(local, 'utf8'), 'user edits')
  await c.close()
})

test('capture policy validates the entire address set and limits the local exception', async () => {
  const {
    webUrl,
    destinationPolicy,
    publicIP,
  } = require('../capture-network.cjs')
  for (const value of [
    'file:///tmp/screenshot',
    'data:text/html,test',
    'http://secret@example.org/',
    'ftp://example.org',
  ])
    assert.throws(() => webUrl(value))
  for (const ip of [
    '0.0.0.0',
    '127.0.0.1',
    '10.1.1.1',
    '192.168.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '::ffff:127.0.0.1',
    '::1',
    'fd00::1',
    'fe80::123',
    '2001:db8::1',
  ])
    assert.equal(publicIP(ip), false, ip)
  const site = webUrl('https://example.com')
  const mixed = destinationPolicy(
    site,
    'http://localhost:3000',
    4397,
    async () => [{ address: '93.184.216.34' }, { address: '::1' }],
  )
  await assert.rejects(mixed(site), /blocked/)
  for (const link of [
    'http://127.1',
    'http://[::1]',
    'http://localhost:3000',
    'http://intranet.local',
    'https://example.com:9000',
  ])
    await assert.rejects(mixed(webUrl(link)))
  const app = webUrl('http://127.0.0.1:4397')
  await assert.rejects(destinationPolicy(app, app.origin, 4397)(app))
})

test(
  'URL to paired reference, second agent retrieval and clean export',
  { timeout: 100000, skip: process.env.FORMA_RENDER_TESTS !== '1' },
  async (t) => {
    const { client, env, base } = await temporaryWorkspace(t)
    const http = require('node:http')
    let privateHits = 0,
      requests = 0
    const other = http.createServer((req, res) => {
      privateHits++
      res.end('private')
    })
    other.listen(0, '127.0.0.1')
    await once(other, 'listening')
    const privateURL = 'http://127.0.0.1:' + other.address().port
    const site = http.createServer((req, res) => {
      if (req.url === '/jump') {
        res.writeHead(302, { Location: privateURL })
        return res.end()
      }
      if (req.url === '/missing') {
        res.writeHead(404, { 'Content-Type': 'text/html' })
        return res.end('<h1>Missing</h1>')
      }
      if (req.url !== '/') {
        res.writeHead(302, { Location: '/' })
        return res.end()
      }
      requests++
      res.setHeader('Content-Type', 'text/html')
      res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Juniper Studio</title>
   <style>body{font:16px Arial;margin:0;padding:32px;color:#182439}nav{display:flex;gap:15px}nav button{display:none}main{display:grid;grid-template-columns:1fr 1fr;gap:24px}h1{font-size:64px}main button{height:48px;border:0;border-radius:12px;background:linear-gradient(#0959d3,#0945d3);color:white;padding:0 24px}
   @media(max-width:600px){main{grid-template-columns:1fr}body{padding:16px}h1{font-size:36px}nav a{display:none}nav button{display:block}}</style>
   </head><body><nav><a href="/">About</a><a href="/">Catalog</a><a style="opacity:0">Hidden</a><button>Menu</button></nav>
   <main><section><h1>Evergreen Goods</h1><p>Everyday objects from our workshop.</p><button>Browse collection</button></section><div><img src="${privateURL}/hidden"></div></main></body></html>`)
    })
    site.listen(0, '127.0.0.1')
    await once(site, 'listening')
    t.after(() => {
      other.close()
      site.close()
    })
    const url = (env.FORMA_DEV_ORIGIN =
      'http://127.0.0.1:' + site.address().port)
    const c = client()
    await c.init()
    const original = await c.tool('inspect')
    await assert.rejects(
      c.tool('capture_url', { url: privateURL }),
      /public|blocked/i,
    )
    await assert.rejects(
      c.tool('capture_url', { url, revision: 999 }),
      /conflict/,
    )
    assert.equal(requests, 0)
    const { revision, reference: record } = await c.tool('capture_url', {
      url: url + '/start',
      focus: 'Editorial',
      frame: 'discover',
      notes: 'Retain the product grid.',
    })
    assert.equal(revision, 2)
    assert.equal(record.source, url + '/start')
    assert.equal(record.name, 'Juniper Studio')
    assert.equal(record.src, undefined)
    assert.equal(record.mobileSrc, undefined)
    const { desktop, mobile, changes } = record.analysis
    assert.equal(desktop.url, url + '/')
    assert.equal(desktop.heading.size, 64)
    assert.equal(mobile.heading.size, 36)
    assert.equal(desktop.navLinks, 2)
    assert.equal(mobile.navLinks, 0)
    assert.equal(mobile.menu, true)
    assert.equal(desktop.action.label, 'Browse collection')
    assert.ok(desktop.palette.includes('#0959d3'))
    assert.ok(changes.length >= 2)
    assert.equal(privateHits, 0)
    await assert.rejects(c.tool('capture_url', { url: url + '/jump' }))
    await assert.rejects(
      c.tool('capture_url', { url: url + '/missing' }),
      /404/,
    )
    assert.equal(privateHits, 0)
    assert.equal((await c.tool('inspect')).revision, 2)
    await c.close()
    site.close()
    const b = client()
    await b.init()
    const found = await b.tool('references', {
      frame: 'discover',
      query: 'Evergreen #0959d3 mobile 2-column 36px',
    })
    assert.equal(found.references[0].id, record.id)
    assert.equal(
      (await b.tool('references', { frame: 'detail' })).references.length,
      0,
    )
    const get = async (args) =>
      b.request('tools/call', {
        name: 'references',
        arguments: { id: record.id, ...args },
      })
    const pair = await get({})
    const images = pair.content.filter((c) => c.type === 'image')
    assert.equal(images.length, 2)
    for (const [i, view] of ['desktop', 'mobile'].entries()) {
      const asset = await fetch(
        base + '/reference?id=' + record.id + '&viewport=' + view,
      )
      const data = Buffer.from(await asset.arrayBuffer())
      assert.equal(data.toString('base64'), images[i].data)
      assert.equal(images[i].mimeType, 'image/jpeg')
      const sof = data.indexOf(Buffer.from([255, 192]))
      assert.ok(sof > 0)
      assert.deepEqual(
        [data.readUInt16BE(sof + 7), data.readUInt16BE(sof + 5)],
        i ? [390, 844] : [1440, 900],
      )
    }
    const compared = await get({ viewport: 'mobile', compareTo: 'discover' })
    const parts = compared.content.filter((c) => c.type === 'image')
    assert.equal(parts[0].data, images[1].data)
    assert.equal(parts[1].mimeType, 'image/png')
    const saved = await b.tool('inspect', { full: true })
    assert.equal(E.svg(saved, 'discover'), E.svg(original, 'discover'))
    assert.equal(
      JSON.stringify(E.exportDesign(saved)).includes('Juniper Studio'),
      false,
    )
    const remove = await b.tool('apply', {
      revision: 2,
      ops: [{ op: 'removeReference', id: record.id }],
    })
    assert.equal((await b.tool('references')).references.length, 0)
    await b.tool('undo', { revision: remove.revision })
    assert.equal((await b.tool('references')).references.length, 1)
    await b.close()
  },
)

test(
  'concurrent agents reserve, merge, conflict, protect undo and hand off frames',
  { timeout: 30000 },
  async (t) => {
    const { client, launch, base } = await temporaryWorkspace(t)
    const server = launch('serve')
    await once(server.stdout, 'data')
    const a = client(),
      b = client(),
      watcher = client()
    await Promise.all([a.init(), b.init(), watcher.init()])
    const [alpha, beta] = await Promise.all([
      a.tool('collaborate', {
        action: 'claim',
        name: 'Alpha',
        frame: 'discover',
        task: 'Layout',
      }),
      b.tool('collaborate', {
        action: 'claim',
        name: 'Beta',
        frame: 'detail',
        task: 'Stats',
      }),
    ])
    assert.notEqual(alpha.self, beta.self)
    const team = await watcher.tool('collaborate')
    assert.equal(team.agents.length, 3)
    assert.equal(team.claims.length, 2)
    assert.equal((await (await fetch(base + '/team')).json()).claims.length, 2)
    await assert.rejects(
      watcher.tool('collaborate', { action: 'claim', frame: 'discover' }),
      /Alpha/,
    )
    await assert.rejects(
      b.tool('collaborate', { action: 'release', frame: 'discover' }),
      /owner/,
    )
    const set = (id, text) => ({ op: 'set', id, props: { text } })
    const batch = (revision, ...ops) => ({ revision, ops })
    await assert.rejects(
      a.tool(
        'apply',
        batch(1, set('intro', 'should not stick'), set('title', 'blocked')),
      ),
      /Beta/,
    )
    await assert.rejects(
      b.tool('apply', batch(1, { op: 'remove', id: 'discover' })),
      /Alpha/,
    )
    await assert.rejects(
      watcher.tool(
        'apply',
        batch(1, { op: 'set', id: 'intro', props: { parent: 'detail' } }),
      ),
      /reserved/,
    )
    assert.equal((await watcher.tool('inspect')).revision, 1)
    const results = await Promise.all([
      a.tool('apply', batch(1, set('intro', 'one'))),
      b.tool('apply', batch(1, set('title', 'two'))),
    ])
    assert.deepEqual(results.map((r) => r.revision).sort(), [2, 3])
    assert.equal(results.filter((r) => r.merged).length, 1)
    const merged = await watcher.tool('inspect')
    assert.equal(merged.nodes.find((n) => n.id === 'intro').text, 'one')
    assert.equal(merged.nodes.find((n) => n.id === 'title').text, 'two')
    await assert.rejects(
      watcher.tool('undo', { revision: 3 }),
      /another session/,
    )
    await a.tool('collaborate', { action: 'release' })
    await b.close()
    assert.equal((await watcher.tool('collaborate')).claims.length, 0)
    // Removing the destination also clears 'open' inside the reserved cover.
    await a.tool('collaborate', { action: 'claim', frame: 'discover' })
    await assert.rejects(
      watcher.tool('apply', batch(3, { op: 'remove', id: 'detail' })),
      /reserved by Alpha/,
    )
    await a.tool('collaborate', { action: 'release' })
    const race = await Promise.allSettled([
      a.tool('apply', batch(3, set('intro', 'X'))),
      watcher.tool('apply', batch(3, set('intro', 'Y'))),
    ])
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1)
    assert.match(
      race.find((r) => r.status === 'rejected').reason.message,
      /Revision conflict on node:intro/,
    )
    const saved = await Promise.all([
      a.tool('record_reference', {
        name: 'Type',
        revision: 4,
        notes: 'Headings',
      }),
      watcher.tool('record_reference', {
        name: 'Color',
        revision: 4,
        notes: 'Colors',
      }),
    ])
    assert.equal(saved.length, 2)
    assert.equal((await watcher.tool('references')).references.length, 2)
    await watcher.tool('collaborate', { action: 'claim', frame: 'detail' })
    await watcher.close()
    await a.tool('collaborate', { action: 'claim', frame: 'detail' })
    await a.close()
  },
)
test('reservation expiry and renewal are independent of editor history', () => {
  let time = 0
  const team = require('../collaboration.cjs').createTeam(() => time)
  const d = require('../example.json')
  const claim = { action: 'claim', frame: 'discover' }
  team.collaborate(d, 'a', claim)
  time += 61000
  team.collaborate(d, 'b', claim)
  for (let i = 0; i < 19; i++) {
    time += 30000
    team.touch('b')
  }
  team.collaborate(d, 'b', claim)
  time += 50000
  assert.throws(() => team.collaborate(d, 'c', claim), /reserved/)
  for (let i = 0; i < 19; i++) {
    time += 30000
    team.touch('b')
  }
  assert.equal(team.collaborate(d, 'c', claim).claims[0].owner, 'c')
})
test(
  'two captures and a design change commit together',
  { timeout: 90000, skip: process.env.FORMA_RENDER_TESTS !== '1' },
  async (t) => {
    const { client, env, launch, base } = await temporaryWorkspace(t)
    const http = require('node:http')
    let release
    const gate = new Promise((r) => (release = r))
    const site = http.createServer(async (req, res) => {
      await gate
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end('<html><body><h1>Publications</h1></body></html>')
    })
    site.listen(0, '127.0.0.1')
    await once(site, 'listening')
    t.after(() => {
      release()
      site.close()
    })
    const url = (env.FORMA_DEV_ORIGIN =
      'http://127.0.0.1:' + site.address().port)
    const studio = launch('serve')
    await once(studio.stdout, 'data')
    const a = client(),
      b = client(),
      c = client()
    await Promise.all([a.init(), b.init(), c.init()])
    const jobs = Promise.all([
      a.tool('capture_url', { url: url + '/first', revision: 1 }),
      b.tool('capture_url', { url: url + '/second', revision: 1 }),
    ])
    const pause = (ms) => new Promise((r) => setTimeout(r, ms))
    for (let i = 0; i < 100; i++) {
      if ((await (await fetch(base + '/team')).json()).capturing === 2) break
      await pause(50)
    }
    assert.equal((await (await fetch(base + '/team')).json()).capturing, 2)
    await c.tool('apply', {
      revision: 1,
      ops: [
        { op: 'set', id: 'intro', props: { text: 'Updated during capture' } },
      ],
    })
    release()
    const captures = await jobs
    assert.equal(new Set(captures.map((x) => x.reference.id)).size, 2)
    const current = await c.tool('inspect')
    assert.equal(current.revision, 4)
    assert.equal(current.references.length, 2)
    assert.equal(
      (await c.tool('references', { query: 'menu' })).references.length,
      0,
    )
    assert.equal(
      (await c.tool('references', { query: 'publications heading' })).references
        .length,
      2,
    )
    assert.equal(
      current.nodes.find((n) => n.id === 'intro').text,
      'Updated during capture',
    )
    await Promise.all([a.close(), b.close(), c.close()])
  },
)

test('checkpoint and restore keep the prior document and reject stale revisions', async (t) => {
  const { client, base } = await temporaryWorkspace(t)
  const c = client()
  await c.init()
  const { reference } = await c.tool('record_reference', {
    revision: 1,
    name: 'Keep',
    frame: 'detail',
    notes: 'Saved before update',
  })
  const { id } = await c.tool('checkpoint', { revision: 2 })
  await c.tool('apply', {
    revision: 2,
    ops: [{ op: 'removeReference', id: reference.id }],
  })
  const restore = (revision, extra = {}) =>
    fetch(base + '/doc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extra },
      body: JSON.stringify({ restore: id, revision }),
    })
  assert.equal((await restore(2)).status, 400)
  assert.equal(
    (await restore(3, { 'X-Forma-Workspace': 'different-project' })).status,
    400,
  )
  assert.equal((await restore(3)).status, 200)
  const now = await c.tool('inspect')
  assert.equal(now.revision, 4)
  assert.equal(now.references[0].notes, 'Saved before update')
  const { versions } = await (await fetch(base + '/versions')).json()
  assert.ok(versions.some((b) => b.kind === 'replace' && b.revision === 3))
  await c.close()
  const d = client()
  await d.init()
  assert.equal((await d.tool('inspect')).revision, 4)
  assert.equal((await d.tool('inspect')).references[0].id, reference.id)
  await d.close()
})

test(
  'HTML Lab preserves drafts through a reload and imports a backup without replacing other harnesses',
  { timeout: 50000, skip: process.env.FORMA_RENDER_TESTS !== '1' },
  async (t) => {
    const { client, base } = await temporaryWorkspace(t)
    const c = client()
    await c.init()
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      const context = await browser.newContext()
      const p = await context.newPage()
      p.setDefaultTimeout(8000)
      const url = base + '/Lab.html'
      await p.goto(url)
      const code = 'nav button[title=Code]'
      await p.click(code)
      const draft = '<h1>Unpublished draft</h1>'
      await p.fill('textarea', draft)
      await p.reload()
      await p.click(code)
      assert.equal(await p.inputValue('textarea'), draft)
      const dl = p.waitForEvent('download')
      await p.click('#backupLab')
      const bytes = fs.readFileSync(await (await dl).path())
      const data = JSON.parse(bytes)
      assert.equal(data.items[data.active].draft, draft)
      const target = await browser.newPage()
      target.setDefaultTimeout(8000)
      target.on('dialog', (d) => d.accept())
      await target.goto(url)
      await target.setInputFiles('#file', {
        name: 'private.forma-lab.json',
        mimeType: 'application/json',
        buffer: bytes,
      })
      await target.waitForSelector('[data-k="3"]')
      assert.equal(await target.locator('.item').count(), 4)
      await target.click(code)
      assert.equal(await target.inputValue('textarea'), draft)
      const peer = await context.newPage()
      await peer.goto(url)
      await peer.click('[data-k="1"]')
      await p.click('[data-k="2"]')
      assert.match(await p.innerText('#toast'), /another tab/)
      await p.reload()
      assert.equal(
        await p.locator('[aria-pressed="true"].item').getAttribute('data-k'),
        '1',
      )
    } finally {
      await browser.close()
      await c.close()
    }
  },
)
