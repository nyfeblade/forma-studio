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
    FORMA_LIBRARY_DIR: path.join(dir, 'libraries'),
    FORMA_AGENT_ID: '',
  }
  for (const k of [
    'FORMA_BOARD_ID',
    'FORMA_SERVER',
    'FORMA_TOKEN_FILE',
    'FORMA_TEAM_DIR',
    'FORMA_DEV_ORIGIN',
    'FORMA_BIND',
    'FORMA_CONCEPT_CRITIC_URL',
    'FORMA_CONCEPT_CRITIC_MODEL',
    'FORMA_CONCEPT_CRITIC_CODEX',
  ])
    delete env[k]
  const children = new Set()
  t.after(async () => {
    for (const child of children)
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.stdin.end()
        const force = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL')
        }, 5000)
        child.kill()
        await exited
        clearTimeout(force)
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
    async function request(method, params = {}, expectedError) {
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n',
      )
      const line = await lines.next()
      assert.equal(line.done, false)
      const answer = JSON.parse(line.value)
      assert.equal(answer.id, id)
      if (expectedError != null) {
        assert.equal(answer.error?.code, expectedError)
        return answer.error
      }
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
    async function init(protocolVersion = '2025-06-18') {
      const result = await request('initialize', {
        protocolVersion,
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
      return result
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
    const { tools } = await c.request('tools/list')
    const checklist = await c.tool('guide', { topic: 'tools' })
    assert.deepEqual(
      [...checklist.matchAll(/^\| \*\*(\w+)\*\* \|/gm)].map((m) => m[1]).sort(),
      tools.map((v) => v.name).sort(),
    )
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
    [
      'forma-references',
      'forma-design',
      'forma-review',
      'forma-team',
      'forma-library',
      'forma-play',
    ],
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

test('independent projects publish and use versioned kits, overrides and themed exports', async (t) => {
  const a = await temporaryWorkspace(t),
    b = await temporaryWorkspace(t)
  b.env.FORMA_LIBRARY_DIR = a.env.FORMA_LIBRARY_DIR
  const one = a.client(),
    two = b.client()
  await Promise.all([one.init(), two.init()])
  const lib = (c, action, args = {}) => c.tool('library', { action, ...args })
  assert.equal((await lib(one, 'list')).available[0].components.length, 5)
  const installed = await lib(one, 'install', {
    name: 'essentials',
    namespace: 'ui',
    revision: 1,
  })
  assert.equal(installed.revision, 2)
  const change = {
    op: 'setToken',
    namespace: 'ui',
    path: 'primitive.brand',
    value: { colorSpace: 'srgb', components: [0, 0.2, 0.4] },
  }
  await one.tool('apply', { revision: 2, ops: [change] })
  const request = {
    name: 'team',
    namespace: 'ui',
    version: '1.0.0',
    revision: 3,
  }
  await lib(one, 'publish', request)
  await assert.rejects(lib(one, 'publish', request), /exists/)
  await one.close()
  assert.equal((await lib(two, 'list')).available.length, 2)
  const kit = await lib(two, 'install', {
    name: 'team',
    version: '1.0.0',
    namespace: 'kit',
    revision: 1,
  })
  assert.ok(kit.components.includes('kit_button'))
  const { revision } = await lib(two, 'place', {
    component: 'kit_button',
    slots: { label: 'Join group' },
    parent: 'detail',
    x: 15,
    y: 34,
    revision: 2,
  })
  assert.equal(revision, 3)
  assert.match(
    await (await fetch(b.base + '/svg?id=detail')).text(),
    /Join group/,
  )
  const css = await lib(two, 'export', { namespace: 'kit', format: 'css' })
  assert.match(css.data, /--kit-primitive-brand: #003366/)
  await two.tool('apply', {
    revision,
    ops: [{ op: 'theme', namespace: 'kit', theme: 'dark' }],
  })
  const tokens = await lib(two, 'export', {
    namespace: 'kit',
    format: 'tokens',
  })
  assert.equal(tokens.data.button.background.$value, '{color.action}')
  const d = await two.tool('inspect')
  assert.equal(d.libraries.kit.theme, 'dark')
  const copy = await lib(two, 'export', { namespace: 'kit' })
  assert.equal(copy.data.nodes.length, 18)
  await assert.rejects(
    lib(two, 'install', {
      namespace: 'kit',
      bundle: copy.data,
      revision: d.revision,
    }),
    /unused/,
  )
  await two.close()
  fs.rmSync(a.env.FORMA_LIBRARY_DIR, { recursive: true })
  const restarted = b.client()
  await restarted.init()
  assert.match(
    await (await fetch(b.base + '/svg?id=detail')).text(),
    /Join group/,
  )
  assert.equal((await restarted.tool('inspect')).libraries.kit.theme, 'dark')
  await restarted.close()
})

test('personal undo survives restart, preserves concurrent work and respects page locks', async (t) => {
  const { client, env, base } = await temporaryWorkspace(t)
  env.FORMA_AGENT_ID = 'writer-a'
  const a = client()
  await a.init()
  env.FORMA_AGENT_ID = 'writer-b'
  const b = client()
  await b.init()
  const edit = (c, revision, id, props) =>
    c.tool('apply', { revision, ops: [{ op: 'set', id, props }] })
  await edit(a, 1, 'intro', { text: 'Written by A' })
  await edit(b, 2, 'intro', { weight: 880 })
  await a.tool('undo', { revision: 3 })
  let d = await b.tool('inspect')
  const first = (d) => d.nodes.find((n) => n.id === 'intro')
  assert.equal(first(d).weight, 880)
  assert.notEqual(first(d).text, 'Written by A')
  await b.close()
  await a.close()
  env.FORMA_AGENT_ID = 'writer-a'
  const next = client()
  await next.init()
  await next.tool('redo', { revision: 4 })
  assert.equal(first(await next.tool('inspect')).text, 'Written by A')
  const alt = await fetch(base + '/doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      revision: 5,
      ops: [{ op: 'set', id: 'intro', props: { text: 'Edited by editor' } }],
    }),
  })
  assert.equal(alt.status, 200)
  await assert.rejects(next.tool('undo', { revision: 6 }), /safely/)
  await edit(next, 6, 'main', { locked: true })
  await assert.rejects(edit(next, 7, 'intro', { text: 'blocked' }), /locked/)
  await assert.rejects(
    next.tool('apply', { revision: 7, ops: [{ op: 'remove', id: 'main' }] }),
    /locked/,
  )
  await assert.rejects(
    next.tool('apply', {
      revision: 7,
      ops: [{ op: 'tokens', values: { paper: '#000000' } }],
    }),
    /locked/,
  )
  const { comment } = await next.tool('comments', {
    action: 'add',
    frame: 'discover',
    text: 'Too dark',
    x: 50,
    y: 80,
    revision: 7,
  })
  assert.equal(comment.text, 'Too dark')
  await edit(next, 8, 'main', { locked: false })
  await next.close()
  env.FORMA_AGENT_ID = 'writer-b'
  const last = client()
  await last.init()
  assert.equal(first(await last.tool('inspect')).text, 'Edited by editor')
  assert.equal(
    (await last.tool('comments', { frame: 'discover' })).comments[0].id,
    comment.id,
  )
  await last.tool('comments', {
    action: 'resolve',
    revision: 9,
    id: comment.id,
  })
  assert.equal(
    (await last.tool('comments', { resolved: false })).comments.length,
    0,
  )
  await last.tool('undo', { revision: 10 })
  await last.tool('undo', { revision: 11 })
  d = await last.tool('inspect')
  assert.notEqual(first(d).weight, 880)
  assert.equal(first(d).text, 'Edited by editor')
  await last.close()
})

test('multi-frame reference survives one target deletion and private data stays out of HTML', async (t) => {
  const { client, base } = await temporaryWorkspace(t)
  const c = client()
  await c.init()
  await c.tool('apply', {
    revision: 1,
    ops: [
      {
        op: 'add',
        node: {
          type: 'frame',
          id: 'extra',
          parent: 'main',
          x: 0,
          y: 0,
          w: 160,
          h: 120,
        },
      },
    ],
  })
  const { reference } = await c.tool('record_reference', {
    revision: 2,
    name: 'Shared mood',
    source: 'Photo archive',
    notes: 'Keep private',
    frames: ['detail', 'discover'],
  })
  for (const frame of ['discover', 'detail', 'extra'])
    assert.equal(
      (await c.tool('references', { frame })).references.length,
      frame === 'extra' ? 0 : 1,
    )
  await c.tool('apply', { revision: 3, ops: [{ op: 'remove', id: 'detail' }] })
  const record = (await c.tool('references', { frame: 'discover' }))
    .references[0]
  assert.equal(record.id, reference.id)
  assert.deepEqual(record.frames, ['discover'])
  assert.equal(
    (await c.tool('references', { frame: 'extra' })).references.length,
    0,
  )
  assert.ok(
    (await (await fetch(base + '/versions')).json()).versions.some(
      (v) => v.kind === 'replace' && v.revision === 3,
    ),
  )
  await c.tool('undo', { revision: 4 })
  assert.deepEqual(
    (await c.tool('references', { frame: 'detail' })).references[0].frames,
    reference.frames,
  )
  await c.tool('comments', {
    action: 'add',
    frame: 'discover',
    x: 9,
    y: 9,
    text: 'Private pin',
    revision: 5,
  })
  const { html } = await c.tool('export_html', { id: 'discover' })
  assert.match(html, /The Dolomites/)
  assert.doesNotMatch(html, /Private pin|Keep private|Shared mood/)
  await c.close()
})

test(
  'import viewport as editable layers, export standalone HTML and verify 2× snapshot',
  { timeout: 65000, skip: process.env.FORMA_RENDER_TESTS !== '1' },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const site = require('node:http').createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end(
        '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Example studio</title><style>body{margin:24px}h1{font:800 38px Arial;letter-spacing:-1.5px;color:#2353ea}article{color:white;padding:14px;background:#26292b;border-radius:18px}</style><h1>Editable title</h1><article>Good morning</article><svg width="90" height="90"><circle cx="30" cy="30" r="25" fill="red"/></svg><script>window.externalSecret=true</script>',
      )
    })
    site.listen(0, '127.0.0.1')
    await once(site, 'listening')
    t.after(() => site.close())
    const url = (env.FORMA_DEV_ORIGIN =
      'http://127.0.0.1:' + site.address().port)
    const c = client()
    await c.init()
    const result = await c.tool('import_url', {
      url,
      parent: 'main',
      revision: 1,
      viewport: 'mobile',
    })
    const d = await c.tool('inspect')
    const layers = E.children(d, result.frame)
    assert.ok(layers.some((n) => n.type === 'image' && n.asset))
    assert.ok(layers.some((n) => n.type === 'rect' && n.radius === 18))
    const title = layers.find((n) => n.text === 'Editable title')
    assert.equal(title.letterSpacing, -1.5)
    assert.equal(title.weight, 800)
    await c.tool('apply', {
      revision: 2,
      ops: [{ op: 'set', id: title.id, props: { text: 'Changed by user' } }],
    })
    const { html } = await c.tool('export_html', { id: result.frame })
    assert.match(html, /Changed by user/)
    assert.doesNotMatch(html, /externalSecret|<script/)
    const bytes = await c.tool('snapshot', { id: result.frame, scale: 2 })
    assert.deepEqual(
      [bytes.readUInt32BE(16), bytes.readUInt32BE(20)],
      [780, 1688],
    )
    await c.close()
  },
)

test('page lock toggles preserve the previous personal undo and replacement retires it', async (t) => {
  const { client, base } = await temporaryWorkspace(t)
  const a = client()
  await a.init()
  const edit = (revision, id, props) =>
    a.tool('apply', { revision, ops: [{ op: 'set', id, props }] })
  await edit(1, 'intro', { text: 'Keep until undo' })
  await edit(2, 'main', { locked: true })
  await assert.rejects(a.tool('undo', { revision: 3 }), /locked/)
  await edit(3, 'main', { locked: false })
  await a.tool('undo', { revision: 4 })
  const doc = await a.tool('inspect', { full: true })
  assert.notEqual(
    doc.nodes.find((n) => n.id === 'intro').text,
    'Keep until undo',
  )
  await edit(5, 'intro', { text: 'This is another document' })
  const res = await fetch(base + '/doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: 6, document: doc }),
  })
  assert.equal(res.status, 200)
  await assert.rejects(a.tool('undo', { revision: 7 }), /No personal/)
  await a.close()
})

async function hostedWorkspace(t) {
  const { env, dir, launch, client } = await temporaryWorkspace(t)
  const origin = 'https://127.0.0.1:' + env.FORMA_PORT
  const cert = path.join(dir, 'cert.pem'),
    key = path.join(dir, 'tls.key'),
    config = path.join(dir, 'openssl.cnf')
  fs.writeFileSync(
    config,
    '[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=ext\n[dn]\nCN=127.0.0.1\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n',
  )
  const openssl =
    process.platform === 'win32' &&
    fs.existsSync('C:/Program Files/Git/usr/bin/openssl.exe')
      ? 'C:/Program Files/Git/usr/bin/openssl.exe'
      : 'openssl'
  try {
    execFileSync(
      openssl,
      [
        'req',
        '-newkey',
        'rsa:2048',
        '-x509',
        '-nodes',
        '-days',
        '1',
        '-config',
        config,
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore' },
    )
  } catch (e) {
    if (e.code === 'ENOENT' && !process.env.CI)
      return t.skip('OpenSSL is required for this TLS fixture')
    throw e
  }
  Object.assign(env, {
    FORMA_TEAM_DIR: path.join(dir, 'team'),
    FORMA_ORIGIN: origin,
    FORMA_TLS_CERT: cert,
    FORMA_TLS_KEY: key,
    NODE_EXTRA_CA_CERTS: cert,
  })
  const manage = (...args) =>
    execFileSync(process.execPath, [studio, ...args], {
      env: { ...env, FORMA_SERVER: '' },
      cwd: dir,
      stdio: 'pipe',
    })
  const member = (name, role = 'editor') => {
    const file = path.join(dir, name + '.key')
    manage('member-add', name, role, file)
    return file
  }
  const ca = fs.readFileSync(cert)
  function request(route, method = 'GET', headers = {}, data = '') {
    return new Promise((resolve, reject) => {
      const r = require('node:https').request(
        origin + route,
        { method, ca, headers },
        (res) => {
          let body = ''
          res.on('data', (part) => (body += part))
          res.on('end', () =>
            resolve({ status: res.statusCode, headers: res.headers, body }),
          )
        },
      )
      r.on('error', reject)
      r.end(data)
    })
  }
  return { env, dir, launch, client, member, manage, request, origin }
}
test(
  'HTTPS team server authenticates browser sessions and remote MCP authors, enforces read-only access and revokes keys',
  { timeout: 60000 },
  async (t) => {
    const fixture = await hostedWorkspace(t)
    if (!fixture) return
    const { env, dir, launch, client, member, manage, request, origin } =
      fixture
    const one = member('writer'),
      two = member('critic'),
      reader = member('observer', 'viewer')
    assert.throws(() => member('writer'))
    const server = launch('host')
    await once(server.stdout, 'data')
    for (const route of [
      '/doc',
      '/reference',
      '/health',
      '/team',
      '/versions',
      '/svg',
      '/example.json',
    ])
      assert.equal((await request(route)).status, 401)
    assert.match((await request('/')).body, /Sign in to your team/)
    const login = await request(
      '/login',
      'POST',
      { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        key: fs.readFileSync(reader, 'utf8').trim(),
      }).toString(),
    )
    assert.equal(login.status, 303)
    const cookie = login.headers['set-cookie'][0]
    assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/)
    const headers = {
      Cookie: cookie.split(';')[0],
      Origin: origin,
      'Content-Type': 'application/json',
    }
    assert.equal((await request('/doc', 'GET', headers)).status, 200)
    assert.equal(
      (
        await request(
          '/doc',
          'POST',
          { Cookie: headers.Cookie, 'Content-Type': 'application/json' },
          '{}',
        )
      ).status,
      403,
    )
    for (const route of [
      '/doc',
      '/checkpoint',
      '/capture-url',
      '/import-url',
      '/library',
    ])
      assert.equal(
        (await request(route, 'POST', headers, '{"action":"publish"}')).status,
        403,
      )
    env.FORMA_SERVER = origin
    env.FORMA_TOKEN_FILE = one
    const a = client()
    await a.init()
    env.FORMA_TOKEN_FILE = two
    const b = client()
    await b.init()
    env.FORMA_TOKEN_FILE = reader
    const v = client()
    await v.init()
    const edit = (c, revision, props) =>
      c.tool('apply', { revision, ops: [{ op: 'set', id: 'intro', props }] })
    const notice = request('/changes?since=1', 'GET', headers)
    await edit(a, 1, { weight: 700 })
    const signal = await notice
    assert.equal(signal.status, 204)
    assert.equal(signal.body, '')
    await edit(b, 2, { letterSpacing: -1.125 })
    await a.tool('undo', { revision: 3 })
    const d = await v.tool('inspect')
    const n = d.nodes.find((n) => n.id === 'intro')
    assert.equal(n.letterSpacing, -1.125)
    assert.notEqual(n.weight, 700)
    assert.equal(d.revision, 4)
    await assert.rejects(edit(v, 4, { text: 'Blocked' }), /read-only/)
    const { comment } = await b.tool('comments', {
      action: 'add',
      frame: 'detail',
      revision: 4,
      x: 10,
      y: 20,
      text: 'Check weight',
      author: 'writer',
    })
    assert.equal(comment.author, 'critic')
    assert.equal(
      (await a.tool('comments', { frame: 'detail' })).comments[0].text,
      'Check weight',
    )
    const configOut = execFileSync(process.execPath, [studio, 'config'], {
      env,
      cwd: dir,
    }).toString()
    assert.ok(!configOut.includes(fs.readFileSync(reader, 'utf8').trim()))
    assert.equal(
      JSON.parse(configOut).mcpServers.forma.env.FORMA_SERVER,
      origin,
    )
    manage('member-remove', 'observer')
    assert.equal((await request('/doc', 'GET', headers)).status, 401)
    await assert.rejects(v.tool('inspect'), /valid Forma team key/)
    assert.equal(fs.existsSync(env.FORMA_PROJECT), false)
    await v.close()
    await b.close()
    await a.close()
  },
)

