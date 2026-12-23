// Session metadata and reservations live only in the local editor process.
// The document remains portable, and exports contain no activity or identity.
const { playTargets } = require('./engine')
const leaseMs = 10 * 60 * 1000
const historyLimit = 80
function createTeam(now = Date.now) {
  const cursors = new Map()
  const agents = new Map(),
    claims = new Map(),
    activity = [],
    journal = []
  function clean(doc) {
    for (const [id, c] of cursors) if (now() - c.seen > 8000) cursors.delete(id)
    const frames = new Set(
      doc.nodes.filter((n) => n.type === 'frame').map((n) => n.id),
    )
    for (const [id, a] of agents) if (now() - a.seen > 60000) agents.delete(id)
    for (const [id, c] of claims)
      if (!agents.has(c.owner) || c.expires <= now() || !frames.has(id))
        claims.delete(id)
  }
  function touch(id, member) {
    if (!id) return
    if (agents.has(id) && now() - agents.get(id).seen > 60000) {
      agents.delete(id)
      for (const [frame, c] of claims) if (c.owner === id) claims.delete(frame)
    }
    if (!agents.has(id))
      agents.set(id, { id, name: 'Agent ' + id.slice(0, 6), task: '' })
    if (member) agents.get(id).name = member
    agents.get(id).seen = now()
  }
  function parents(doc, id) {
    const ids = []
    let n = doc.nodes.find((n) => n.id === id)
    while (n) {
      ids.push(n.id)
      n = doc.nodes.find((p) => p.id === n.parent)
    }
    return ids
  }
  function overlapping(doc, x, y) {
    return parents(doc, x).includes(y) || parents(doc, y).includes(x)
  }
  function status(doc, id) {
    clean(doc)
    return {
      revision: doc.revision,
      self: id,
      cursors: [...cursors.values()]
        .filter((c) => c.id !== id)
        .map(({ seen, ...rest }) => rest),
      agents: [...agents.values()].map(({ seen, ...a }) => a),
      claims: [...claims].map(([frame, c]) => ({
        frame,
        owner: c.owner,
        name: agents.get(c.owner)?.name,
        expiresAt: new Date(c.expires).toISOString(),
      })),
      recent: activity.slice(-12).reverse(),
    }
  }
  function collaborate(
    doc,
    id,
    { action = 'status', frame, name, task, page, x, y, selection = [] },
  ) {
    if (!id) throw Error('Use an MCP session for team actions.')
    clean(doc)
    if (action === 'cursor') {
      if (
        !doc.nodes.some((n) => n.type === 'page' && n.id === page) ||
        ![x, y].every(Number.isFinite) ||
        !Array.isArray(selection)
      )
        throw Error('Choose a page and numeric cursor coordinates.')
      if (!cursors.has(id) && cursors.size >= 200)
        throw Error('Too many active cursors.')
      const a = agents.get(id)
      cursors.set(id, {
        id,
        page,
        x,
        y,
        selection: selection
          .slice(0, 25)
          .filter((k) => doc.nodes.some((n) => n.id === k)),
        name: (
          a?.name ||
          String(name || 'Designer').trim() ||
          'Designer'
        ).slice(0, 48),
        seen: now(),
      })
      return { self: id, cursors: status(doc, id).cursors }
    }
    if (action === 'leave') {
      cursors.delete(id)
      agents.delete(id)
      clean(doc)
      return {}
    }
    touch(id)
    if (typeof name === 'string' && name.trim())
      agents.get(id).name = name.trim().slice(0, 48)
    if (typeof task === 'string')
      agents.get(id).task = task.trim().slice(0, 180)
    if (action === 'claim') {
      if (!doc.nodes.some((n) => n.id === frame && n.type === 'frame'))
        throw Error('Choose an existing frame to reserve.')
      for (const [f, c] of claims)
        if (c.owner !== id && overlapping(doc, f, frame))
          throw Error(
            'Frame ' + f + ' is reserved by ' + agents.get(c.owner).name + '.',
          )
      claims.set(frame, { owner: id, expires: now() + leaseMs })
    } else if (action === 'release') {
      if (frame && claims.has(frame) && claims.get(frame).owner !== id)
        throw Error('Only the owner can release this reservation.')
      for (const [f, c] of claims)
        if (c.owner === id && (!frame || frame === f)) claims.delete(f)
    } else if (action !== 'status') throw Error('Use status, claim or release.')
    return status(doc, id)
  }
  // Compare the write targets plus their structural dependencies. A stale
  // destructive edit, reorder or history operation always requires a reread.
  function access(doc, body) {
    const writes = new Set(),
      reads = new Set(),
      nodes = new Set()
    let strict = false
    if (!Array.isArray(body.ops) || body.action || body.document)
      return { barrier: true, writes, reads, nodes, strict: true }
    for (const o of body.ops) {
      if (['proposal', 'libraryUpdate', 'handoff', 'detach'].includes(o.op))
        return { barrier: true, writes, reads, nodes, strict: true }
      if (
        [
          'installLibrary',
          'theme',
          'setToken',
          'asset',
          'comment',
          'resolveComment',
          'reply',
          'preference',
          'forgetPreference',
          'saveFlowTest',
          'removeFlowTest',
        ].includes(o.op)
      ) {
        strict = true
        writes.add(o.op + ':' + (o.namespace || o.id))
      } else if (o.op === 'tokens') {
        for (const k of Object.keys(o.values)) writes.add('token:' + k)
      } else if (o.op === 'brief') writes.add('brief')
      else if (
        ['addReference', 'editReference', 'removeReference'].includes(o.op)
      ) {
        writes.add(
          'reference:' + (o.op === 'addReference' ? o.reference.id : o.id),
        )
        const f = o.op === 'addReference' ? o.reference.frame : o.props?.frame
        if (f) reads.add('exists:' + f)
        for (const frame of o.props?.frames || o.reference?.frames || [])
          reads.add('exists:' + frame)
        if (o.op === 'removeReference') strict = true
      } else {
        if (o.op === 'boolean') {
          strict = true
          for (const id of o.ids || []) {
            nodes.add(id)
            writes.add('node:' + id)
          }
        }
        const target = o.op === 'add' ? o.node.id : o.id
        const n = doc.nodes.find((n) => n.id === target)
        nodes.add(target)
        writes.add('node:' + target)
        for (const k of parents(doc, target)) reads.add('node:' + k)
        const props = o.op === 'add' ? o.node : o.props || {}
        for (const k of parents(doc, props.parent)) reads.add('node:' + k)
        for (const k of ['fill', 'stroke'])
          if (typeof props[k] === 'string' && props[k].startsWith('$'))
            reads.add('token:' + props[k].slice(1))
        if (
          o.op === 'set' &&
          ('w' in props || 'h' in props) &&
          ['frame', 'component', 'group'].includes(n?.type)
        ) {
          for (const c of doc.nodes)
            if (
              c.constraintX ||
              c.constraintY ||
              c.widthMode === 'fill' ||
              c.heightMode === 'fill'
            ) {
              if (parents(doc, c.id).includes(target)) {
                writes.add('node:' + c.id)
                nodes.add(c.id)
              }
            }
        }
        if (props.ref) reads.add('node:' + props.ref)
        for (const prop of playTargets)
          if (props[prop]) reads.add('exists:' + props[prop])
        if (
          o.op === 'add' ||
          o.op === 'remove' ||
          o.op === 'order' ||
          props.parent
        ) {
          for (const p of [n?.parent, props.parent].filter(Boolean)) {
            writes.add('order:' + p)
            if (
              doc.nodes.some(
                (v) =>
                  v.id === p && ['row', 'column', 'grid'].includes(v.layout),
              )
            )
              reads.add('order:' + p)
          }
        }
        if (
          o.op === 'remove' ||
          o.op === 'order' ||
          (o.op === 'set' && props.parent)
        )
          strict = true
      }
    }
    for (const key of writes) if (!key.startsWith('order:')) reads.add(key)
    return { writes, reads, nodes, strict }
  }
  function check(doc, body, id) {
    clean(doc)
    touch(id)
    const change = access(doc, body)
    if (body.revision !== doc.revision) {
      const diff = journal.filter((j) => j.revision > body.revision)
      const conflict = () =>
        Error(
          'Revision conflict. Current revision is ' +
            doc.revision +
            '. Inspect and reconcile before retrying.',
        )
      if (
        !Number.isSafeInteger(body.revision) ||
        change.strict ||
        !diff.length ||
        diff[0].revision !== body.revision + 1
      )
        throw conflict()
      for (const j of diff) {
        if (j.barrier) throw conflict()
        for (const key of j.writes)
          if (change.reads.has(key))
            throw Error(
              'Revision conflict on ' +
                key +
                ' at revision ' +
                j.revision +
                '. Inspect and reconcile.',
            )
      }
    }
    return change
  }
  function guard(doc, next, body, id, entry) {
    const before = new Map(doc.nodes.map((n) => [n.id, n])),
      after = new Map(next.nodes.map((n) => [n.id, n]))
    for (const k of before.keys())
      if (!after.has(k)) {
        entry.nodes.add(k)
        entry.writes.add('node:' + k)
        entry.writes.add('exists:' + k)
      }
    for (const k of after.keys())
      if (!before.has(k)) entry.writes.add('exists:' + k)
    if (body.ops?.some((o) => o.op === 'remove')) {
      for (const r of doc.references || [])
        if (
          (r.frame && !after.has(r.frame)) ||
          r.frames?.some((f) => !after.has(f))
        )
          entry.writes.add('reference:' + r.id)
      for (const n of before.values())
        if (playTargets.some((prop) => n[prop] && !after.has(n[prop]))) {
          entry.nodes.add(n.id)
          entry.writes.add('node:' + n.id)
        }
    }
    if (!id) return
    // Frame reservations cover descendants, reparenting, ancestors, and
    // deletion of a containing page. Global tokens and masters remain shared.
    for (const [frame, c] of claims) {
      if (c.owner === id) continue
      const targets = entry.barrier
        ? new Set(
            [...before.keys(), ...after.keys()].filter(
              (k) =>
                JSON.stringify(before.get(k)) !== JSON.stringify(after.get(k)),
            ),
          )
        : entry.nodes
      for (const k of targets) {
        if (overlapping(doc, k, frame) || overlapping(next, k, frame))
          throw Error(
            'Frame ' +
              frame +
              ' is reserved by ' +
              agents.get(c.owner).name +
              '. Choose another frame or wait for release.',
          )
      }
    }
  }
  function commit(doc, body, id, entry) {
    if (body.document) {
      claims.clear()
      activity.length = 0
    }
    clean(doc)
    journal.push({
      revision: doc.revision,
      writes: entry.writes,
      barrier:
        entry.barrier ||
        body.ops?.some((o) =>
          ['installLibrary', 'theme', 'setToken'].includes(o.op),
        ),
    })
    if (journal.length > historyLimit) journal.shift()
    activity.push({
      revision: doc.revision,
      by: agents.get(id)?.name || 'Editor / CLI',
      at: new Date(now()).toISOString(),
      action:
        body.action ||
        (body.document
          ? 'replace document'
          : body.ops
              .map((o) => o.op)
              .slice(0, 3)
              .join(', ')),
      targets: [...entry.writes]
        .filter((k) => !k.startsWith('order:') && !k.startsWith('exists:'))
        .slice(0, 8),
      merged: body.revision !== doc.revision - 1,
    })
    if (activity.length > 12) activity.shift()
  }
  return {
    touch,
    status,
    collaborate,
    check,
    guard,
    commit,
  }
}
module.exports = { createTeam }
