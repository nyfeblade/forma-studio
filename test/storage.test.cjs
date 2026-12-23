const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { locations, storage } = require('../storage.cjs')
const original = require('../example.json')
function fixture(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'forma update '))
  t.after(() =>
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }),
  )
  const paths = locations(
    { FORMA_DATA_DIR: path.join(folder, 'user data') },
    folder,
  )
  const src =
    'data:image/webp;base64,' +
    fs.readFileSync(path.join(__dirname, '../peaks.webp')).toString('base64')
  const data = {
    ...original,
    revision: 23,
    name: 'Saved before upgrade',
    extension: { custom: 'keep me' },
    references: [
      {
        id: 'ref_one',
        name: 'Photography',
        source: 'Editorial guide',
        notes: 'Retain this framing.',
        frame: 'discover',
        src,
      },
    ],
  }
  const bytes = Buffer.from(JSON.stringify(data) + '\n')
  return { paths, data, bytes, folder }
}
test('legacy migration keeps the original and survives a checkout replacement and another release', (t) => {
  const { paths, data, bytes } = fixture(t)
  fs.writeFileSync(paths.legacy, bytes)
  const first = storage(paths, '1.2.0')
  assert.deepEqual(first.open(), data)
  assert.deepEqual(fs.readFileSync(paths.project), bytes)
  assert.deepEqual(first.recover(first.list()[0].id), bytes)
  const next = { ...data, revision: 24, name: 'New title' }
  first.save(data, next, false)
  assert.deepEqual(fs.readFileSync(paths.legacy), bytes)
  assert.deepEqual(storage(paths, '1.2.0').open(), next)
  fs.unlinkSync(paths.legacy)
  const second = storage(paths, '1.3.0')
  const before = fs.readFileSync(paths.project)
  assert.deepEqual(second.open(), next)
  assert.deepEqual(fs.readFileSync(paths.project), before)
  assert.deepEqual(
    second.recover(second.list().find((v) => v.kind === 'upgrade').id),
    before,
  )
  fs.writeFileSync(
    paths.legacy,
    JSON.stringify({ ...data, name: 'Independent edit' }),
  )
  assert.throws(() => storage(paths).open(), /separate projects/)
  assert.deepEqual(fs.readFileSync(paths.project), before)
  assert.equal(
    JSON.parse(fs.readFileSync(paths.legacy)).name,
    'Independent edit',
  )
})
test('competing studio, interrupted save and external edits cannot overwrite a newer project', (t) => {
  const { paths, data, bytes } = fixture(t)
  const first = storage(paths),
    second = storage(paths)
  const start = first.open(bytes)
  assert.deepEqual(second.open(bytes), start)
  const edited = { ...data, name: 'Edited', revision: 24 }
  first.save(start, edited, false)
  const saved = fs.readFileSync(paths.project)
  assert.throws(() => second.save(start, data, false), /changed on disk/)
  const lock = path.join(paths.history, 'saving.lock')
  fs.writeFileSync(lock, 'interrupted')
  assert.throws(() => first.save(edited, data, false), /busy/)
  fs.unlinkSync(lock)
  assert.deepEqual(fs.readFileSync(paths.project), saved)
  // Simulate a failure between writing the candidate and committing its rename.
  const rename = fs.renameSync
  try {
    fs.renameSync = (src, dst) => {
      if (dst === paths.project) throw Error('write failed')
      return rename(src, dst)
    }
    assert.throws(() => first.save(edited, data, false), /write failed/)
  } finally {
    fs.renameSync = rename
  }
  assert.deepEqual(fs.readFileSync(paths.project), saved)
  assert.deepEqual(first.recover(first.list()[0].id), saved)
  fs.writeFileSync(paths.project, bytes)
  assert.throws(() => first.save(edited, data, false), /changed on disk/)
  assert.deepEqual(fs.readFileSync(paths.project), bytes)
  fs.unlinkSync(paths.project)
  assert.throws(() => storage(paths).open(bytes), /file missing/)
})
test('checkpoints survive autosave rotation and recover to new files only', (t) => {
  const { paths, data, bytes, folder } = fixture(t)
  const store = storage(paths)
  let current = store.open(bytes)
  const checkpoint = store.checkpoint(current)
  assert.deepEqual(storage(paths).open(), data)
  for (let i = 0; i < 16; i++) {
    const next = {
      ...current,
      revision: current.revision + 1,
      name: 'Draft ' + i,
    }
    store.save(current, next, i === 0)
    current = next
  }
  const list = store.list()
  assert.equal(list.filter((b) => b.kind === 'edit').length, 12)
  assert.equal(list.filter((b) => b.kind === 'replace').length, 1)
  const out = path.join(folder, 'recovered.json')
  const recover = () =>
    execFileSync(
      process.execPath,
      [path.resolve(__dirname, '../studio.cjs'), 'recover', checkpoint, out],
      { env: { ...process.env, FORMA_PROJECT: paths.project }, stdio: 'pipe' },
    )
  recover()
  assert.deepEqual(JSON.parse(fs.readFileSync(out)), data)
  assert.throws(recover, /EEXIST/)
  assert.deepEqual(JSON.parse(fs.readFileSync(paths.project)), current)
  fs.writeFileSync(
    path.join(paths.history, checkpoint),
    JSON.stringify(current),
  )
  assert.throws(() => store.recover(checkpoint), /damaged backup/)
  assert.throws(() => store.recover('../' + checkpoint), /existing version/)
})
test('unsupported or corrupt projects are never replaced with the example', (t) => {
  const { paths, data, bytes } = fixture(t)
  fs.mkdirSync(path.dirname(paths.project), { recursive: true })
  for (const bad of [
    '{',
    'null',
    JSON.stringify({ ...data, formatVersion: 9 }),
  ]) {
    fs.writeFileSync(paths.project, bad)
    assert.throws(() => storage(paths).open(bytes))
    assert.equal(fs.readFileSync(paths.project, 'utf8'), bad)
  }
})

test('1.7 upgrade keeps frame links, reference notes, locked pages and alternative drafts byte for byte', (t) => {
  const { paths, data } = fixture(t)
  const E = require('../engine.js'),
    P = require('../proposals.cjs')
  const source = structuredClone(data)
  source.nodes.push({
    type: 'page',
    name: 'Archive',
    locked: true,
    id: 'locked',
  })
  const old = storage(paths, '1.7.0')
  const bytes = Buffer.from(JSON.stringify(source, null, 2))
  const opened = old.open(bytes)
  const checkpoint = old.checkpoint(opened)
  const current = storage(paths, '1.8.0')
  const restored = current.open()
  assert.deepEqual(restored, source)
  assert.deepEqual(fs.readFileSync(paths.project), bytes)
  const draft = P.request(
    restored,
    {
      action: 'create',
      revision: source.revision,
      goal: 'Review a title',
      frames: ['discover'],
      criteria: ['Fits'],
      references: ['ref_one'],
      reason: 'Retain navigation',
      ops: [{ op: 'set', id: 'intro', props: { text: 'Shorter heading' } }],
    },
    'Editor',
  )
  const next = { ...draft.next, revision: draft.revision }
  current.save(restored, next, false)
  const reloaded = storage(paths, '1.8.0').open()
  assert.deepEqual(reloaded, next)
  assert.equal(reloaded.proposals[0].references[0], 'ref_one')
  assert.deepEqual(current.recover(checkpoint), bytes)
  assert.equal(E.exportDesign(reloaded).proposals, undefined)
})