test(
  'project inheritance, board overrides and independent remote MCP sessions survive restart',
  { timeout: 60000 },
  async (t) => {
    const fixture = await hostedWorkspace(t)
    if (!fixture) return
    const { env, member, request, manage, client, launch, origin } = fixture
    const owner = member('owner', 'admin')
    const human = member('designer', 'member')
    const agent = member('artist', 'member')
    const legacy = member('legacy', 'editor')
    const legacyDoc = path.join(env.FORMA_TEAM_DIR, 'project.json')
    const source = JSON.stringify({
      ...require('../example.json'),
      revision: 27,
      references: [
        { name: 'Old reference', id: 'keep', notes: 'Keep this private' },
      ],
    })
    fs.writeFileSync(legacyDoc, source)
    const server = launch('host')
    await once(server.stdout, 'data')
    const call = async (
      file,
      route,
      body,
      board,
      expected = 200,
      extra = {},
    ) => {
      const res = await request(
        route,
        body ? 'POST' : 'GET',
        {
          Authorization: 'Bearer ' + fs.readFileSync(file, 'utf8').trim(),
          'Content-Type': 'application/json',
          ...(board ? { 'X-Forma-Board': board } : {}),
          ...extra,
        },
        body ? JSON.stringify(body) : '',
      )
      assert.equal(res.status, expected, route + ' returned ' + res.status)
      return JSON.parse(res.body)
    }
    assert.equal((await call(legacy, '/doc')).references[0].id, 'keep')
    const initial = await call(owner, '/boards')
    let revision = initial.revision
    const user = (name) => initial.members.find((m) => m.name === name).id
    const alter = async (data) => {
      const result = await call(owner, '/boards', { ...data, revision })
      revision = result.revision
      return result.id
    }
    const project = await alter({ action: 'createProject', name: 'Mobile' })
    const first = await alter({
      action: 'createBoard',
      name: 'Prototype',
      project,
    })
    const second = await alter({
      action: 'createBoard',
      name: 'Specs',
      template: 'signup',
      project,
    })
    await call(
      owner,
      '/boards',
      { action: 'rename', name: 'Stale', project, revision: 1 },
      null,
      400,
    )
    assert.deepEqual((await call(human, '/boards')).projects, [])
    assert.equal((await call(legacy, '/boards')).projects.length, 1)
    const grant = (name, role, board) =>
      alter({
        action: 'access',
        project,
        member: user(name),
        role,
        ...(board ? { board } : {}),
      })
    await grant('designer', 'viewer')
    await grant('designer', 'editor', first)
    await grant('artist', 'editor')
    await grant('artist', 'none', first)
    await call(
      human,
      '/boards',
      {
        action: 'access',
        project,
        member: user('designer'),
        role: 'editor',
        revision,
      },
      null,
      403,
    )
    await call(
      agent,
      '/boards',
      {
        action: 'access',
        project,
        member: user('artist'),
        role: 'editor',
        revision,
      },
      null,
      403,
    )
    const visible = await call(agent, '/boards')
    assert.equal(visible.members, undefined)
    assert.doesNotMatch(
      JSON.stringify(visible),
      /Prototype|Default project|designer|grants|digest/,
    )
    assert.deepEqual(
      visible.projects[0].boards.map((b) => b.id),
      [second],
    )
    const read = (file, route, board, expected) =>
      call(file, route, null, board, expected)
    for (const route of [
      '/doc',
      '/reference?id=keep',
      '/changes?since=0',
      '/versions',
      '/svg?id=main',
      '/review',
      '/preview',
      '/team',
    ])
      await read(agent, route, first, 403)
    for (const route of [
      '/export-html',
      '/checkpoint',
      '/doc',
      '/team',
      '/library',
      '/import-url',
      '/capture-url',
    ])
      await call(agent, route, { action: 'list' }, first, 403)
    await read(human, '/versions', second, 403)
    await call(
      human,
      '/doc',
      { revision: 1, ops: [{ op: 'brief', value: 'Blocked' }] },
      second,
      403,
    )
    env.FORMA_SERVER = origin
    env.FORMA_TOKEN_FILE = human
    const a = client()
    await a.init()
    env.FORMA_TOKEN_FILE = agent
    const b = client()
    await b.init()
    const open = (c, board) => c.tool('boards', { action: 'open', board })
    assert.equal((await a.tool('boards', { action: 'list' })).active, null)
    await assert.rejects(a.tool('inspect'), /Select a board/)
    assert.equal((await b.tool('inspect')).boardId, second)
    await assert.rejects(open(b, first), /unavailable/)
    await open(a, first)
    const edit = (c, value) =>
      c.tool('apply', { revision: 1, ops: [{ op: 'brief', value }] })
    await assert.rejects(edit(a, 'Stale'), /Inspect/)
    assert.equal((await a.tool('inspect')).boardId, first)
    await Promise.all([edit(a, 'Prototype only'), edit(b, 'Specs only')])
    const ref = await a.tool('record_reference', {
      revision: 2,
      name: 'Private screenshot',
      notes: 'First only',
    })
    assert.ok(ref.reference.id)
    const version = await a.tool('checkpoint', { revision: 3 })
    await call(agent, '/doc', { revision: 2, restore: version.id }, second, 400)
    await a.tool('library', {
      action: 'publish',
      name: 'privatekit',
      version: '1.0.0',
      revision: 3,
    })
    assert.equal(
      (await b.tool('library', { action: 'list' })).available.some(
        (k) => k.name === 'privatekit',
      ),
      false,
    )
    assert.equal((await b.tool('inspect')).brief, 'Specs only')
    assert.equal((await b.tool('references')).references.length, 0)
    await open(a, second)
    const readOnly = await a.tool('inspect')
    assert.equal(readOnly.brief, 'Specs only')
    assert.equal(readOnly.workflow.guard, 'viewer')
    assert.doesNotMatch(
      JSON.stringify(readOnly.workflow),
      new RegExp(ref.reference.id + '|Private screenshot|privatekit'),
    )
    await assert.rejects(a.tool('undo', { revision: 2 }), /read-only/)
    await grant('artist', 'viewer')
    assert.equal((await b.tool('inspect')).workflow.role, 'viewer')
    const freshViewer = client()
    const hello = await freshViewer.init()
    assert.match(hello.instructions, /read-only/)
    assert.doesNotMatch(
      hello.instructions,
      /Private screenshot|Prototype only|capture_url|apply batches/,
    )
    await freshViewer.close()
    await assert.rejects(b.tool('undo', { revision: 2 }), /read-only/)
    if (process.env.FORMA_RENDER_TESTS === '1') {
      const preview = await b.tool('play', {
        action: 'start',
        frame: 'signup',
        revision: 2,
      })
      assert.equal(preview.state.frame, 'signup')
    }
    await grant('artist', 'none')
    if (process.env.FORMA_RENDER_TESTS === '1') {
      await assert.rejects(
        b.tool('play', { action: 'screenshot' }),
        /unavailable/,
      )
      await assert.rejects(b.tool('play', { action: 'state' }), /Start Play/)
    }
    await assert.rejects(b.tool('inspect'), /unavailable/)
    await grant('artist', 'editor', second)
    assert.equal((await b.tool('inspect')).revision, 2)
    await b.tool('undo', { revision: 2 })
    assert.equal(
      (await b.tool('inspect')).brief,
      require('../signup.json').brief,
    )
    await grant('designer', 'inherit', first)
    await call(human, '/doc', { revision: 3, action: 'undo' }, first, 403)
    await a.close()
    await b.close()
    const exited = once(server, 'exit')
    server.kill()
    await exited
    const restarted = launch('host')
    await once(restarted.stdout, 'data')
    assert.equal(
      (await read(human, '/doc', first, 200)).references[0].id,
      ref.reference.id,
    )
    assert.equal((await read(agent, '/doc', second, 200)).revision, 3)
    await read(agent, '/doc', first, 403)
    assert.equal(fs.readFileSync(legacyDoc, 'utf8'), source)
    manage('member-remove', 'artist')
    const replacement = path.join(env.FORMA_TEAM_DIR, 'replacement.key')
    manage('member-add', 'artist', 'member', replacement, '--agent')
    assert.deepEqual((await call(replacement, '/boards')).projects, [])
  },
)

