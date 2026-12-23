// Invert only the author's changes. The current value must still match the
// value that author wrote. Later changes to other fields and nodes survive.
const { isDeepStrictEqual: eq } = require('node:util')
const { createHash } = require('node:crypto')
const fs = require('node:fs'),
  path = require('node:path')
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const conflict = (where) => {
  throw Error(
    'Cannot undo or redo safely. Another edit changed ' +
      where +
      '. Inspect and reconcile instead.',
  )
}
function inverse(doc, from, to) {
  const out = structuredClone(doc)
  function field(obj, k, a, b, where) {
    if (eq(a, b)) return
    if (!eq(obj[k], a)) conflict(where + '.' + k)
    if (b === undefined) delete obj[k]
    else
      Object.defineProperty(obj, k, {
        value: structuredClone(b),
        writable: true,
        enumerable: true,
        configurable: true,
      })
  }
  const keys = (a, b) => new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys(from, to)) {
    if (key === 'revision' || eq(from[key], to[key])) continue
    if (
      [
        'nodes',
        'references',
        'preferences',
        'flowTests',
        'comments',
        'proposals',
      ].includes(key)
    ) {
      const map = (d) => new Map((d[key] || []).map((x) => [x.id, x]))
      const a = map(from),
        b = map(to),
        c = map(out)
      for (const id of new Set([...a.keys(), ...b.keys()])) {
        const x = a.get(id),
          y = b.get(id),
          z = c.get(id)
        if (eq(x, y)) continue
        if (!x || !y) {
          if (!eq(z, x)) conflict(id)
          if (!y) c.delete(id)
          else c.set(id, structuredClone(y))
        } else {
          if (!z) conflict(id)
          for (const k of keys(x, y)) field(z, k, x[k], y[k], id)
        }
      }
      const common = (x, y) => [...x.keys()].filter((k) => y.has(k))
      if (!eq(common(a, b), common(b, a))) {
        if (
          !eq(
            [...(out[key] || [])].map((n) => n.id),
            [...a.keys()],
          )
        )
          conflict(key + ' order')
        out[key] = [...b.keys()].map((id) => c.get(id))
      } else {
        const ids = (out[key] || []).map((n) => n.id).filter((id) => c.has(id))
        const insertAfter = new Map()
        let anchor = null
        for (const id of b.keys()) {
          if (!a.has(id)) {
            if (!insertAfter.has(anchor)) insertAfter.set(anchor, [])
            insertAfter.get(anchor).push(id)
          } else if (c.has(id)) anchor = id
        }
        const ordered = insertAfter.get(null) || []
        for (const id of ids) {
          ordered.push(id)
          if (insertAfter.has(id)) ordered.push(...insertAfter.get(id))
        }
        out[key] = ordered.map((id) => c.get(id))
      }
      if (!out[key].length && !to[key]) delete out[key]
    } else if (['libraries', 'tokens', 'assets', 'handoffs'].includes(key)) {
      const a = from[key] || {},
        b = to[key] || {}
      const dest = (out[key] ??= {})
      for (const k of keys(a, b)) field(dest, k, a[k], b[k], key)
      if (!Object.keys(dest).length && !to[key]) delete out[key]
    } else field(out, key, from[key], to[key], 'project')
  }
  return out
}
function createHistory(store) {
  const file = path.join(store.paths.history, 'activity.json')
  const stacks = new Map()
  let records = []
  function stack(author) {
    if (!stacks.has(author)) stacks.set(author, { undo: [], redo: [] })
    return stacks.get(author)
  }
  function record(r, before, after) {
    // Replacing a project starts a new timeline even if IDs happen to match.
    if (r.replace) stacks.clear()
    if (r.action === 'lock') return
    const s = stack(r.owner)
    if (r.action === 'undo' || r.action === 'redo') {
      s[r.action].pop()
      s[r.action === 'undo' ? 'redo' : 'undo'].push({
        before,
        after,
        replace: r.replace,
      })
    } else {
      s.undo.push({ before, after, replace: r.replace })
      s.redo = []
    }
    if (s.undo.length > 80) s.undo.shift()
  }
  function load(doc) {
    if (!fs.existsSync(file)) return
    try {
      const log = JSON.parse(fs.readFileSync(file, 'utf8'))
      let next = doc
      const rows = []
      for (const r of log.slice(-12).reverse()) {
        if (hash(next) !== r.after) break
        const before = JSON.parse(store.recover(r.id))
        rows.unshift([r, before, next])
        next = before
      }
      for (const row of rows) {
        records.push(row[0])
        record(...row)
      }
    } catch {
      console.error(
        'Undo history unavailable. Saved versions remain accessible.',
      )
    }
  }
  function prepare(doc, action, actor) {
    const last = stack(hash(actor))[action].at(-1)
    if (!last)
      throw Error(
        'No personal ' +
          action +
          ' available. The change may belong to another session.',
      )
    if (
      last.replace &&
      !eq({ ...doc, revision: 0 }, { ...last.after, revision: 0 })
    )
      conflict('the replaced document')
    return { doc: inverse(doc, last.after, last.before), replace: last.replace }
  }
  function commit(before, after, id, actor, action, replace) {
    const r = { id, after: hash(after), owner: hash(actor), action, replace }
    record(r, before, after)
    records = [...records, r].slice(-12)
    try {
      const tmp = file + '.' + process.pid + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(records), {
        flush: true,
        mode: 0o600,
      })
      fs.renameSync(tmp, file)
    } catch {
      console.error(
        'Could not save personal history. Use Version history for recovery.',
      )
    }
  }
  return { load, prepare, commit }
}
module.exports = { inverse, createHistory }
