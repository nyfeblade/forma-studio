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
    assert.equal((await c.request('tools/list')).tools.length, 9)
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
      c.tool('record_reference', { name: 'Stale', notes: 'test', revision: 1 }),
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