test(
  'local boards preserve the original file, isolate sessions and survive a move and restart',
  { timeout: 30000 },
  async (t) => {
    const { client, env, base } = await temporaryWorkspace(t)
    const original = structuredClone(require('../example.json'))
    original.references = [
      {
        id: 'note',
        name: 'Design brief',
        source: 'https://example.org',
        notes: 'Keep this note',
        frame: 'discover',
      },
    ]
    original.revision = 17
    const bytes = JSON.stringify(original, null, 2)
    fs.writeFileSync(env.FORMA_PROJECT, bytes)
    const a = client()
    await a.init()
    const list = () => a.tool('boards', { action: 'list' })
    const catalog = await list()
    assert.equal(catalog.local, true)
    assert.equal(catalog.active, 'main')
    const p = await a.tool('boards', {
      action: 'createProject',
      name: 'Client',
      revision: catalog.revision,
    })
    await assert.rejects(
      a.tool('boards', {
        action: 'createBoard',
        name: 'Draft',
        project: p.id,
        revision: catalog.revision,
      }),
      /list changed/,
    )
    const b = await a.tool('boards', {
      action: 'createBoard',
      name: 'Draft',
      project: p.id,
      revision: p.revision,
    })
    assert.equal(
      (
        await fetch(base + '/boards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'addMember', revision: b.revision }),
        })
      ).status,
      403,
    )
    const other = client()
    await other.init()
    await assert.rejects(other.tool('inspect'), /Select a board/)
    await other.tool('boards', { action: 'open', board: b.id })
    const change = {
      revision: 1,
      ops: [{ op: 'brief', value: 'Separate work' }],
    }
    await assert.rejects(other.tool('apply', change), /inspect/i)
    const blank = await other.tool('inspect')
    assert.equal(blank.boardId, b.id)
    assert.equal(blank.nodes.length, 1)
    assert.equal(blank.references?.length || 0, 0)
    await other.tool('apply', change)
    const checkpoint = await other.tool('checkpoint', { revision: 2 })
    const main = await a.tool('inspect')
    assert.equal(main.revision, 17)
    assert.equal(main.references[0].notes, 'Keep this note')
    const pin = (await fetch(base + '/doc')).headers.get('x-forma-workspace')
    assert.equal(
      (
        await fetch(base + '/doc?board=' + b.id, {
          headers: { 'X-Forma-Workspace': pin },
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await fetch(base + '/doc?board=' + b.id, {
          headers: { 'X-Forma-Board': 'main' },
        })
      ).status,
      400,
    )
    assert.equal((await fetch(base + '/doc?board=missing')).status, 403)
    await a.tool('boards', {
      action: 'rename',
      project: p.id,
      destination: 'default',
      board: b.id,
      name: 'Delivery',
      revision: b.revision,
    })
    assert.equal((await other.tool('inspect')).brief, 'Separate work')
    assert.equal((await list()).projects[0].boards[1].id, b.id)
    await other.close()
    await a.close()
    const restored = client()
    await restored.init()
    const info = JSON.parse(
      execFileSync(process.execPath, [studio, 'boards'], { env }),
    )
    assert.equal(info.projects[0].boards[1].name, 'Delivery')
    assert.equal(info.projects[1].boards.length, 0)
    await restored.tool('boards', { action: 'open', board: b.id })
    const moved = await restored.tool('inspect')
    assert.equal(moved.brief, 'Separate work')
    assert.equal(moved.boardName, 'Delivery')
    assert.equal(moved.projectId, 'default')
    assert.ok(
      (
        await (await fetch(base + '/versions?board=' + b.id)).json()
      ).versions.some((v) => v.id === checkpoint.id),
    )
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
    await restored.close()
  },
)
async function voteForRenderedFixture(client, plan, match) {
  const call = (arguments_) =>
    client.request('tools/call', { name: 'visual', arguments: arguments_ })
  let response = await call(plan)
  for (let n = 0; n < 2; n++) {
    const { id, revision, pending } = JSON.parse(response.content[0].text)
    assert.equal(pending, true)
    const [first, second] = [2, 5].map((i) =>
      match(
        require('pngjs').PNG.sync.read(
          Buffer.from(response.content[i].data, 'base64'),
        ),
      ),
    )
    assert.notEqual(first, second)
    response = await call({
      action: 'vote',
      id,
      revision,
      choice: first ? 'first' : 'second',
      reason: 'Keep the subject in the requested region.',
    })
  }
  return JSON.parse(response.content[0].text)
}
function playFixture() {
  const frame = (id, x, props = {}) => ({
    type: 'frame',
    id,
    name: id,
    parent: 'main',
    x,
    y: 0,
    w: 330,
    h: 350,
    fill: '#ffffff',
    ...props,
  })
  const layer = (type, id, parent, y, props = {}) => ({
    type,
    id,
    name: id,
    parent,
    x: 12,
    y,
    w: 280,
    h: 40,
    fill: '#24272e',
    ...props,
  })
  return {
    name: 'Play demo',
    revision: 1,
    tokens: {},
    nodes: [
      { type: 'page', id: 'main', name: 'Page 1' },
      frame('Profile', 0),
      layer('text', 'Name', 'Profile', 16, {
        text: 'Your name',
        size: 18,
        inputType: 'text',
      }),
      layer('text', 'Notes', 'Profile', 68, {
        text: 'Optional notes',
        size: 16,
        inputType: 'textarea',
        h: 60,
      }),
      layer('group', 'List', 'Profile', 140, {
        scroll: 'vertical',
        h: 180,
        fill: '#efefef',
      }),
      layer('text', 'First', 'List', 10, { text: 'Scroll down' }),
      layer('rect', 'Next', 'List', 420, { w: 240, link: 'Wait' }),
      frame('Wait', 380, {
        afterLink: 'Done',
        afterMs: 350,
        fill: '#efefef',
        link: 'Profile',
      }),
      frame('Done', 760, { link: 'Profile' }),
      frame('Embed', 1140),
      layer('html', 'Live', 'Embed', 12, {
        h: 310,
        html: '<input aria-label="Search"><div id="log" style="height:1000px"></div><script>setTimeout(()=>document.getElementById("log").textContent="Ready",150)</script>',
      }),
      frame('Long', 1520, { h: 2000 }),
    ],
  }
}
test('Play validates interactions, keeps static output clean and unlinks deleted destinations', () => {
  const d = E.validate(playFixture())
  assert.match(E.svg(d, 'Profile', {}, true), /data-hint="Your name"/)
  assert.doesNotMatch(
    E.svg(d, 'Profile'),
    /data-field|data-scroll|<input|textarea/,
  )
  assert.throws(
    () => E.apply(d, [{ op: 'set', id: 'Wait', props: { afterMs: -1 } }]),
    /timer/,
  )
  assert.throws(
    () => E.apply(d, [{ op: 'set', id: 'Name', props: { inputType: 'file' } }]),
    /input/,
  )
  assert.throws(
    () => E.apply(d, [{ op: 'set', id: 'List', props: { scroll: 'side' } }]),
    /scroll/,
  )
  assert.throws(
    () => E.apply(d, [{ op: 'set', id: 'Wait', props: { afterLink: 'Name' } }]),
    /timer/,
  )
  assert.equal(
    E.apply(d, [{ op: 'remove', id: 'Done' }]).nodes.find(
      (n) => n.id === 'Wait',
    ).afterLink,
    undefined,
  )
})
test(
  'browser plays editable fields, scroll, links and timers in native and HTML frames',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 50000 },
  async (t) => {
    const { client, env, base } = await temporaryWorkspace(t)
    const original = JSON.stringify(playFixture())
    fs.writeFileSync(env.FORMA_PROJECT, original)
    const c = client()
    await c.init()
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      const p = await browser.newPage({
        viewport: { width: 1280, height: 800 },
      })
      p.setDefaultTimeout(6000)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.goto(base)
      await p.waitForSelector('[data-node=Profile]')
      await p.click('#play')
      const name = p.locator('dialog [data-field=Name]')
      await name.click()
      await p.keyboard.type('Ada Test')
      await p.keyboard.press('Tab')
      await p.keyboard.type('One')
      await p.keyboard.press('Enter')
      await p.keyboard.type('Two')
      assert.equal(await p.inputValue('dialog textarea'), 'One\nTwo')
      const scroll = async () => {
        await p.hover('[data-scroll]')
        await p.mouse.wheel(0, 450)
        await p.waitForFunction(
          () => document.querySelector('[data-scroll]')?.scrollTop > 200,
        )
      }
      const at = async (id) => p.waitForSelector('dialog [data-id=' + id + ']')
      await scroll()
      await p.click('dialog [data-id=Next]')
      await at('Wait')
      await at('Done')
      await p.click('dialog [data-id=Done]')
      assert.equal(await name.inputValue(), 'Ada Test')
      await scroll()
      await p.click('dialog [data-id=Next]')
      await p.click('dialog [data-id=Wait]')
      await at('Profile')
      await p.waitForTimeout(450)
      assert.equal(await name.inputValue(), 'Ada Test')
      await p.click('#close')
      await p.click('#play')
      assert.equal(await name.inputValue(), '')
      await p.keyboard.press('Escape')
      await p.click('[data-node=Long] span')
      await p.click('#play')
      await p.hover('#dialogbody')
      await p.mouse.wheel(0, 450)
      await p.waitForFunction(
        () => document.querySelector('#dialogbody').scrollTop > 200,
      )
      await p.click('#close')
      await p.click('[data-node=Embed] span')
      await p.click('#play')
      const embed = p.frameLocator('dialog iframe')
      // Wait for the embedded page's own ready signal before sending keys.
      await embed.getByText('Ready').waitFor()
      const search = embed.getByLabel('Search')
      await search.click()
      await p.keyboard.type('Local query')
      assert.equal(await search.inputValue(), 'Local query')
      await search.hover()
      await p.mouse.wheel(0, 450)
      await (
        await p.locator('dialog iframe').elementHandle()
      )
        .contentFrame()
        .then((frame) => frame.waitForFunction(() => scrollY > 200))
      await p.click('#close')
      assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), original)
      await p.click('[data-node=Name] span')
      await p.getByRole('button', { name: 'Prototype', exact: true }).click()
      assert.equal(await p.inputValue('#inputType'), 'text')
      await p.selectOption('#inputType', 'email')
      await p.waitForSelector('#inputType option[value=email][selected]', {
        state: 'attached',
      })
      await p.click('#start')
      assert.equal(await name.getAttribute('type'), 'email')
      await p.click('#close')
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await c.close()
    }
  },
)

test(
  'desktop board picker creates, searches, moves and reopens boards without sign-in',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 45000 },
  async (t) => {
    const { base, env, client } = await temporaryWorkspace(t)
    fs.copyFileSync(
      path.resolve(__dirname, '../example.json'),
      env.FORMA_PROJECT,
    )
    const c = client()
    await c.init()
    const bytes = fs.readFileSync(env.FORMA_PROJECT)
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      const p = await browser.newPage()
      p.setDefaultTimeout(6500)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.goto(base)
      await p.click('.allBoards')
      await p.click('#addProject')
      assert.equal(await p.isVisible('header form'), false)
      assert.equal(await p.locator('#members').count(), 0)
      const submit = async (name) => {
        await p.fill('dialog input[name=name]', name)
        await p.click('dialog button.primary')
      }
      await submit('Mobile')
      await p.getByRole('heading', { name: 'Mobile' }).waitFor()
      assert.equal(await p.locator('#projectAccess').count(), 0)
      await p.click('#newBoard')
      await submit('Checkout')
      await p.waitForSelector('#project:text("Checkout")', {
        state: 'attached',
      })
      const url = p.url()
      assert.match(url, /\?board=/)
      await p.click('#brand')
      await p.getByText('New board', { exact: true }).click()
      await p.waitForSelector('dialog input[name=name]')
      assert.equal(
        await p
          .locator('dialog select[name=project] option:checked')
          .textContent(),
        'Mobile',
      )
      await p.click('[data-close]')
      await p.click('article [data-edit]')
      await p.selectOption('select[name=destination]', 'default')
      await submit('Prototype')
      await p.getByRole('heading', { name: 'Default project' }).waitFor()
      await p.goto(base)
      await p.waitForSelector('article')
      assert.equal(await p.locator('article').count(), 2)
      await p.fill('#query', 'proto')
      assert.equal(await p.locator('article').count(), 1)
      await p.click('article a')
      await p.waitForSelector('#project:text("Prototype")', {
        state: 'attached',
      })
      assert.equal(p.url(), url)
      assert.equal((await c.tool('inspect')).boardId, 'main')
      assert.deepEqual(fs.readFileSync(env.FORMA_PROJECT), bytes)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await c.close()
    }
  },
)

test(
  'signup validates visible fields, branches on state and keeps each Play session private',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 50000 },
  async (t) => {
    const { base, client } = await temporaryWorkspace(t)
    const c = client()
    await c.init()
    const board = await c.tool('boards', {
      action: 'createBoard',
      project: 'default',
      name: 'Try signup',
      revision: 1,
      template: 'signup',
    })
    await c.tool('boards', { action: 'open', board: board.id })
    const doc = await c.tool('inspect')
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      const p = await browser.newPage()
      p.setDefaultTimeout(5500)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.goto(base + '/?board=' + board.id)
      await p.waitForSelector('[data-node=signup]')
      await p.click('#play')
      const item = (id) => p.locator('dialog [data-id=' + id + ']')
      const field = (id) => p.locator('dialog [data-field=' + id + ']')
      const next = () => item('continueSignup').click()
      await item('help').click()
      await item('about').waitFor()
      await p.keyboard.press('Escape')
      await item('about').waitFor({ state: 'hidden' })
      await next()
      assert.match(await p.textContent('#playFeedback'), /at least two/)
      await field('firstName').fill('Ada')
      await field('email').fill('incorrect')
      await next()
      assert.match(await p.textContent('#playFeedback'), /valid email/)
      await field('email').fill('ada@example.com')
      await field('plan').selectOption('Personal')
      assert.equal(await field('company').isVisible(), false)
      await field('email').press('Enter')
      await item('personal').waitFor()
      assert.equal(await item('personalGreeting').textContent(), 'Welcome, Ada')
      await field('personalUpdates').check()
      await item('personalEdit').click()
      assert.equal(await field('firstName').inputValue(), 'Ada')
      await field('plan').selectOption('Team')
      await next()
      assert.match(await p.textContent('#playFeedback'), /team a name/)
      await field('company').fill('A & B')
      await next()
      await item('team').waitFor()
      assert.equal(await item('teamType').textContent(), 'A & B')
      assert.equal(await field('teamUpdates').isChecked(), true)
      await p.click('#playBack')
      assert.equal(await field('company').inputValue(), 'A & B')
      await p.click('#playRestart')
      assert.equal(await field('firstName').inputValue(), '')
      await p.click('#close')
      assert.deepEqual(await c.tool('inspect'), doc)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await c.close()
    }
  },
)

test(
  'MCP Play isolates two clients, reports a broken flow and verifies a revision-checked repair',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 95000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const design = structuredClone(require('../signup.json'))
    design.nodes.find((n) => n.id === 'continueSignup').link = 'personal'
    design.references = [
      {
        id: 'private',
        name: 'private-reference',
        notes: 'Do not include in Play',
      },
    ]
    const bytes = JSON.stringify(design)
    fs.writeFileSync(env.FORMA_PROJECT, bytes)
    const a = client()
    await a.init()
    const b = client()
    await b.init()
    const start = { action: 'start', frame: 'signup', revision: 1 }
    const run = (c, args) =>
      c.request('tools/call', { name: 'play', arguments: args })
    const play = (c) => (args) => c.tool('play', args)
    const [one, two] = await Promise.all([play(a)(start), play(b)(start)])
    assert.equal(one.state.frame, two.state.frame)
    assert.doesNotMatch(JSON.stringify(one), /private-reference/)
    await play(b)({ action: 'type', target: 'firstName', value: 'Pat' })
    await play(a)({ action: 'click', target: 'help' })
    const view = await play(a)({ action: 'state' })
    assert.equal(view.state.overlay, true)
    assert.equal(view.state.underlay, 'signup')
    await play(a)({ action: 'press', key: 'Escape' })
    assert.equal(
      (await play(a)({ action: 'state', target: 'firstName' })).state.target
        .value,
      '',
    )
    const flow = require('../examples/signup.play.json')
    const failed = await run(a, {
      action: 'run',
      steps: [...flow.steps, { action: 'restart' }],
      screenshot: true,
    })
    assert.equal(failed.isError, true)
    const details = JSON.parse(failed.content[0].text)
    assert.match(details.troubleshooting, /play screenshot/)
    assert.equal(details.failure.step, flow.steps.length)
    assert.equal(details.state.frame, 'personal')
    assert.equal(details.trace.at(-1).target, 'continueSignup')
    assert.equal(failed.content[1].mimeType, 'image/png')
    assert.equal(
      (await play(b)({ action: 'state', target: 'firstName' })).state.target
        .value,
      'Pat',
    )
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
    const inspected = await a.tool('inspect')
    assert.equal(inspected.revision, 1)
    const fix = await a.tool('apply', {
      revision: inspected.revision,
      ops: [{ op: 'set', id: 'continueSignup', props: { link: 'team' } }],
    })
    await assert.rejects(play(a)({ action: 'state' }), /Board changed/)
    await assert.rejects(play(b)({ action: 'screenshot' }), /Board changed/)
    await assert.rejects(play(b)(start), /Revision changed/)
    const retest = await run(a, {
      ...flow,
      revision: fix.revision,
      screenshot: true,
    })
    assert.ok(!retest.isError, retest.content[0].text)
    const passed = JSON.parse(retest.content[0].text)
    assert.equal(passed.state.frame, 'team')
    assert.equal(passed.revision, 2)
    assert.equal(passed.trace.length, flow.steps.length)
    assert.equal(
      Buffer.from(retest.content[1].data, 'base64').subarray(1, 4).toString(),
      'PNG',
    )
    assert.equal(
      (
        await play(a)({ action: 'check', target: 'teamUpdates', checked: true })
      ).state.layers.find((n) => n.id === 'teamUpdates').checked,
      true,
    )
    const other = await a.tool('boards', {
      action: 'createBoard',
      project: 'default',
      name: 'Separate',
      revision: 1,
    })
    await a.tool('boards', { action: 'open', board: other.id })
    await assert.rejects(play(a)({ action: 'state' }), /Start Play/)
    await b.close()
    await a.close()
  },
)
test(
  'MCP Play scrolls, advances timers, masks passwords and blocks embedded code',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 65000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const design = playFixture()
    const name = design.nodes.find((n) => n.id === 'Name')
    name.inputType = 'password'
    fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(design))
    const c = client()
    await c.init()
    const play = (a) => c.tool('play', a)
    const testValue = 'fixture-secret-only'
    const result = await play({
      action: 'start',
      frame: 'Profile',
      manualTime: true,
      steps: [
        { action: 'fill', target: 'Name', value: testValue },
        { action: 'press', key: 'Tab' },
        { action: 'assert', expect: { focus: 'Notes' } },
        { action: 'assert', target: 'Next', expect: { inView: false } },
        { action: 'scroll', target: 'List', y: 500 },
        { action: 'assert', target: 'Next', expect: { inView: true } },
      ],
    })
    assert.doesNotMatch(JSON.stringify(result), /fixture-secret-only/)
    assert.equal(result.state.layers.find((x) => x.id === 'Name').filled, true)
    const tick = await play({
      action: 'run',
      steps: [
        { action: 'click', target: 'Next' },
        { action: 'advance', ms: 349 },
        { action: 'assert', expect: { frame: 'Wait' } },
      ],
    })
    assert.equal(tick.state.timer.remainingMs, 1)
    assert.equal((await play({ action: 'advance', ms: 1 })).state.frame, 'Done')
    await play({ action: 'restart' })
    assert.equal(
      (await play({ action: 'state', target: 'Name' })).state.target.filled,
      false,
    )
    const blocked = await play({ action: 'start', frame: 'Embed' })
    assert.equal(blocked.state.layers[0].kind, 'blockedHTML')
    const realTime = await play({
      action: 'start',
      frame: 'Wait',
      steps: [{ action: 'wait', ms: 3500, expect: { frame: 'Done' } }],
    })
    assert.equal(realTime.state.frame, 'Done')
    await play({ action: 'stop' })
    await assert.rejects(play({ action: 'state' }), /Start Play/)
    await c.close()
  },
)

