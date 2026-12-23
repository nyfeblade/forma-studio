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
    assert.equal((await c.request('tools/list')).tools.length, 7)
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
