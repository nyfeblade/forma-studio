// Only the process that actually owns the HTTP listener opens storage.
// Explicit projects stay where the user put them. Default projects survive
// deleting a source checkout. An older checkout is copied, never moved.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')
const E = require('./engine')
const release = require('./package.json').version
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
function locations(env = process.env, root = __dirname) {
  const platformRoot =
    process.platform === 'win32'
      ? env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
  const data = path.resolve(
    env.FORMA_DATA_DIR || path.join(platformRoot, 'Forma Studio'),
  )
  const project = path.resolve(
    env.FORMA_PROJECT || path.join(data, 'project.json'),
  )
  const legacy = path.resolve(root, 'project.json')
  return {
    project,
    legacy: !env.FORMA_PROJECT && legacy !== project ? legacy : null,
    history: path.join(
      path.dirname(project),
      '.forma-history',
      path.basename(project),
    ),
  }
}
function read(file) {
  try {
    if (!fs.lstatSync(file).isFile())
      throw Error('Choose a regular project file, without a symbolic link.')
    return fs.readFileSync(file)
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}
function parse(bytes) {
  const doc = E.validate(JSON.parse(bytes.toString('utf8')))
  if (!Number.isSafeInteger(doc.revision) || doc.revision < 1)
    throw Error('Invalid saved revision. Open a recovery copy.')
  return doc
}
function writeNew(file, bytes) {
  fs.writeFileSync(file, bytes, { mode: 0o600, flag: 'wx', flush: true })
}
function atomicWrite(file, bytes, check) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    writeNew(tmp, bytes)
    check()
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
const versionId =
  /^(edit|replace|checkpoint|upgrade|legacy)-([0-9.]+)-r(\d+)-([a-f0-9]{64})\.json$/
function storage(paths = locations(), version = release) {
  const { project, legacy, history } = paths
  let expected = null
  function list() {
    if (!fs.existsSync(history)) return []
    return fs
      .readdirSync(history, { withFileTypes: true })
      .flatMap((f) => {
        const match = f.isFile() && f.name.match(versionId)
        if (!match) return []
        const stat = fs.statSync(path.join(history, f.name))
        return [
          {
            id: f.name,
            kind: match[1],
            version: match[2],
            revision: Number(match[3]),
            at: stat.mtime.toISOString(),
            bytes: stat.size,
          },
        ]
      })
      .sort((a, b) => b.at.localeCompare(a.at) || b.revision - a.revision)
  }
  function snapshot(kind, bytes, rev) {
    const id = kind + '-' + version + '-r' + rev + '-' + hash(bytes) + '.json'
    const file = path.join(history, id)
    if (!fs.existsSync(file)) {
      atomicWrite(file, bytes, () => {
        if (fs.existsSync(file)) throw Error('Backup already exists.')
      })
    }
    if (!read(file)?.equals(bytes))
      throw Error(
        'Backup verification failed. The original project was left unchanged.',
      )
    return id
  }
  function recover(id) {
    const match = typeof id === 'string' && id.match(versionId)
    if (!match) throw Error('Choose an existing version from the list.')
    const bytes = read(path.join(history, id))
    if (!bytes || hash(bytes) !== match[4])
      throw Error('Missing or damaged backup.')
    parse(bytes)
    return bytes
  }
  function locked(fn) {
    fs.mkdirSync(history, { recursive: true, mode: 0o700 })
    const lock = path.join(history, 'saving.lock')
    let fd
    try {
      fd = fs.openSync(lock, 'wx', 0o600)
    } catch (e) {
      if (e.code === 'EEXIST')
        throw Error(
          'This project is busy. Retry after the other save finishes. If a save was interrupted, see the recovery guide.',
        )
      throw e
    }
    try {
      fs.writeFileSync(fd, String(process.pid))
      return fn()
    } finally {
      fs.closeSync(fd)
      fs.unlinkSync(lock)
    }
  }
  function ensureCurrent() {
    const bytes = read(project)
    if ((bytes === null ? null : hash(bytes)) !== expected)
      throw Error(
        'The project changed on disk. No changes saved. Reopen the latest version and reconcile your changes.',
      )
    return bytes
  }
  function open(example) {
    return locked(() => {
      let bytes = read(project)
      const previous = list()
      if (legacy && fs.existsSync(legacy)) {
        const old = read(legacy)
        if (!old) throw Error('The old project changed while opening.')
        const imported = previous.some(
          (b) =>
            b.kind === 'legacy' && b.id.endsWith('-' + hash(old) + '.json'),
        )
        if (!imported) {
          if ((bytes && !bytes.equals(old)) || (!bytes && previous.length))
            throw Error(
              'Found separate projects in the checkout and data folder. Both were kept. Set FORMA_PROJECT to the file to open. Run node studio.cjs storage for paths.',
            )
          const doc = parse(old)
          snapshot('legacy', old, doc.revision)
          if (!bytes) {
            atomicWrite(project, old, ensureCurrent)
            bytes = old
          }
        }
      }
      if (bytes === null) {
        if (previous.length)
          throw Error(
            'Project file missing. Saved versions are available. Use node studio.cjs backups and recover a copy before continuing.',
          )
        return parse(Buffer.from(example))
      }
      const doc = parse(bytes)
      expected = hash(bytes)
      if (
        !list().some(
          (v) =>
            ['legacy', 'upgrade'].includes(v.kind) && v.version === version,
        )
      )
        snapshot('upgrade', bytes, doc.revision)
      return doc
    })
  }
  function checkpoint(doc) {
    return locked(() => {
      const old = ensureCurrent()
      const bytes = old || Buffer.from(JSON.stringify(doc, null, 2))
      const id = snapshot('checkpoint', bytes, doc.revision)
      if (!old) {
        atomicWrite(project, bytes, ensureCurrent)
        expected = hash(bytes)
      }
      return id
    })
  }
  function save(current, next, replacing) {
    const bytes = Buffer.from(JSON.stringify(next, null, 2))
    if (
      (next.references?.length || next.flowTests?.length) &&
      bytes.length > 29990000
    )
      throw Error('Document exceeds 30 MB. Use smaller images.')
    return locked(() => {
      const old = ensureCurrent()
      const previous = snapshot(
        replacing ? 'replace' : 'edit',
        old || Buffer.from(JSON.stringify(current, null, 2)),
        current.revision,
      )
      atomicWrite(project, bytes, ensureCurrent)
      expected = hash(bytes)
      // Pinned checkpoints, upgrades and pre-replacement copies never roll off.
      try {
        for (const b of list()
          .filter((v) => v.kind === 'edit')
          .slice(12))
          fs.unlinkSync(path.join(history, b.id))
      } catch (e) {
        console.error('Could not trim old versions: ' + e.message)
      }
      return previous
    })
  }
  return { paths, open, save, checkpoint, recover, list }
}
function readProject(file) {
  const bytes = read(file)
  if (!bytes) throw Error('Missing board file.')
  return parse(bytes)
}
module.exports = { locations, storage, writeNew, readProject }