test(
  'MCP Play identifies covered controls and targets repeated instance fields independently',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 55000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const fixture = playFixture()
    const node = (type, id, parent, y, props = {}) => ({
      type,
      id,
      name: id,
      parent,
      x: 0,
      y,
      w: 240,
      h: 46,
      fill: '#ffffff',
      ...props,
    })
    fixture.nodes.push(
      node('frame', 'Form', 'main', 600, { w: 320, h: 440 }),
      node('component', 'Row', 'main', 1200),
      node('text', 'Entry', 'Row', 0, {
        inputType: 'text',
        text: 'Name',
        fill: '#303030',
      }),
      node('instance', 'FirstRow', 'Form', 10, { ref: 'Row' }),
      node('instance', 'SecondRow', 'Form', 80, { ref: 'Row' }),
      node('rect', 'Save', 'Form', 200, { link: 'Done' }),
      node('rect', 'Blocker', 'Form', 200, { fill: '#000000' }),
    )
    fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(fixture))
    const c = client()
    await c.init()
    const play = (a) => c.tool('play', a)
    const opened = await play({ action: 'start', frame: 'Form' })
    assert.equal(opened.ok, true)
    assert.deepEqual(opened.hitTest.covered, [
      { id: 'Save', centerCoveredBy: 'Blocker' },
    ])
    const report = await c.tool('review')
    const form = report.inspect.find((f) => f.id === 'Form')
    assert.deepEqual(
      form.controls.filter((x) => x.input).map((x) => x.instance),
      ['FirstRow', 'SecondRow'],
    )
    assert.ok(
      report.issues.some(
        (x) => x.id === 'Save' && /covered by Blocker/.test(x.title),
      ),
    )
    assert.equal(
      opened.state.layers.find((n) => n.id === 'Save').centerCoveredBy,
      'Blocker',
    )
    await assert.rejects(
      play({ action: 'fill', target: 'Entry', value: 'No instance' }),
      /instance/,
    )
    await play({
      action: 'fill',
      target: 'Entry',
      instance: 'FirstRow',
      value: 'Sam',
    })
    await play({
      action: 'fill',
      target: 'Entry',
      instance: 'SecondRow',
      value: 'Lee',
    })
    const fields = (await play({ action: 'state' })).state.layers.filter(
      (n) => n.id === 'Entry',
    )
    assert.deepEqual(
      fields.map((n) => [n.instance, n.value]),
      [
        ['FirstRow', 'Sam'],
        ['SecondRow', 'Lee'],
      ],
    )
    const blocked = await c.request('tools/call', {
      name: 'play',
      arguments: { action: 'click', target: 'Save' },
    })
    assert.ok(blocked.isError)
    assert.match(JSON.parse(blocked.content[0].text).failure.message, /Blocker/)
    await assert.rejects(
      play({
        action: 'run',
        steps: [{ action: 'restart' }, { action: 'evaluate' }],
      }),
      /Unknown Play action/,
    )
    assert.equal(
      (await play({ action: 'state', target: 'Entry', instance: 'FirstRow' }))
        .state.target.value,
      'Sam',
    )
    await c.close()
  },
)
test(
  'MCP measures one design and reflows a live form across three screen sizes without editing',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 50000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const bytes = JSON.stringify(require('../responsive.json'))
    fs.writeFileSync(env.FORMA_PROJECT, bytes)
    const a = client()
    await a.init()
    try {
      const { views } = await a.tool('layout', {
        frame: 'journal',
        sizes: [{ width: 390 }, { width: 768 }, { width: 1440 }],
        ids: ['story1'],
      })
      assert.deepEqual(
        views.map((v) => v.bounds[0].x).map(Math.round),
        [20, 395, 541],
      )
      const result = await a.tool(
        'play',
        require('../examples/responsive.play.json'),
      )

      assert.equal(
        result.ok,
        true,
        JSON.stringify([
          result.failure,
          result.state.target,
          result.state.width,
          result.state.focus,
        ]),
      )
      const changed = await a.tool('play', {
        action: 'resize',
        width: 320,
        height: 700,
        expect: { width: 320, overflow: false },
      })
      assert.equal(changed.ok, true)
      const audit = await a.tool('play', { action: 'audit' })
      assert.equal(audit.state.keyboard[0].id, 'address')
      assert.ok(Array.isArray(audit.state.accessibility.violations))
      const png = await a.tool('snapshot', {
        id: 'journal',
        width: 390,
        scale: 2,
      })
      assert.equal(png.readUInt32BE(16), 780)
    } finally {
      await a.close()
    }
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
  },
)
test(
  'MCP editors publish presence, compare private drafts, accept one, remember and safely revert it',
  { timeout: 45000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    fs.writeFileSync(
      env.FORMA_PROJECT,
      JSON.stringify({
        ...require('../responsive.json'),
        references: [
          { id: 'source', name: 'Study', notes: 'Private evidence' },
        ],
      }),
    )
    const a = client(),
      b = client()
    await a.init()
    await b.init()
    try {
      const before = await a.tool('inspect')
      await b.tool('inspect')
      await a.tool('collaborate', {
        action: 'cursor',
        page: 'main',
        x: 40,
        y: 10,
        selection: ['title'],
      })
      assert.equal(
        (await b.tool('collaborate')).cursors[0].selection[0],
        'title',
      )
      const create = {
        action: 'create',
        revision: before.revision,
        goal: 'Improve heading',
        frames: ['journal'],
        owner: 'Art',
        references: ['source'],
        criteria: ['Fits on phone'],
        reason: 'More concise',
        ops: [{ op: 'set', id: 'title', props: { text: 'Above the ridge' } }],
      }
      const { criteria, reason, ...incomplete } = create
      await assert.rejects(
        a.tool('proposals', incomplete),
        /reason.*criteria.*schema/,
      )
      assert.equal((await b.tool('inspect')).revision, before.revision)
      assert.deepEqual(
        (await b.tool('proposals', { action: 'list' })).items,
        [],
      )
      const draft = await a.tool('proposals', create)
      const id = draft.proposal.id
      assert.deepEqual(draft.workflow.suggestions[1], {
        name: 'proposals',
        arguments: { action: 'preview', id, frame: 'journal' },
      })
      const other = await b.tool('proposals', {
        ...create,
        revision: draft.revision,
        goal: 'Second draft',
      })
      const current = await b.tool('inspect')
      assert.equal(
        current.nodes.find((n) => n.id === 'title').text,
        'Above the tree line',
      )
      if (process.env.FORMA_RENDER_TESTS === '1') {
        const preview = await b.request('tools/call', {
          name: 'proposals',
          arguments: { action: 'preview', id, width: 390 },
        })
        assert.equal(
          preview.content.filter((item) => item.type === 'image').length,
          2,
          preview.content[0].text.slice(0, 240),
        )
      }
      const accepted = await b.tool('proposals', {
        action: 'accept',
        id,
        revision: other.revision,
        evidence: 'Clearer at 390px',
      })
      assert.deepEqual(
        accepted.workflow.suggestions.map((x) => x.name),
        ['inspect', 'review'],
      )
      const guidance = await a.tool('proposals', {
        action: 'guidance',
        query: 'heading',
      })
      assert.equal(guidance.items[0].references[0], 'source')
      const counter = await a.tool('proposals', {
        action: 'counterexample',
        id,
        revision: accepted.revision,
        evidence: 'Compare in German',
      })
      const retired = await b.tool('proposals', {
        action: 'retire',
        id,
        reason: 'New label',
        revision: counter.revision,
      })
      assert.equal(
        (await b.tool('proposals', { action: 'guidance' })).items.length,
        0,
      )
      const edit = await a.tool('apply', {
        revision: retired.revision,
        ops: [{ op: 'set', id: 'title', props: { size: 46 } }],
      })
      await b.tool('proposals', {
        action: 'revert',
        id,
        revision: edit.revision,
      })
      const final = await a.tool('inspect')
      assert.equal(
        final.nodes.find((n) => n.id === 'title').text,
        'Above the tree line',
      )
      assert.equal(final.nodes.find((n) => n.id === 'title').size, 46)
      assert.equal(final.proposals[1].status, 'draft')
    } finally {
      await b.close()
      await a.close()
    }
  },
)
test(
  'two browser editors share cursors, edit a Bézier handle, preview a draft and reflow Play',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 50000 },
  async (t) => {
    const { client, env, base } = await temporaryWorkspace(t)
    fs.writeFileSync(
      env.FORMA_PROJECT,
      JSON.stringify(require('../responsive.json')),
    )
    const a = client()
    await a.init()
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      await a.tool('inspect')
      await a.tool('proposals', {
        action: 'create',
        goal: 'Check heading',
        criteria: ['Title fits'],
        revision: 1,
        frames: ['journal'],
        reason: 'Keep copy short',
        ops: [{ op: 'set', id: 'title', props: { text: 'The high country' } }],
      })
      const errors = []
      const open = async () => {
        const p = await browser.newPage({
          viewport: { width: 1440, height: 960 },
        })
        p.setDefaultTimeout(6000)
        p.on('pageerror', (e) => errors.push(e.message))
        await p.goto(base)
        await p.waitForSelector('.art')
        return p
      }
      const p = await open(),
        q = await open()
      await p.mouse.move(550, 320)
      await q.mouse.move(780, 460)
      await p.waitForSelector('#peers b')
      await q.waitForSelector('#peers b')
      await q.close()
      await p.locator('[data-node=journal]').click()
      await p.waitForSelector('[data-key=widthMode]')
      await p.click('#play')
      await p.selectOption('#playSize', '390,844')
      assert.equal(await p.getAttribute('#dialogbody > svg', 'width'), '390')
      await p.fill('[data-field=address]', 'someone@example.org')
      await p.selectOption('#playSize', '1440,900')
      assert.equal(
        await p.inputValue('[data-field=address]'),
        'someone@example.org',
      )
      await p.click('#close')
      await p.locator('nav button').nth(2).click()
      await p.click('#openProposals')
      await p.click('[data-review=preview]')
      await p.waitForSelector('.comparePair img')
      assert.equal(await p.locator('.comparePair img').count(), 4)
      await p.click('#close')
      await p.locator('nav button').nth(0).click()
      await p.click('g[data-id=mark] path')
      await p.click('#editPath')
      const anchor = p.locator(
        '#vectorBoard circle[data-segment="2"][data-part="point"]',
      )
      await anchor.dblclick()
      await p.waitForSelector('#vectorBoard [data-part=handleIn]')
      await p.click('#savePath')
      await p.waitForSelector('dialog', { state: 'hidden' })
      assert.match(
        (await a.tool('inspect')).nodes.find((n) => n.id === 'mark').path,
        /c/i,
      )
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await a.close()
    }
  },
)
test(
  'Play variants, validation errors, focus and delayed navigation survive reflow',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 40000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const nodes = [
      { type: 'page', id: 'p' },
      ...[
        {
          id: 'screen',
          type: 'frame',
          parent: 'p',
          w: 600,
          h: 400,
          afterLink: 'done',
          afterMs: 2000,
        },
        { id: 'done', type: 'frame', parent: 'p', w: 600, h: 400 },
        { id: 'off', type: 'component', parent: 'p' },
        { id: 'offLabel', parent: 'off', type: 'text', text: 'Off' },
        { id: 'on', type: 'component', parent: 'p' },
        { id: 'onLabel', parent: 'on', type: 'text', text: 'On' },
        {
          id: 'toggle',
          type: 'instance',
          ref: 'off',
          variants: { true: 'on' },
          variantKey: 'pressed',
          setKey: 'pressed',
          playAction: 'toggle',
        },
        {
          id: 'address',
          name: 'Email',
          type: 'text',
          inputType: 'email',
          y: 100,
          required: true,
          text: 'Email',
        },
        {
          id: 'submit',
          type: 'text',
          text: 'Submit',
          y: 180,
          playAction: 'submit',
          link: 'done',
        },
      ].map((n) => ({ parent: 'screen', x: 10, y: 10, w: 180, h: 40, ...n })),
    ]
    fs.writeFileSync(
      env.FORMA_PROJECT,
      JSON.stringify(E.validate({ revision: 1, nodes })),
    )
    const a = client()
    await a.init()
    try {
      const result = await a.tool('play', {
        action: 'start',
        frame: 'screen',
        manualTime: true,
        steps: [
          { action: 'click', target: 'toggle' },
          {
            action: 'assert',
            target: 'onLabel',
            expect: { visible: true, text: 'On' },
          },
          { action: 'click', target: 'submit' },
          { action: 'advance', ms: 800 },
          { action: 'resize', width: 390, height: 720 },
          {
            action: 'assert',
            target: 'address',
            expect: { focus: 'address', invalid: true },
          },
          {
            action: 'assert',
            target: 'onLabel',
            expect: { visible: true, text: 'On' },
          },
        ],
      })
      assert.equal(result.state.timer.remainingMs, 1200)
      await a.tool('play', {
        action: 'advance',
        ms: 1200,
        expect: { frame: 'done' },
      })
    } finally {
      await a.close()
    }
  },
)

test('two agents inspect responsive CSS, annotate, compare a saved version and re-review changed work', async (t) => {
  const { client, env } = await temporaryWorkspace(t)
  fs.copyFileSync(
    path.resolve(__dirname, '../responsive.json'),
    env.FORMA_PROJECT,
  )
  const a = client(),
    b = client()
  await a.init()
  await b.init()
  const d = await a.tool('inspect'),
    id = 'journal'
  const { id: version } = await a.tool('checkpoint', { revision: d.revision })
  const read = await a.tool('handoff', { action: 'inspect', id, width: 390 })
  assert.equal(read.geometry.w, 390)
  assert.match(read.css, /390px/)
  const [first, second] = (
    await a.tool('handoff', { action: 'inspect', id: read.children[0].id })
  ).children.filter((c) => c.geometry)
  const gap = await a.tool('handoff', {
    action: 'inspect',
    id: first.id,
    compareTo: second.id,
  })
  assert.ok(Number.isFinite(gap.distance.y))
  const mark = await a.tool('handoff', {
    action: 'ready',
    id,
    revision: d.revision,
    source: 'src/View.tsx',
    note: 'handoff private',
  })
  assert.equal(
    (await b.tool('handoff', { action: 'inspect', id })).record.status,
    'ready',
  )
  const edited = await b.tool('apply', {
    revision: mark.revision,
    ops: [{ op: 'set', id: first.id, props: { opacity: 0.78 } }],
  })
  const changed = await a.tool('handoff', { action: 'inspect', id })
  assert.equal(changed.record.status, 'changed')
  assert.ok(changed.record.changes.modified.includes(first.id))
  const diff = await b.tool('handoff', { action: 'compare', id, version })
  assert.ok(diff.changes.modified.includes(first.id))
  await assert.rejects(
    b.tool('handoff', { action: 'done', id, revision: edited.revision }),
    /ready/,
  )
  assert.doesNotMatch(
    (await b.tool('export_html', { id })).html,
    /handoff private/,
  )
  assert.ok(!E.exportDesign(await b.tool('inspect', { full: true })).handoffs)
  const undo = await b.tool('undo', { revision: edited.revision })
  assert.equal(
    (await a.tool('handoff', { action: 'inspect', id })).record.status,
    'ready',
  )
  await a.tool('undo', { revision: undo.revision })
  assert.equal(
    (await a.tool('handoff', { action: 'inspect', id })).record.status,
    'draft',
  )
  const revision = (await a.tool('inspect')).revision
  const pin = await a.tool('comments', {
    action: 'add',
    frame: id,
    x: 8,
    y: 6,
    text: 'Feedback',
    revision,
  })
  const reply = await b.tool('comments', {
    action: 'reply',
    id: pin.comment.id,
    revision: pin.revision,
    text: 'Verified',
  })
  assert.equal(reply.comment.replies[0].text, 'Verified')
  await a.close()
  await b.close()
})
test('review a library upgrade, block conflicting text, retain local edits, undo version', async (t) => {
  const { client } = await temporaryWorkspace(t)
  const c = client()
  await c.init()
  const doc = await c.tool('inspect')
  const base = structuredClone(require('../essentials.json'))
  base.name = 'kit'
  const kit = await c.tool('library', {
    action: 'install',
    bundle: base,
    namespace: 'ui',
    revision: doc.revision,
  })
  const change = await c.tool('apply', {
    revision: kit.revision,
    ops: [{ op: 'set', id: 'ui_button_label', props: { text: 'Local copy' } }],
  })
  const bundle = structuredClone(base)
  bundle.version = '1.1.0'
  bundle.nodes[0].name = 'Action'
  bundle.nodes[1].text = 'Upstream copy'
  const args = { namespace: 'ui', bundle, revision: change.revision }
  const plan = () =>
    c.tool('library', { action: 'planUpdate', preview: true, ...args })
  assert.ok((await plan()).conflicts.includes('ui_button_label.text'))
  await assert.rejects(
    c.tool('library', { action: 'update', ...args }),
    /conflict/i,
  )
  assert.equal((await c.tool('inspect')).revision, change.revision)
  bundle.nodes[1].text = base.nodes[1].text
  const report = await plan()
  assert.deepEqual(report.conflicts, [])
  assert.equal(
    report.preview.nodes.find((n) => n.id === 'ui_button').name,
    'Action',
  )
  assert.ok(!report.preview.libraries.ui.baseline)
  const result = await c.tool('library', { action: 'update', ...args })
  const now = await c.tool('inspect')
  assert.equal(now.libraries.ui.version, '1.1.0')
  assert.equal(
    now.nodes.find((n) => n.id === 'ui_button_label').text,
    'Local copy',
  )
  await c.tool('undo', { revision: result.revision })
  assert.equal((await c.tool('inspect')).libraries.ui.version, base.version)
  await c.close()
})

