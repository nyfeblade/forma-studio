// Merge a published version into the user's copy. Any disagreement at the
// same property blocks the entire write. Updates use the same checks as previews.
const { isDeepStrictEqual: equal } = require('node:util')
const E = require('./engine')
const { impact } = require('./proposals.cjs')
const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const newer = (x, y) => x.localeCompare(y, 'en', { numeric: true }) > 0
function update(doc, ns, previous, incoming, install) {
  const current = doc.libraries[ns]
  if (
    previous.name !== current.name ||
    previous.version !== current.version ||
    incoming.name !== current.name ||
    !newer(incoming.version, current.version)
  )
    throw Error('Choose a newer release of the installed library.')
  const conflicts = [],
    changes = [],
    local = []
  function merge(base, mine, theirs, path) {
    if (equal(base, theirs)) return mine
    if (equal(mine, theirs)) return mine
    if ([base, mine, theirs].every(record)) {
      const fields = []
      for (const k of new Set([
        ...Object.keys(base),
        ...Object.keys(mine),
        ...Object.keys(theirs),
      ])) {
        const v = merge(base[k], mine[k], theirs[k], path + '.' + k)
        if (v !== undefined) fields.push([k, v])
      }
      return Object.fromEntries(fields)
    }
    if (!equal(mine, base)) {
      conflicts.push(path)
      return mine
    }
    changes.push(path)
    return theirs
  }
  const nodes = (kit) =>
    new Map(
      install(kit, ns)
        .filter((o) => o.node)
        .map((o) => [o.node.id, o.node]),
    )
  const before = nodes(previous),
    after = nodes(incoming)
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const merged = new Map(byId)
  const themes = merge(
    previous.themes,
    current.themes,
    incoming.themes,
    'themes',
  )
  const library = {
    ...current,
    themes,
    version: incoming.version,
    baseline: incoming,
  }
  if (!Object.hasOwn(themes, current.theme))
    conflicts.push('Active theme ' + current.theme + ' is missing.')
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const orig = before.get(id),
      mine = byId.get(id),
      incomingNode = after.get(id)
    if (!orig && mine && incomingNode) {
      conflicts.push(id + '.id')
      continue
    }
    if (orig && !incomingNode && Object.hasOwn(doc.handoffs || {}, id))
      conflicts.push(id + '.handoff')
    if (!equal(orig, mine)) local.push(id)
    if (orig && incomingNode && orig.type !== incomingNode.type) {
      conflicts.push(id + '.type')
      continue
    }
    const node = merge(orig, mine, incomingNode, id)
    if (node) merged.set(id, node)
    else merged.delete(id)
  }
  // Never lose a slot override when an upgrade removes or repurposes it.
  for (const layer of merged.values())
    if (layer.type === 'instance') {
      const masters = new Set([
        layer.ref,
        ...Object.values(layer.variants || {}),
      ])
      for (const id of Object.keys(layer.overrides || {})) {
        const used = [...before.values()].filter(
          (n) => n.slot === id && masters.has(n.parent),
        )
        if (
          (before.has(id) && !merged.has(id)) ||
          used.some((n) => merged.get(n.id)?.slot !== id)
        )
          conflicts.push(layer.id + '.overrides.' + id)
      }
    }
  const output = doc.nodes
    .filter((n) => merged.has(n.id))
    .map((n) => merged.get(n.id))
  for (const [id, node] of after) {
    if (!merged.has(id) || byId.has(id)) continue
    const siblings = [...after.values()]
      .filter((n) => n.parent === node.parent)
      .map((n) => n.id)
    const next = siblings
      .slice(siblings.indexOf(id) + 1)
      .find((k) => byId.has(k) && merged.has(k))
    const at = next ? output.findIndex((n) => n.id === next) : output.length
    output.splice(at, 0, merged.get(id))
  }
  // Reordering only library siblings leaves unrelated board content in place.
  for (const parent of new Set([...after.values()].map((n) => n.parent))) {
    if (!parent) continue
    const order = (map) =>
      [...map.values()]
        .filter(
          (n) =>
            n.parent === parent &&
            before.get(n.id)?.parent === parent &&
            after.get(n.id)?.parent === parent &&
            merged.has(n.id),
        )
        .map((n) => n.id)
    const old = order(before),
      wanted = order(after)
    if (equal(old, wanted)) continue
    if (!equal(order(byId), old) && !equal(order(byId), wanted)) {
      conflicts.push(parent + '.order')
      continue
    }
    const sequence = [...after.values()].filter(
      (n) => n.parent === parent && merged.get(n.id)?.parent === parent,
    )
    let i = 0
    for (let j = 0; j < output.length; j++)
      if (
        output[j].parent === parent &&
        after.get(output[j].id)?.parent === parent
      )
        output[j] = merged.get(sequence[i++].id)
    changes.push(parent + '.order')
  }
  const next = {
    ...doc,
    libraries: { ...doc.libraries, [ns]: library },
    nodes: output,
  }
  if (!conflicts.length) {
    try {
      E.validate(next)
      E.checkLocks(doc, next, {})
    } catch (err) {
      conflicts.push(err.message)
    }
  }
  const report = {
    from: current.version,
    to: incoming.version,
    namespace: ns,
    revision: doc.revision,
    conflicts,
    changes,
    local,
  }
  if (!conflicts.length) report.impact = impact(doc, next)
  return { report, next }
}
module.exports = { update, newer }