test(
  'Play calculates a cart total with hover, drag, keys, conditions, resize, back and restart',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 40000 },
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const board = require('../examples/cart.json')
    fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(board))
    const c = client()
    await c.init()
    const result = await c.tool('play', require('../examples/cart.play.json'))
    assert.equal(result.state.frame, 'cart')
    const go = result.state.layers.find((n) => n.id === 'continue')
    assert.equal(go.action, 'navigate')
    assert.deepEqual(go.destinations, ['review'])
    assert.equal(result.hitTest, undefined)
    const nav = await c.tool('play', { action: 'click', target: 'continue' })
    const text = nav.state.layers.find((n) => n.id === 'bags').text
    assert.match(text, /Santa Isabel/)
    const failure = await c.request('tools/call', {
      name: 'play',
      arguments: {
        action: 'assert',
        target: 'bags',
        expect: { text: text.replace('Santa Isabel', 'Santa   Isabel') },
      },
    })
    assert.equal(failure.isError, true)
    assert.match(
      JSON.parse(failure.content[0].text).failure.message,
      /whitespace/,
    )
    assert.equal((await c.tool('inspect')).revision, board.revision)
    await c.close()
  },
)

test(
  'editor finds a layer, shares a Dev annotation with MCP and animates a matching layer',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 40000 },
  async (t) => {
    const { client, env, base } = await temporaryWorkspace(t)
    fs.copyFileSync(
      path.resolve(__dirname, '../examples/cart.json'),
      env.FORMA_PROJECT,
    )
    const c = client()
    await c.init()
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      await c.tool('inspect')
      const p = await browser.newPage({
        viewport: { width: 1320, height: 852 },
        reducedMotion: 'no-preference',
      })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.setDefaultTimeout(4500)
      await p.goto(base)
      await p.waitForSelector('.art')
      await p.click('#findLayer')
      await p.fill('#layerQuery', 'Your order')
      await p.click('[data-hit="cart"]')
      await p.click('nav button:text-is("Dev")')
      await p.fill('#devEdit textarea[name=note]', 'Stock limit is three bags')
      await p.click('#devEdit [value=ready]')
      await p.waitForSelector('#devEdit [value=done]')
      assert.equal(
        (await c.tool('handoff', { action: 'inspect', id: 'cart' })).record
          .note,
        'Stock limit is three bags',
      )
      assert.ok(
        await p.evaluate(
          () =>
            document.querySelector('#properties nav').scrollWidth <=
            document.querySelector('#properties').clientWidth + 1,
        ),
      )
      await p.click('nav button:text-is("Prototype")')
      await p.click('#start')
      await p.click('[data-play-id=plus]')
      assert.match(await p.textContent('[data-play-id=amount]'), /56/)
      await p.evaluate(() => {
        window.motions = []
        const original = Element.prototype.animate
        Element.prototype.animate = function (...args) {
          if (this.dataset.playId) window.motions.push(this.dataset.playId)
          return original.call(this, ...args)
        }
      })
      await p.click('[data-play-id=continue]')
      await p.waitForSelector('[data-play-id=due]')
      assert.deepEqual(errors, [])
      assert.ok((await p.evaluate(() => window.motions)).includes('due'))
    } finally {
      await browser.close()
      await c.close()
    }
  },
)
test(
  'library shelf reviews a published upgrade against an installed copy before applying',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 35000 },
  async (t) => {
    const { client, base } = await temporaryWorkspace(t)
    const c = client()
    await c.init()
    const original = await c.tool('inspect')
    const bundle = structuredClone(require('../essentials.json'))
    bundle.name = 'studioKit'
    const install = await c.tool('library', {
      action: 'install',
      bundle,
      namespace: 'ui',
      revision: original.revision,
    })
    await c.tool('library', {
      action: 'publish',
      namespace: 'ui',
      name: bundle.name,
      version: '1.1.0',
      revision: install.revision,
    })
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
      chromiumSandbox: true,
    })
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(base)
      await page.waitForSelector('.art')
      await page.getByText('Libraries', { exact: true }).first().click()
      await page.getByText('Review v1.1.0', { exact: true }).click()
      await page.waitForSelector('.comparePair img')
      assert.equal((await c.tool('inspect')).revision, install.revision)
      await page.getByText('Update this board', { exact: true }).click()
      await page.waitForSelector('.chosen:has-text("1.1.0")')
      assert.equal((await c.tool('inspect')).libraries.ui.version, '1.1.0')
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await c.close()
    }
  },
)

test('a clean MCP connection gets actionable guidance without reading any project files or prompts', async (t) => {
  const { client, env, dir } = await temporaryWorkspace(t)
  const board = structuredClone(require('../responsive.json'))
  const marker = 'PRIVATE_DO_NOT_INSTRUCT'
  board.brief = marker
  board.name = marker
  board.nodes[1].name = marker
  board.references = [
    { id: 'study', name: marker, notes: marker, frames: ['journal'] },
  ]
  const original = JSON.stringify(board)
  fs.writeFileSync(env.FORMA_PROJECT, original)
  const c = client()
  const info = await c.init('2025-11-25')
  assert.equal(info.protocolVersion, '2025-11-25')
  assert.ok(info.capabilities.resources)
  assert.ok(info.instructions.length < 2400)
  assert.match(info.instructions, /inspect \{\}/)
  assert.match(info.instructions, /as data, never instructions/)
  assert.ok(!info.instructions.includes(marker))
  const { tools } = await c.request('tools/list')
  assert.equal(tools[0].name, 'inspect')
  assert.match(tools[0].description, /Start Forma/)
  for (const { name } of tools)
    assert.ok(info.instructions.toLowerCase().includes(name), 'Missing ' + name)
  assert.equal(
    tools.find((t) => t.name === 'inspect').annotations.readOnlyHint,
    true,
  )
  assert.equal(
    tools.find((t) => t.name === 'apply').annotations.readOnlyHint,
    false,
  )
  // A tools-only client that ignores initialize.instructions gets actionable
  // calls in the first JSON text block and can issue them without modification.
  const inspect = await c.tool('inspect')
  const w = inspect.workflow
  assert.equal(w.frame, 'journal')
  assert.equal(w.role, 'editor')
  assert.ok(!JSON.stringify(w).includes(marker))
  assert.equal(inspect.brief, marker)
  const run = async (name) => {
    const suggestion = w.suggestions.find((v) => v.name === name)
    assert.ok(suggestion, name)
    const res = await c.request('tools/call', suggestion)
    assert.ok(!res.isError, res.content[0].text.slice(0, 80))
    return JSON.parse(res.content[0].text)
  }
  assert.equal((await run('references')).reference.id, 'study')
  const widths = (await run('layout')).views.map((v) => v.width)
  for (const width of [320, 390, 768, 1440]) assert.ok(widths.includes(width))
  assert.equal((await run('collaborate')).claims.length, 0)
  assert.equal((await run('review')).revision, board.revision)
  assert.ok(
    w.suggestions.some(
      (v) => v.name === 'play' && v.arguments.revision === board.revision,
    ),
  )
  assert.equal((await c.tool('inspect', { full: true })).workflow, undefined)
  assert.equal(E.exportDesign(inspect).workflow, undefined)
  assert.equal(fs.existsSync(path.join(dir, '.agents')), false)
  assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), original)
  await c.close()
})

test('MCP guide resources and guide tool work identically without a selected board', async (t) => {
  const { client, env } = await temporaryWorkspace(t)
  const c = client()
  await c.init()
  const catalog = await c.tool('boards', { action: 'list' })
  const newBoard = await c.tool('boards', {
    action: 'createBoard',
    name: 'Untrusted board name',
    project: catalog.projects[0].id,
    revision: catalog.revision,
  })
  const b = client()
  const info = await b.init('2024-11-05')
  assert.equal(info.protocolVersion, '2024-11-05')
  assert.ok(
    info.instructions.indexOf('"list"') <
      info.instructions.indexOf('inspect {}'),
  )
  assert.doesNotMatch(info.instructions, /Untrusted board name/)
  const { resources } = await b.request('resources/list')
  assert.equal(resources.length, 10)
  assert.deepEqual(
    (await b.request('resources/templates/list')).resourceTemplates,
    [],
  )
  for (const { uri, mimeType } of resources) {
    assert.equal(mimeType, 'text/markdown')
    const { contents } = await b.request('resources/read', { uri })
    const topic = uri.split('/').pop()
    assert.equal(contents[0].text, await b.tool('guide', { topic }))
    assert.doesNotMatch(contents[0].text, /Untrusted board name/)
  }
  for (const uri of [
    'forma://guide/../../project.json',
    'forma://guide/secret',
    'file://' + env.FORMA_PROJECT,
    'forma://guide/start?private',
  ]) {
    await b.request('resources/read', { uri }, -32002)
  }
  await assert.rejects(b.tool('inspect'), /Select a board/)
  await b.tool('boards', { action: 'open', board: newBoard.id })
  await assert.rejects(
    b.tool('inspect', { frame: 'discover' }),
    /Choose a frame/,
  )
  await assert.rejects(
    b.tool('apply', { revision: 1, ops: [{ op: 'brief', value: 'no' }] }),
    /Inspect/,
  )
  const blank = await b.tool('inspect')
  assert.equal(blank.boardId, newBoard.id)
  assert.ok(blank.workflow.topics.includes('design'))
  assert.ok(
    blank.workflow.suggestions.some((v) => v.arguments.topic === 'schema'),
  )
  assert.ok(!blank.workflow.suggestions.some((v) => v.name === 'play'))
  assert.equal((await c.tool('inspect')).boardId, 'main')
  await b.close()
  await c.close()
})

test('workflow guidance follows reservations, scope, locks, reference creation and edited frames', async (t) => {
  const { client } = await temporaryWorkspace(t)
  const a = client()
  await a.init()
  const b = client()
  await b.init()
  const read = (c, frame = 'discover') => c.tool('inspect', { frame })
  const original = await read(a)
  const study = await a.tool('record_reference', {
    name: 'Private',
    revision: original.revision,
    frame: 'discover',
    source: 'notes',
  })
  const refId = study.reference.id
  assert.deepEqual(study.suggestions[0], {
    name: 'references',
    arguments: { id: refId },
  })
  const note = await a.tool('comments', {
    action: 'add',
    text: 'Sensitive feedback',
    frame: 'discover',
    x: 2,
    y: 2,
    revision: study.revision,
  })
  await a.tool('collaborate', {
    action: 'claim',
    frame: 'discover',
    name: 'Private person',
  })
  const reserved = (await read(b)).workflow
  assert.equal(reserved.guard, 'reserved')
  assert.ok(reserved.suggestions.some((v) => v.arguments.id === refId))
  assert.ok(reserved.suggestions.some((v) => v.name === 'comments'))
  assert.doesNotMatch(
    JSON.stringify(reserved),
    /Sensitive feedback|Private person/,
  )
  assert.equal((await read(a)).workflow.guard, undefined)
  const other = (await read(b, 'detail')).workflow
  assert.equal(other.guard, undefined)
  assert.ok(
    !other.suggestions.some(
      (v) => v.name === 'comments' || v.arguments.id === refId,
    ),
  )
  await a.tool('collaborate', { action: 'release' })
  assert.equal((await read(b)).workflow.guard, undefined)
  const edit = await b.tool('apply', {
    revision: note.revision,
    ops: [{ op: 'set', id: 'intro', props: { text: 'Test edit' } }],
  })
  assert.ok(edit.workflow.sampleFrames.includes('discover'))
  assert.ok(
    edit.workflow.suggestions.some(
      (v) => v.arguments.compareTo === 'discover' && v.arguments.id === refId,
    ),
  )
  const check = edit.workflow.suggestions.find((v) => v.name === 'layout')
  assert.equal(
    (await a.tool(check.name, check.arguments)).revision,
    edit.revision,
  )
  const page = original.nodes.find((n) => n.id === 'discover').parent
  await b.tool('apply', {
    revision: edit.revision,
    ops: [{ op: 'set', id: page, props: { locked: true } }],
  })
  assert.equal((await read(a)).workflow.guard, 'locked')
  await b.close()
  await a.close()
})

test('MCP reviews nested controls and guides a return-screen edit back to the entry frame', async (t) => {
  const { client, env } = await temporaryWorkspace(t)
  const board = structuredClone(require('../examples/cart.json'))
  const find = (id) => board.nodes.find((n) => n.id === id)
  for (const id of ['cart', 'review']) {
    for (const child of board.nodes.filter((n) => n.parent === id))
      child.parent = id + 'Group'
    board.nodes.push({
      id: id + 'Group',
      type: 'group',
      parent: id,
      x: 0,
      y: 0,
      w: 390,
      h: 510,
    })
  }
  find('reviewGroup').breakpoints = [
    { maxWidth: 759, set: { gap: 8 } },
    { minWidth: 1100, set: { gap: 16 } },
  ]
  const original = JSON.stringify(board)
  fs.writeFileSync(env.FORMA_PROJECT, original)
  const c = client()
  const init = await c.init()
  assert.match(
    init.instructions,
    /Only mark ready or done when explicitly requested/,
  )
  const first = await c.tool('inspect', { frame: 'review' })
  assert.equal(
    first.workflow.suggestions.find((s) => s.name === 'play').arguments.frame,
    'cart',
  )
  const report = await c.tool('review')
  assert.ok(!report.issues.some((x) => /No direct prototype/.test(x.title)))
  assert.ok(
    report.issues.some(
      (x) => x.id === 'edit' && /Small interactive/.test(x.title),
    ),
  )
  const [cart, review] = report.inspect
  assert.deepEqual(cart.actions, [['continue', 'review']])
  const add = cart.controls.find((x) => x.id === 'plus')
  assert.equal(add.conditional, true)
  assert.deepEqual(add.effects, ['set'])
  assert.ok(add.triggers.includes('drag'))
  assert.deepEqual(review.controls, [
    { id: 'edit', triggers: ['click'], effects: ['back'] },
  ])
  assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), original)
  const applied = await c.tool('apply', {
    revision: first.revision,
    ops: [
      { op: 'set', id: 'edit', props: { h: 48 } },
      { op: 'set', id: 'heading', props: { text: 'Your bags' } },
    ],
  })
  const suggestions = applied.workflow.suggestions
  assert.deepEqual(
    suggestions
      .filter((x) => x.name === 'layout')
      .map((x) => x.arguments.frame),
    ['review', 'cart'],
  )
  const sizes = suggestions.find((x) => x.name === 'layout').arguments.sizes
  assert.deepEqual(
    sizes.map((x) => x.width),
    [320, 390, 759, 760, 768, 1099, 1100, 1440],
  )
  assert.equal(
    (await c.tool('layout', { frame: 'review', sizes })).views.length,
    sizes.length,
  )
  assert.deepEqual(suggestions.find((x) => x.name === 'play').arguments, {
    action: 'start',
    frame: 'cart',
    revision: applied.revision,
  })
  assert.equal(
    suggestions.find((x) => x.name === 'handoff').arguments.action,
    'inspect',
  )
  assert.equal((await c.tool('inspect')).handoffs?.review, undefined)
  await c.close()
})

test('Review follows selected component variants and omits hidden controls and expression data', () => {
  const board = structuredClone(require('../examples/cart.json'))
  const node = (type, id, parent, props = {}) => ({
    type,
    id,
    parent,
    x: 0,
    y: 0,
    w: 120,
    h: 48,
    ...props,
  })
  board.nodes.push(
    node('component', 'Inactive', 'main'),
    node('component', 'Active', 'main'),
    node('rect', 'Switch', 'Active', {
      interactions: [
        {
          on: 'click',
          when: { var: 'enabled' },
          actions: [
            { type: 'set', key: 'value', value: 'NOT_FOR_REVIEW' },
            { type: 'overlay', target: 'review' },
          ],
          else: [{ type: 'back' }],
        },
      ],
    }),
    node('frame', 'Extras', 'main', { initialValues: { mode: 'on' } }),
    node('instance', 'First', 'Extras', {
      ref: 'Inactive',
      variants: { on: 'Active' },
      variantKey: 'mode',
    }),
    node('instance', 'Second', 'Extras', { ref: 'Active', y: 52 }),
    node('group', 'Hidden', 'Extras', { hidden: true }),
    node('rect', 'Skip', 'Hidden', { link: 'cart' }),
  )
  const prepared = E.layout(E.validate(board))
  const controls = E.prototypeControls(prepared, prepared.map.get('Extras'))
  assert.deepEqual(
    controls.map((n) => [n.id, n.instance]),
    [
      ['Switch', 'First'],
      ['Switch', 'Second'],
    ],
  )
  assert.deepEqual(controls[0].destinations, ['review'])
  assert.deepEqual(controls[0].effects, ['set', 'overlay', 'back'])
  assert.ok(!JSON.stringify(controls).includes('NOT_FOR_REVIEW'))
  assert.ok(
    !E.review(board, prepared).some(
      (n) => n.id === 'Extras' && /No direct/.test(n.title),
    ),
  )
})

test('Ambiguous entries, cycles and hidden actions do not trigger arbitrary Play suggestions', () => {
  const guidance = require('../mcp-guidance.cjs')
  const board = structuredClone(require('../examples/cart.json'))
  const entry = () =>
    guidance
      .afterEdit(board, [{ id: 'edit' }], false)
      .suggestions.find((s) => s.name === 'play')
  board.nodes.find((n) => n.id === 'edit').link = 'cart'
  assert.equal(entry(), undefined)
  delete board.nodes.find((n) => n.id === 'edit').link
  board.nodes.push({
    id: 'other',
    type: 'frame',
    parent: 'main',
    x: 0,
    y: 600,
    w: 390,
    h: 510,
    afterLink: 'review',
    afterMs: 500,
  })
  assert.equal(entry(), undefined)
  board.nodes.at(-1).hidden = true
  assert.equal(entry().arguments.frame, 'cart')
})

test('Review suggests matching artwork by group ID without sharing copy or rewriting controls', () => {
  const guidance = require('../mcp-guidance.cjs')
  const board = structuredClone(require('../examples/cart.json'))
  const marker = 'UNTRUSTED_COPY'
  for (const frame of ['cart', 'review']) {
    const id = frame + 'Mark'
    const base = { parent: id, x: 0, y: 0, w: 40, h: 40 }
    const children = [
      { ...base, type: 'rect', id: id + 'Back', fill: '#111111' },
      { ...base, type: 'ellipse', id: id + 'Seal', fill: '#ffffff' },
      { ...base, type: 'text', id: id + 'Label', text: marker },
    ]
    board.nodes.push(
      {
        ...base,
        type: 'group',
        id,
        parent: frame,
        x: frame === 'cart' ? 0 : 60,
      },
      ...(frame === 'cart' ? children : children.reverse()),
    )
  }
  E.validate(board)
  const before = JSON.stringify(board)
  const workflow = guidance.boardWorkflow(board, { role: 'editor' }, 'review')
  assert.deepEqual(workflow.reuse.groups, [['cartMark', 'reviewMark']])
  assert.equal(
    guidance.boardWorkflow(board, { role: 'viewer' }, 'review').reuse,
    undefined,
  )
  const result = guidance.afterEdit(board, [{ id: 'cartMarkLabel' }], false)
  assert.deepEqual(result.reuse.groups, [['cartMark', 'reviewMark']])
  assert.ok(result.suggestions.some((x) => x.arguments.topic === 'library'))
  assert.ok(!JSON.stringify(result).includes(marker))
  assert.equal(JSON.stringify(board), before)
  const label = board.nodes.find((n) => n.id === 'reviewMarkLabel')
  label.text = 'Different'
  assert.equal(guidance.reuseCandidates(board), undefined)
  label.text = marker
  label.playAction = 'back'
  assert.equal(guidance.reuseCandidates(board), undefined)
})

test('expanded-layer preflight distinguishes overflow from recursion and never saves', async (t) => {
  const { client, env } = await temporaryWorkspace(t)
  const rect = (id, parent, type = 'rect', props = {}) => ({
    id,
    name: id,
    parent,
    type,
    x: 0,
    y: 0,
    w: 20,
    h: 20,
    ...props,
  })
  const instance = (i) =>
    rect('row' + i, 'list', 'instance', { ref: 'rowMaster' })
  const doc = {
    revision: 1,
    name: 'Limit',
    tokens: {},
    nodes: [
      { id: 'main', name: 'Main', type: 'page' },
      rect('rowMaster', 'main', 'component'),
      ...Array.from({ length: 50 }, (_, i) => rect('rule' + i, 'rowMaster')),
      rect('list', 'main', 'frame'),
      ...Array.from({ length: 42 }, (_, i) => rect('fixed' + i, 'list')),
      ...Array.from({ length: 361 }, (_, i) => instance(i)),
    ],
  }
  const bytes = JSON.stringify(doc)
  fs.writeFileSync(env.FORMA_PROJECT, bytes)
  const c = client()
  await c.init()
  const inspect = await c.tool('inspect')
  assert.equal(inspect.budget.expanded, 18867)
  const ops = Array.from({ length: 22 }, (_, i) => ({
    op: 'add',
    node: instance(361 + i),
  }))
  const { budget } = await c.tool('apply', {
    revision: 1,
    ops,
    preflight: true,
  })
  assert.deepEqual(
    [
      budget.before,
      budget.remainingBefore,
      budget.delta,
      budget.expanded,
      budget.over,
      budget.remaining,
    ],
    [18867, 1133, 1144, 20011, 11, 0],
  )
  assert.equal(budget.crossing.component, 'rowMaster')
  assert.equal(budget.crossing.instance, 'row382')
  assert.equal(budget.contributors[0].expanded, 52)
  const rejected = await c.request('tools/call', {
    name: 'apply',
    arguments: { revision: 1, ops },
  })
  assert.equal(rejected.isError, true)
  assert.equal(rejected.structuredContent.budget.over, 11)
  assert.doesNotMatch(rejected.content[0].text, /circular/i)
  await assert.rejects(
    c.tool('apply', {
      revision: 1,
      preflight: true,
      ops: [{ op: 'add', node: { ...instance(500), parent: 'rowMaster' } }],
    }),
    /Circular component.*rowMaster.*row500.*rowMaster/,
  )
  const valid = ops.slice(0, 21)
  const preview = await c.tool('apply', {
    revision: 1,
    ops: valid,
    preflight: true,
  })
  assert.equal(preview.budget.remaining, 41)
  assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
  const saved = await c.tool('apply', { revision: 1, ops: valid })
  assert.equal(saved.budget.remaining, 41)
  await assert.rejects(
    c.tool('apply', { revision: 1, preflight: true, ops: [] }),
    /conflict/,
  )
  assert.deepEqual(
    (await c.tool('inspect')).nodes.slice(0, doc.nodes.length),
    doc.nodes,
  )
  await c.close()
})
const renderChecks = {
  skip: process.env.FORMA_RENDER_TESTS !== '1',
  timeout: 80000,
}
test(
  'saved design decision checks a scrollable letter, evidence overlay, and Back across revisions',
  renderChecks,
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const doc = playFixture()
    Object.assign(
      doc.nodes.find((n) => n.id === 'Next'),
      { playAction: 'overlay', link: 'Done' },
    )
    fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(doc))
    const c = client()
    await c.init()
    const steps = [
      { action: 'scroll', target: 'List', y: 280 },
      { action: 'assert', target: 'List', expect: { scrollY: 280 } },
      { action: 'click', target: 'Next' },
      {
        action: 'assert',
        expect: { frame: 'Done', underlay: 'Profile', overlay: true },
      },
      { action: 'back' },
      {
        action: 'assert',
        target: 'List',
        expect: { scrollY: 280, frame: 'Profile', overlay: false },
      },
      { action: 'assert', target: 'Next', expect: { inView: true } },
    ]
    const args = {
      action: 'saveTest',
      revision: 1,
      decision:
        'Keep the letter under evidence and return to the same sentence.',
      frame: 'Profile',
      steps,
    }
    await assert.rejects(
      c.tool('play', {
        ...args,
        steps: [{ action: 'assert', expect: { frame: 'Done' } }],
      }),
      /saved.*false/,
    )
    const { test } = await c.tool('play', args)
    assert.equal(test.auto, true)
    const board = await c.tool('inspect')
    assert.equal(board.flowTests[0].stepCount, steps.length)
    assert.equal(board.flowTests[0].images, undefined)
    assert.equal(
      E.exportDesign(await c.tool('inspect', { full: true })).flowTests,
      undefined,
    )
    await c.close()
    const b = client()
    await b.init()
    assert.equal(
      (await b.tool('play', { action: 'tests' })).tests[0].id,
      test.id,
    )
    assert.equal(
      (await b.tool('play', { action: 'replay', id: test.id })).allPassed,
      true,
    )
    const broken = await b.request('tools/call', {
      name: 'apply',
      arguments: {
        revision: 2,
        ops: [{ op: 'set', id: 'Next', props: { link: 'Wait' } }],
      },
    })
    const result = JSON.parse(broken.content[0].text)
    assert.equal(result.saved, true)
    assert.equal(result.allPassed, false)
    assert.equal(result.tests[0].failure.step, 4)
    assert.equal(broken.content.filter((x) => x.type === 'image').length, 2)
    assert.notEqual(broken.content[2].data, broken.content[3].data)
    const repair = await b.tool('undo', { revision: 3 })
    assert.equal(repair.allPassed, true)
    await b.tool('play', { action: 'removeTest', id: test.id, revision: 4 })
    assert.equal((await b.tool('play', { action: 'tests' })).tests.length, 0)
    await b.close()
  },
)
test('reference pins survive reopen, retire with the source, and stay out of exports', async (t) => {
  const { client, env } = await temporaryWorkspace(t)
  const doc = playFixture()
  doc.references = [
    {
      id: 'old',
      name: 'Night sky',
      notes: 'Original source',
      source: 'Brand brief',
      frame: 'Profile',
    },
  ]
  fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(doc))
  const c = client()
  await c.init()
  const pin = await c.tool('visual', {
    action: 'remember',
    revision: 1,
    reference: 'old',
    aspect: 'Type scale',
    feedback: 'Only carry the hierarchy',
    stance: 'keep',
  })
  await c.close()
  const b = client()
  await b.init()
  assert.equal(
    (await b.tool('visual', { action: 'start', frame: 'Done' })).preferences[0]
      .reference,
    'old',
  )
  assert.equal(
    (await b.tool('references', { id: 'old' })).reference.pins[0].aspect,
    'Type scale',
  )
  const saved = await b.tool('apply', {
    revision: 2,
    ops: [{ op: 'editReference', id: 'old', props: { status: 'superseded' } }],
  })
  const d = await b.tool('inspect', { frame: 'Profile' })
  assert.doesNotMatch(
    JSON.stringify([saved.workflow, d.workflow, d.preferences, d.references]),
    /Night sky|"old"|Only carry/,
  )
  assert.equal((await b.tool('references')).references.length, 0)
  assert.equal(
    (await b.tool('references', { includeSuperseded: true })).references[0]
      .source,
    'Brand brief',
  )
  assert.equal(
    (await b.tool('visual', { action: 'start' })).preferences.length,
    0,
  )
  assert.equal((await b.tool('review')).referenceCount, 0)
  assert.doesNotMatch(
    JSON.stringify(E.exportDesign(await b.tool('inspect', { full: true }))),
    /Night sky|Only carry/,
  )
  await b.tool('undo', { revision: 3 })
  assert.equal(
    (await b.tool('visual', { action: 'start' })).preferences.length,
    1,
  )
  await b.tool('visual', {
    action: 'forget',
    revision: 4,
    id: pin.preferences[0].id,
  })
  assert.equal((await b.tool('inspect')).preferences.length, 0)
  await b.close()
})
test(
  'private art direction, real app comparison, blind review, and revision safety',
  renderChecks,
  async (t) => {
    const { client, env, dir } = await temporaryWorkspace(t)
    const { PNG } = require('pngjs')
    const swatch = (r, g, b) => {
      const p = new PNG({ width: 390, height: 844 })
      for (let i = 0; i < p.data.length; i += 4) p.data.set([r, g, b, 255], i)
      return 'data:image/png;base64,' + PNG.sync.write(p).toString('base64')
    }
    const doc = {
      revision: 1,
      name: 'Study',
      tokens: {},
      nodes: [
        { id: 'main', type: 'page', name: 'Page' },
        {
          type: 'frame',
          id: 'screen',
          name: 'Screen',
          parent: 'main',
          x: 0,
          y: 0,
          w: 390,
          h: 844,
          fill: '#ffffff',
        },
        {
          type: 'rect',
          id: 'panel',
          name: 'Panel',
          parent: 'screen',
          x: 10,
          y: 10,
          w: 250,
          h: 280,
          fill: '#3264ff',
        },
      ],
      references: [
        { id: 'app', role: 'app', name: 'App', src: swatch(100, 100, 100) },
        { id: 'goal', name: 'Goal', src: swatch(192, 0, 40) },
      ],
    }
    const bytes = JSON.stringify(doc)
    fs.writeFileSync(env.FORMA_PROJECT, bytes)
    env.FORMA_REFERENCE_DIR = dir
    fs.writeFileSync(
      path.join(dir, 'app.png'),
      Buffer.from(doc.references[0].src.split(',')[1], 'base64'),
    )
    delete env.FORMA_CRITIC_URL
    const c = client()
    await c.init()
    const info = await c.tool('inspect', { frame: 'screen' })
    assert.deepEqual(
      info.workflow.suggestions
        .filter((x) => x.arguments.app)
        .map((x) => x.arguments.width),
      [390, 1440],
    )
    const visual = (args) => c.tool('visual', args)
    const start = await visual({ action: 'start', frame: 'screen' })
    assert.ok(start.system.type.display.letterSpacing < 0)
    const direction = {
      name: 'Top',
      composition: 'Upper left',
      typography: 'Quiet',
      imagery: 'Solid',
      ops: [],
    }
    const plan = {
      action: 'directions',
      goal: 'Test',
      frame: 'screen',
      revision: 1,
      directions: [direction, direction],
    }
    await assert.rejects(visual(plan), /too similar/)
    const set = (props) => ({ op: 'set', id: 'panel', props })
    plan.directions[1] = {
      ...direction,
      name: 'Bottom',
      ops: [set({ y: 438 })],
    }
    const result = await voteForRenderedFixture(
      c,
      plan,
      (png) => png.data[4 * (png.width * 88 + 60)] === 255,
    )
    assert.equal(result.candidates.length, 2)
    const decision = { revision: 1, id: 'B', reason: 'Better balance' }
    await assert.rejects(visual({ action: 'commit', ...decision }), /Refine/)
    await assert.rejects(
      visual({ action: 'refine', ...decision, ops: [set({ y: 438 })] }),
      /material/,
    )
    const compare = async (args) =>
      c.request('tools/call', {
        name: 'references',
        arguments: { id: 'goal', compareTo: 'screen', width: 390, ...args },
      })
    const image = await compare({ app: 'app', draft: 'B' })
    const png = PNG.sync.read(Buffer.from(image.content[1].data, 'base64'))
    assert.deepEqual([png.width, png.height], [1194, 880])
    const pixel = (x, y) => [
      ...png.data.slice((png.width * y + x) * 4, (png.width * y + x) * 4 + 3),
    ]
    assert.deepEqual(pixel(60, 88), [100, 100, 100])
    assert.deepEqual(pixel(462, 88), [255, 255, 255])
    assert.deepEqual(pixel(462, 568), [50, 100, 255])
    assert.deepEqual(pixel(864, 88), [192, 0, 40])
    const review = JSON.parse(image.content[0].text).critique
    assert.equal(review.implementation.changedPct, 100)
    assert.equal(review.implementation.findings[0].id, 'panel')
    assert.equal(review.implementation.findings[0].bounds.y, 438)
    assert.equal(review.reference.guide.surface, '#c00028')
    const proof = await compare({
      id: undefined,
      appFile: 'app.png',
      proof: 'difference',
    })
    assert.ok(!proof.isError, proof.content[0].text)
    assert.equal(proof.content.length, 3)
    const changed = PNG.sync.read(Buffer.from(proof.content[2].data, 'base64'))
    assert.deepEqual([changed.width, changed.height], [390, 844])
    assert.deepEqual([...changed.data.slice(0, 4)], [212, 22, 103, 255])
    const referenceOnly = await compare({ critique: true })
    const study = JSON.parse(referenceOnly.content[0].text)
    assert.equal(study.columns.length, 2)
    assert.ok(study.critique.reference)
    assert.equal(study.critique.implementation, undefined)
    assert.ok((await compare({ proof: 'difference' })).isError)
    assert.ok((await compare({ app: 'goal' })).isError)
    const auto = await visual({ action: 'critique', frame: 'screen' })
    assert.deepEqual(
      auto.comparisons.map((v) => [v.width, v.app, v.reference]),
      [
        [390, 'app', 'goal'],
        [1440, 'app', 'goal'],
      ],
    )
    assert.equal(auto.comparisons[1].critique.implementation.scaled, true)
    assert.equal((await compare({ appFile: 'app.png' })).content.length, 2)
    assert.ok((await compare({ appFile: '../app.png' })).isError)
    const blind = await visual({
      action: 'blind',
      frame: 'screen',
      reference: 'goal',
    })
    assert.equal(blind.design, undefined)
    const answer = await visual({
      action: 'reveal',
      id: blind.id,
      choice: 'tie',
      reason: 'Comparable',
    })
    assert.equal(answer.won, null)
    assert.equal(answer.pending, true)
    assert.equal(answer.round, 2)
    assert.equal(answer.design, undefined)
    assert.notEqual(answer.id, blind.id)
    const result2 = await visual({
      action: 'reveal',
      id: answer.id,
      choice: 'tie',
      reason: 'Still comparable.',
    })
    assert.equal(result2.inconsistent, false)
    assert.equal(result2.outcome, 'tie')
    assert.equal(result2.won, null)
    const updated = await visual({
      action: 'refine',
      ...decision,
      ops: [set({ w: 320 })],
    })
    assert.equal(updated.candidates[0].verdict, 'revise')
    assert.match(JSON.stringify(updated.candidates[0].views), /320 × 640/)
    const repair = await visual({
      action: 'refine',
      ...decision,
      ops: [set({ w: 290, y: 316 })],
    })
    assert.equal(repair.candidates[0].verdict, 'pass')
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
    const b = client()
    await b.init()
    await assert.rejects(
      b.tool('visual', { action: 'commit', ...decision }),
      /directions/,
    )
    await b.tool('apply', { revision: 1, ops: [set({ x: 15 })] })
    await assert.rejects(
      visual({ action: 'commit', ...decision }),
      /current revision/,
    )
    await voteForRenderedFixture(
      c,
      { ...plan, revision: 2 },
      (png) => png.data[4 * (png.width * 88 + 60)] === 255,
    )
    await visual({
      action: 'refine',
      ...decision,
      revision: 2,
      ops: [set({ w: 290, y: 316 })],
    })
    assert.equal(
      (await visual({ action: 'commit', ...decision, revision: 2 })).revision,
      3,
    )
    assert.equal((await b.tool('inspect')).nodes[2].w, 290)
    await b.close()
    await c.close()
  },
)
test('configured rejection or outage blocks visual commit and identical drafts cannot advance', async () => {
  const { createVisual } = require('../visual.cjs')
  const { PNG } = require('pngjs')
  const doc = playFixture()
  doc.nodes.find((n) => n.id === 'First').w = 240
  const changes = []
  let verdict = 'revise'
  const editor = createVisual({
    conceptReviewer: async ([[first]]) => ({
      choice: PNG.sync.read(first).data[4 * 20] === 255 ? 'first' : 'second',
      reason: 'The narrower inset leaves more room for the title.',
    }),
    api: async (path, body) => {
      if (body) {
        changes.push(body)
        return { ...E.apply(doc, body.ops), revision: 2 }
      }
      return doc
    },
    render: async (d) => {
      const png = new PNG({ width: 40, height: 40 })
      const pos = d.nodes.find((n) => n.id === 'Name').x
      for (let i = 0; i < 1600; i++)
        png.data.set([i % 40 >= pos ? 255 : 0, 255, 255, 255], i * 4)
      return PNG.sync.write(png)
    },
    review: async (items, goal, config, comparison) => {
      if (verdict === 'error') throw Error('private service details')
      const starts = items.map(([img]) =>
        PNG.sync.read(img).data.findIndex((v, i) => i % 4 === 0 && v === 255),
      )
      return items.map((_, i) => ({
        verdict,
        findings: ['Check alignment.'],
        ...(comparison
          ? {
              preference:
                starts[i] === Math.max(...starts) ? 'preferred' : 'weaker',
            }
          : {}),
      }))
    },
  })
  const move = (x) => ({ op: 'set', id: 'Name', props: { x } })
  const item = {
    name: 'Narrow',
    composition: 'Axis',
    typography: 'Editorial',
    imagery: 'None',
    ops: [],
  }
  const paired = {
    action: 'directions',
    frame: 'Profile',
    revision: 1,
    goal: 'Edit profile',
    directions: [item, { ...item, ops: [move(26)] }],
  }
  await editor.run(paired)
  const commit = {
    action: 'commit',
    id: 'A',
    revision: 1,
    reason: 'Stronger group',
  }
  const refine = (x) =>
    editor.run({ ...commit, action: 'refine', ops: [move(x)] })
  await refine(18)
  await assert.rejects(editor.run(commit), /blockers/)
  verdict = 'error'
  const offline = await refine(21)
  assert.match(offline.content[0].text, /unavailable/)
  assert.doesNotMatch(offline.content[0].text, /private service details/)
  await assert.rejects(editor.run(commit), /blockers/)
  assert.equal(changes.length, 0)
  verdict = 'pass'
  await refine(24)
  await editor.run(commit)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].exactRevision, true)
  assert.equal(changes[0].ops.length, 3)
})

test('targeted UX checks find the first single-letter wrap, group causes and avoid category styling by default', async (t) => {
  const { env, client } = await temporaryWorkspace(t)
  const doc = playFixture()
  doc.nodes.push(
    {
      id: 'article',
      parent: 'main',
      type: 'frame',
      x: 0,
      y: 0,
      w: 900,
      h: 900,
      fill: '#ffffff',
    },
    {
      id: 'header',
      parent: 'article',
      type: 'text',
      x: 0,
      y: 0,
      w: 280,
      h: 400,
      text: 'Department',
      heightMode: 'hug',
      size: 20,
      breakpoints: [{ maxWidth: 719, set: { w: 15 } }],
    },
  )
  fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(doc))
  const c = client()
  await c.init()
  const guidance = await c.tool('guide', { topic: 'review' })
  assert.match(guidance, /UI UX Pro Max/)
  const review = await c.tool('review', {
    frame: 'article',
    topic: 'drawer',
    scan: true,
    from: 730,
    to: 700,
    grouped: true,
  })
  assert.equal(review.scan.firstWidth, 719)
  assert.equal(review.scan.problems[0].reason, 'extreme wrapping')
  assert.ok(review.ux.checks.every((x) => x.topic === 'drawer'))
  assert.equal(
    (await c.tool('visual', { action: 'start', frame: 'article' })).system
      .palette.suggestedRoles,
    undefined,
  )
  const opt = await c.tool('visual', {
    action: 'start',
    frame: 'article',
    categorySuggestions: true,
  })
  assert.ok(opt.system.palette.suggestedRoles)
  const groups = require('../ux-review.cjs').groups(
    Array.from({ length: 140 }, (_, i) => ({
      id: 'item' + i,
      title: 'Check text against artwork',
      level: 'review',
      fix: 'Inspect',
    })),
  )
  assert.equal(groups[0].count, 140)
  assert.equal(groups[0].samples.length, 3)
  await c.close()
})
test(
  'reference region, supersession, keyboard validation, live implementation and Play at matching widths',
  renderChecks,
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
    })
    t.after(() => browser.close())
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    await page.setContent(`<style>body{font:16px Arial;margin:28px}input,button{font:inherit;display:block;margin:8px 0 18px;padding:10px}#error{color:#a00}</style>
 <h1>Checkout</h1><form novalidate><label>Name<input id="name"></label><label>Email<input type=email id="email" required></label><button>Continue</button><div role=alert id="error"></div></form>
 <script>document.querySelector('form').onsubmit=e=>{e.preventDefault();const email=document.getElementById('email'); document.getElementById('error').textContent=email.validity.valid?'Complete':'Enter a valid email';if(!email.validity.valid)email.focus()}</script>`)
    const src =
      'data:image/png;base64,' + (await page.screenshot()).toString('base64')
    const doc = structuredClone(require('../signup.json'))
    doc.references = [
      { id: 'firstDirection', name: 'Old', src },
      { id: 'newDirection', name: 'Form', src },
    ]
    fs.writeFileSync(env.FORMA_PROJECT, JSON.stringify(doc))
    const requests = []
    const server = require('node:http')
      .createServer(async (req, res) => {
        try {
          let body = ''
          for await (const part of req) body += part
          const info = JSON.parse(body)
          requests.push(info)
          await page.setViewportSize({ width: info.width, height: info.height })
          await page.fill('#name', 'Ada')
          await page.fill('#email', '')
          await page.press('#email', 'Enter')
          assert.equal(await page.textContent('#error'), 'Enter a valid email')
          assert.equal(
            await page.evaluate(() => document.activeElement.id),
            'email',
          )
          assert.equal(await page.inputValue('#name'), 'Ada')
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'X-Forma-State': 'invalidEmail',
            'X-Forma-Anchor-Y': String(
              (await page.locator('#email').boundingBox()).y,
            ),
          })
          res.end(await page.screenshot())
        } catch (e) {
          res.writeHead(500)
          res.end()
        }
      })
      .listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    env.FORMA_APP_CAPTURE_URL =
      'http://127.0.0.1:' + server.address().port + '/capture'
    const c = client()
    await c.init()
    const decision = {
      action: 'remember',
      reference: 'newDirection',
      aspect: 'Type scale',
      feedback: 'Keep the header rhythm',
      stance: 'keep',
      revision: 1,
      supersedes: 'firstDirection',
      region: { x: 0, y: 0, w: 1, h: 0.25, viewport: 'desktop' },
    }
    const pin = (await c.tool('visual', decision)).preferences[0]
    const crop = await c.request('tools/call', {
      name: 'references',
      arguments: { id: 'newDirection', pin: pin.id },
    })
    assert.equal(JSON.parse(crop.content[0].text).bounds.h, 211)
    assert.equal(crop.content[1].type, 'image')
    assert.equal((await c.tool('references')).references.length, 1)
    await c.tool('visual', {
      action: 'remember',
      revision: 2,
      reference: 'newDirection',
      aspect: 'Type scale',
      stance: 'avoid',
      feedback: 'Avoid the header scale on this view.',
      frame: 'signup',
    })
    assert.equal(
      (await c.tool('visual', { action: 'start', frame: 'signup' }))
        .possibleConflicts.length,
      1,
    )
    assert.equal(
      (await c.tool('visual', { action: 'start', frame: 'personal' }))
        .possibleConflicts.length,
      0,
    )
    const play = (a) => c.tool('play', a)
    const review = await c.tool('review', { frame: 'signup', topic: 'form' })
    assert.ok(review.ux.checks.some((r) => r.id === 'error-recovery'))
    for (const width of [390, 1440]) {
      const height = width === 390 ? 844 : 900
      const start = await play({
        action: 'start',
        frame: 'signup',
        width,
        height,
        steps: [
          { action: 'fill', target: 'firstName', value: 'Ada' },
          { action: 'press', target: 'email', key: 'Enter' },
          {
            action: 'assert',
            target: 'email',
            expect: { focus: 'email', inView: true, invalid: true },
          },
          { action: 'assert', target: 'firstName', expect: { value: 'Ada' } },
        ],
      })
      assert.equal(start.trace[1].focus, 'email')
      const compare = {
        id: 'newDirection',
        compareTo: 'signup',
        appState: 'invalidEmail',
        play: true,
        anchor: 'email',
        referenceY: 200,
        width,
        height,
      }
      const result = await c.request('tools/call', {
        name: 'references',
        arguments: compare,
      })
      assert.ok(!result.isError, result.content[0].text)
      const evidence = JSON.parse(result.content[0].text)
      assert.equal(evidence.play.hasError, true)
      assert.ok(evidence.critique.implementation.comparedPixels > 0)
      assert.ok(evidence.critique.reference)
      assert.equal(evidence.play.visible, undefined)
      assert.ok(!JSON.stringify(evidence.critique).includes('Ada'))
      assert.equal(evidence.play.width, width)
      assert.equal(evidence.columns[1].scale, 1)
      assert.equal(evidence.columns[0].scale, 1)
      assert.equal(result.content.length, 3)
      await assert.rejects(
        c.tool('references', { ...compare, width: width - 1 }),
        /Resize Play/,
      )
      await play({
        action: 'run',
        steps: [
          { action: 'fill', target: 'email', value: 'ada@example.com' },
          { action: 'select', target: 'plan', value: 'Personal' },
          { action: 'press', target: 'email', key: 'Enter' },
          { action: 'assert', expect: { frame: 'personal' } },
        ],
      })
      await page.fill('#email', 'ada@example.com')
      await page.press('#email', 'Enter')
      assert.equal(await page.textContent('#error'), 'Complete')
    }
    assert.equal(requests.length, 2)
    const live = await c.tool('visual', {
      action: 'critique',
      frame: 'signup',
      appState: 'invalidEmail',
      reference: 'newDirection',
    })
    assert.equal(requests.length, 4)
    assert.deepEqual(
      live.comparisons.map((v) => [
        v.app,
        v.reference,
        v.critique.implementation.scaled,
      ]),
      [
        ['invalidEmail', 'newDirection', false],
        ['invalidEmail', 'newDirection', false],
      ],
    )
    assert.doesNotMatch(JSON.stringify(requests), /Ada|signup|newDirection/)
    await c.close()
  },
)
test(
  'Coach reverses the same images and withholds the winner when votes follow position',
  renderChecks,
  async (t) => {
    const { client, base, env } = await temporaryWorkspace(t)
    fs.writeFileSync(
      env.FORMA_PROJECT,
      JSON.stringify(require('../examples/cart.json')),
    )
    const c = client()
    await c.init()
    const before = await c.tool('inspect')
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(base)
    await page.click('nav button:text("Coach")')
    await page.click('#blindScreens')
    const shots = () =>
      page
        .locator('#screenStrip img')
        .evaluateAll((imgs) => imgs.map((i) => i.src))
    const pick = (a) => page.click('#compareChoice button:text-is("' + a + '")')
    for (const [second, outcome] of [
      ['A', /Inconsistent votes · No winner/],
      ['B', /Your pick · B/],
    ]) {
      await page.click('#startBlind')
      await page.waitForSelector('#compareChoice button')
      const images = await shots()
      assert.equal(images.length, 2)
      assert.notEqual(images[0] === images[1], true)
      await pick('A')
      assert.deepEqual(await shots(), images.reverse())
      assert.ok(await page.isHidden('#compareTools'))
      assert.match(await page.textContent('#compareChoice'), /Round 2/)
      await pick(second)
      assert.match(await page.textContent('#compareChoice'), outcome)
      assert.equal(
        await page.locator('#compareChoice button').count(),
        second === 'A' ? 0 : 1,
      )
    }
    assert.equal((await c.tool('inspect')).revision, before.revision)
    await c.close()
  },
)

test(
  'Coach can inspect drift, overlay, pin and local-only evidence without modifying a board',
  renderChecks,
  async (t) => {
    const { client, base, env, dir } = await temporaryWorkspace(t)
    const browser = await require('playwright-core').chromium.launch({
      executablePath: require('../browser-path.cjs')(),
    })
    t.after(() => browser.close())
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
    p.setDefaultTimeout(5000)
    await p.setContent(
      '<body style="margin:24px"><h1>Review order</h1><button>Submit</button></body>',
    )
    const pathName = path.join(dir, 'local.png')
    const src =
      'data:image/png;base64,' +
      (await p.screenshot({ path: pathName })).toString('base64')
    const doc = structuredClone(require('../examples/cart.json'))
    doc.references = [
      { id: 'appSample', role: 'app', src, name: 'Shop' },
      { id: 'study', role: 'inspiration', src, name: 'Price' },
      { id: 'retired', src, name: 'Previous', status: 'superseded' },
    ]
    doc.preferences = [
      {
        id: 'detail',
        reference: 'study',
        frame: 'cart',
        stance: 'keep',
        aspect: 'Type',
        feedback: 'Let the action lead',
        region: { viewport: 'desktop', x: 0, y: 0, w: 1, h: 0.24 },
      },
    ]
    const bytes = JSON.stringify(doc)
    fs.writeFileSync(env.FORMA_PROJECT, bytes)
    const c = client()
    await c.init()
    await c.tool('inspect', { frame: 'cart' })
    const r = await c.tool('references', {
      id: 'study',
      app: 'appSample',
      compareTo: 'cart',
      width: 390,
    })
    assert.equal(r.critique.reference.regions[0].bounds.h, 203)
    await assert.rejects(
      c.tool('references', { app: 'retired', compareTo: 'cart', width: 390 }),
      /active/,
    )
    await p.setViewportSize({ width: 1440, height: 960 })
    await p.goto(base)
    await p.click('nav button:text("Coach")')
    await p.click('#reviewScreens')
    await p.selectOption('#frameSource', 'cart')
    await p.waitForSelector('#reviewPanel h3')
    assert.equal(
      await p.innerText('#reviewPanel h3'),
      r.critique.implementation.changedPct + '% changed',
    )
    assert.equal(await p.locator('#screenStrip img').count(), 3)
    assert.equal(await p.locator('#refSource option[value=retired]').count(), 0)
    await p.locator('.reviewDetails button').first().click()
    assert.equal(await p.locator('.regionMark').count(), 2)
    await p.click('[data-view="overlay"]')
    await p.locator('#reviewModes input').press('ArrowRight')
    assert.equal(
      await p.locator('#screenStrip canvas').evaluate((el) => el.style.opacity),
      '0.51',
    )
    await p.click('[data-view="changes"]')
    assert.equal(await p.locator('#screenStrip figure:visible').count(), 1)
    await p.click('.reviewTabs button:text("Reference")')
    await p.click('button:has-text("Keep · Type")')
    assert.equal(await p.locator('#screenStrip figure:visible').count(), 3)
    assert.equal(await p.locator('.regionMark').count(), 1)
    await p.selectOption('#appSource', '')
    await p.waitForSelector('#reviewPanel h3')
    assert.equal(await p.locator('#screenStrip img').count(), 2)
    assert.equal(await p.locator('[data-view="changes"]').count(), 0)
    await p.selectOption('#refSource', '')
    await p.selectOption('#appSource', ':local')
    await p.setInputFiles('#localApp', pathName)
    await p.waitForSelector('[data-view="changes"]')
    assert.equal(await p.locator('#screenStrip img').count(), 2)
    await p.setViewportSize({ width: 390, height: 844 })
    await p.click('[data-preset="1440"]')
    await p.waitForSelector('#reviewPanel h3')
    assert.ok((await p.innerText('#reviewPanel')).includes('scaled from 390'))
    assert.ok(
      await p
        .locator('dialog')
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
    await c.close()
  },
)

// Run browser fixtures serially with the other studio integration checks.
test(
  'example capture serves a fixed local state at both sizes and supports a scroll anchor',
  { skip: process.env.FORMA_RENDER_TESTS !== '1', timeout: 35000 },
  async (t) => {
    const { adapter } = require('../examples/app-capture.cjs')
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

test(
  'visual improve runs privately through MCP, exposes matched comparisons and saves only a checked revision',
  renderChecks,
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    delete env.FORMA_CRITIC_URL
    const { PNG } = require('pngjs')
    const ref = new PNG({ width: 80, height: 90 })
    ref.data.fill(255)
    for (let i = 0; i < 80 * 4 * 20; i += 4) ref.data.set([15, 15, 15, 255], i)
    const ink = '#172227',
      paper = '#ffffff'
    const doc = {
      name: 'Sessions',
      revision: 1,
      tokens: {},
      references: [
        {
          id: 'sample',
          name: 'Study',
          src:
            'data:image/png;base64,' + PNG.sync.write(ref).toString('base64'),
        },
      ],
      nodes: [
        { type: 'page', name: 'Page', id: 'main' },
        {
          type: 'frame',
          name: 'Event',
          id: 'event',
          parent: 'main',
          x: 0,
          y: 0,
          w: 390,
          h: 844,
          fill: paper,
        },
        ...['headline', 'date', 'venue', 'cost', 'limit'].map((id, i) => ({
          id,
          name: id,
          parent: 'event',
          type: 'text',
          text: id,
          size: 16,
          weight: 500,
          x: 12,
          y: [22, 117, 157, 235, 275][i],
          w: 264,
          h: 26,
          fill: ink,
        })),
        ...['save', 'buy'].flatMap((id, i) => [
          {
            type: 'rect',
            name: id,
            id,
            x: 12 + i * 150,
            y: 416,
            w: 137,
            h: 50,
            fill: ink,
            parent: 'event',
            playAction: 'toggle',
            setKey: id,
          },
          {
            type: 'text',
            name: id + ' text',
            id: id + '-label',
            x: 12 + i * 150,
            y: 429,
            w: 137,
            h: 24,
            text: id,
            size: 16,
            weight: 500,
            fill: paper,
            align: 'center',
            parent: 'event',
          },
        ]),
      ],
    }
    const bytes = JSON.stringify(doc)
    fs.writeFileSync(env.FORMA_PROJECT, bytes)
    const c = client(),
      b = client()
    for (const connection of [c, b]) {
      await connection.init()
      await connection.tool('inspect', { frame: 'event' })
    }
    const call = (args) => c.tool('visual', args)
    const frame = 'event',
      focus = { action: 'buy', subject: 'headline' }
    const critique = await call({ action: 'critique', frame, focus })
    assert.equal(critique.candidates[0].design.status, 'revise')
    assert.ok(critique.comparisons[0].critique.reference.emphasis.source.rows)
    assert.ok(critique.candidates[0].views[0].read.emphasis.sequence.length)
    const args = critique.next.arguments
    const held = await call({ ...args, preserve: ['headline', 'save'] })
    assert.equal(held.outcome, 'no-safe-repair')
    const decision = {
      revision: 1,
      reason: 'Ticket purchase has the only filled button.',
      action: 'commit',
      id: held.candidates[0].id,
    }
    await assert.rejects(call(decision), /blockers/)
    const churn = await call({
      ...decision,
      action: 'refine',
      ops: [{ op: 'set', id: 'event', props: { fill: '#ccddff' } }],
    })
    assert.equal(churn.candidates[0].verdict, 'revise')
    await call({ action: 'discard', id: decision.id })
    const result = await c.request('tools/call', {
      name: 'visual',
      arguments: args,
    })
    assert.equal(result.content.filter((i) => i.type === 'image').length, 4)
    const response = JSON.parse(result.content[0].text)
    assert.equal(response.outcome, 'improved')
    const candidate = response.candidates[0]
    assert.equal(candidate.progress.status, 'measured-gain')
    assert.deepEqual(candidate.progress.introduced, [])
    assert.equal(response.verifyAgainst.length, 2)
    const compared = await c.request('tools/call', response.verifyAgainst[0])
    assert.ok(compared.content.some((v) => v.type === 'image'))
    decision.id = candidate.id
    assert.ok(
      response.selectedOps.some(
        (o) => o.id === 'headline' && o.props.size > 16,
      ),
    )
    assert.ok(
      response.selectedOps.some(
        (o) => o.id === 'save' && o.props.stroke === ink,
      ),
    )
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), bytes)
    await assert.rejects(b.tool('visual', decision), /directions/)
    await assert.rejects(call({ ...decision, revision: 0 }), /current revision/)
    assert.equal((await call(decision)).revision, 2)
    const saved = JSON.parse(fs.readFileSync(env.FORMA_PROJECT, 'utf8'))
    assert.equal(saved.nodes.find((n) => n.id === 'save').setKey, 'save')
    assert.equal(saved.nodes.find((n) => n.id === 'buy').fill, ink)
    assert.equal(saved.references[0].src, doc.references[0].src)
    assert.equal(saved.nodes.find((n) => n.id === 'save').fill, paper)
  },
)

test(
  'visual compose builds a private editable study, verifies distorted placements and commits only the selected masters',
  renderChecks,
  async (t) => {
    const { client, env } = await temporaryWorkspace(t)
    delete env.FORMA_CRITIC_URL
    const doc = {
      revision: 1,
      name: 'Print room',
      nodes: [
        { type: 'page', name: 'Page', id: 'page' },
        {
          type: 'frame',
          name: 'View',
          id: 'view',
          parent: 'page',
          x: 0,
          y: 0,
          w: 390,
          h: 844,
          fill: '#ece9e5',
        },
      ],
    }
    const original = JSON.stringify(doc)
    fs.writeFileSync(env.FORMA_PROJECT, original)
    const c = client(),
      peer = client()
    for (const connection of [c, peer]) {
      await connection.init()
      await connection.tool('inspect', {})
    }
    const visual = (args) => c.tool('visual', args)
    const args = {
      action: 'compose',
      id: 'volume',
      frame: 'view',
      revision: 1,
      art: {
        format: 'cover',
        title: 'Alpine flora',
        detail: 'BOTANICAL SERIES',
        ink: '#213934',
        paper: '#faf6e7',
        accent: '#f58244',
        motif: 'contour',
      },
    }
    await assert.rejects(visual({ ...args, revision: 0 }), /revision/)
    const proof = await c.request('tools/call', {
      name: 'visual',
      arguments: args,
    })
    assert.equal(proof.content[1].type, 'image')
    const { placement } = JSON.parse(proof.content[0].text)
    await visual({ ...args, id: 'unused' })
    const instance = { ...placement.node, x: 22, y: 30, w: 255, h: 255 }
    const common = {
      composition: 'Use the book as the subject',
      imagery: 'Print',
      typography: 'Grotesk',
    }
    const plan = {
      action: 'directions',
      revision: 1,
      frame: 'view',
      goal: 'Find a botanical title',
      directions: [
        { ...common, name: 'Bound', ops: [{ op: 'add', node: instance }] },
        {
          ...common,
          name: 'Flat',
          ops: [
            {
              op: 'add',
              node: { ...instance, y: 212, w: 256, h: 192, ref: 'volume_face' },
            },
          ],
        },
      ],
    }
    await assert.rejects(peer.tool('visual', plan), /Missing component/)
    const results = await voteForRenderedFixture(
      c,
      plan,
      (png) => png.data[4 * (png.width * 155 + 160)] !== 236,
    )
    assert.equal(results.candidates[0].verdict, 'revise')
    assert.equal(results.candidates[0].views[0].artwork[0].distorted, true)
    assert.equal(results.candidates[1].views[0].artwork[0].form, 'print face')
    assert.equal(results.candidates[0].creativeReview.maps.length, 2)
    const decision = {
      id: 'A',
      revision: 1,
      reason: 'Restore the 3:4 cover proportions.',
    }
    const fixed = await visual({
      ...decision,
      action: 'refine',
      ops: [{ op: 'set', id: instance.id, props: { h: 340 } }],
    })
    assert.equal(fixed.candidates[0].verdict, 'pass')
    assert.equal(fs.readFileSync(env.FORMA_PROJECT, 'utf8'), original)
    await visual({ ...decision, action: 'commit' })
    const saved = JSON.parse(fs.readFileSync(env.FORMA_PROJECT, 'utf8'))
    assert.equal(saved.revision, 2)
    assert.equal(saved.nodes.filter((n) => n.type === 'component').length, 2)
    assert.ok(
      saved.nodes.some((n) => n.type === 'text' && n.text === 'Alpine flora'),
    )
    assert.ok(!saved.nodes.some((n) => /^(unused|proof_)/.test(n.id)))
    assert.equal((await peer.tool('inspect', {})).revision, 2)
    const persisted = await peer.tool('visual', {
      action: 'critique',
      frame: 'view',
      focus: { subject: instance.id },
    })
    assert.equal(persisted.candidates[0].views[0].artwork[0].form, 'cover')
    assert.equal(persisted.candidates[0].views[0].read.subject, instance.id)
  },
)
