// Drafts are private board metadata. Store only fields that changed. Apply
// the same conflict checks in both directions as a personal undo.
const E = require('./engine')
const { inverse } = require('./history.cjs')
const { isDeepStrictEqual: eq } = require('node:util')
const { randomUUID } = require('node:crypto')
const str = { type: 'string' },
  list = { type: 'array', items: str }
const tool = [
  'Propose alternative edits without changing artwork. Create requires revision, goal, reason, frames (ID array), criteria (string array) and ops. Optional owner, references, evidence, exceptions and tags. Drafts advance the revision. List or inspect proposals, preview one frame at a width, accept, revert, record a counterexample or retire guidance. Use guidance with query or frame to retrieve active decisions.',
  {
    action: {
      ...str,
      enum: [
        'list',
        'create',
        'inspect',
        'preview',
        'accept',
        'revert',
        'guidance',
        'counterexample',
        'retire',
      ],
    },
    confirmImpact: { type: 'boolean' },
    id: str,
    goal: str,
    owner: str,
    revision: { type: 'integer' },
    frames: list,
    criteria: {
      ...list,
      description:
        'Required for create. Supply at least one observable success condition.',
    },
    reason: {
      ...str,
      description: 'Required for create and retire. Explain the decision.',
    },
    evidence: str,
    exceptions: str,
    references: list,
    tags: list,
    query: str,
    frame: str,
    width: { type: 'integer' },
    height: { type: 'integer' },
    ops: { type: 'array', items: { type: 'object' } },
  },
  ['action'],
]
function diff(a, b) {
  const left = { nodes: [] },
    right = { nodes: [] }
  const index = new Map(b.nodes.map((n) => [n.id, n]))
  const old = new Set(a.nodes.map((n) => n.id))
  for (const n of a.nodes) {
    const m = index.get(n.id)
    if (!m) {
      left.nodes.push(n)
      continue
    }
    const x = { id: n.id },
      y = { id: n.id }
    for (const k of new Set([...Object.keys(n), ...Object.keys(m)]))
      if (!eq(n[k], m[k])) {
        if (Object.hasOwn(n, k)) x[k] = n[k]
        if (Object.hasOwn(m, k)) y[k] = m[k]
      }
    if (Object.keys(x).length > 1 || Object.keys(y).length > 1) {
      left.nodes.push(x)
      right.nodes.push(y)
    }
  }
  for (const m of b.nodes) if (!old.has(m.id)) right.nodes.push(m)
  if (
    a.nodes.length !== b.nodes.length ||
    b.nodes.some((n) => !old.has(n.id))
  ) {
    for (const [side, source] of [
      [left, a],
      [right, b],
    ]) {
      const changed = new Map(side.nodes.map((n) => [n.id, n]))
      side.nodes = source.nodes.map((n) => changed.get(n.id) || { id: n.id })
    }
  }
  for (const key of ['tokens', 'libraries'])
    if (!eq(a[key], b[key])) {
      left[key] = a[key]
      right[key] = b[key]
    }
  return [left, right]
}
function impact(a, b) {
  const before = new Map(a.nodes.map((n) => [n.id, n])),
    after = new Map(b.nodes.map((n) => [n.id, n]))
  const changed = new Set(
    [...before.keys(), ...after.keys()].filter(
      (k) => !eq(before.get(k), after.get(k)),
    ),
  )
  const tokens = []
  for (const k of new Set([
    ...Object.keys(a.tokens || {}),
    ...Object.keys(b.tokens || {}),
  ]))
    if (!eq(a.tokens?.[k], b.tokens?.[k])) tokens.push(k)
  const libs = new Set(
    Object.keys(b.libraries || {}).filter(
      (k) => !eq(a.libraries?.[k], b.libraries[k]),
    ),
  )
  const instances = new Set(),
    frames = new Set()
  for (const map of [before, after]) {
    const touched = new Set(changed)
    for (const n of map.values())
      if (
        [
          n.fill,
          ...(n.fills || []),
          n.stroke,
          ...(n.gradient?.stops || []).map((s) => s.color),
        ].some((c) => tokens.some((t) => c === '$' + t)) ||
        Object.values(n.bindings || {}).some((v) => libs.has(v.split('.')[0]))
      )
        touched.add(n.id)
    const dependencies = new Map()
    for (const n of map.values())
      if (n.type === 'instance')
        for (const ref of [
          n.ref,
          ...Object.values(n.variants || {}),
          ...Object.values(n.swaps || {}),
        ]) {
          if (!dependencies.has(ref)) dependencies.set(ref, [])
          dependencies.get(ref).push(n.id)
        }
    for (const id of touched) {
      const n = map.get(id)
      if (!n) continue
      if (n.type === 'instance') instances.add(n.id)
      if (n.type === 'frame') frames.add(n.id)
      if (n.parent) touched.add(n.parent)
      for (const use of dependencies.get(id) || []) touched.add(use)
    }
  }
  return {
    layers: [...changed],
    instances: [...instances],
    frames: [...frames],
    tokens,
    libraries: [...libs],
  }
}
function summary({ patch, ...p }) {
  return p
}
const text = (v, name, required = false) => {
  if (
    (required || v != null) &&
    (typeof v !== 'string' || (required && !v.trim()) || v.length > 4000)
  )
    throw Error('Supply ' + name + ' up to 4000 characters')
  return v?.trim() || ''
}
// Check the whole create envelope before applying or diffing what can be
// hundreds of operations. A client can fix all omissions in a single retry.
function checkDraft(a) {
  const missing = []
  if (!Number.isInteger(a.revision))
    missing.push('revision (current board revision)')
  for (const k of ['goal', 'reason'])
    if (typeof a[k] !== 'string' || !a[k].trim())
      missing.push(k + ' (nonempty text)')
  for (const k of ['frames', 'criteria', 'ops'])
    if (!Array.isArray(a[k]) || !a[k].length)
      missing.push(k + ' (nonempty array)')
  if (missing.length)
    throw Error(
      'Proposal create requires ' +
        missing.join(', ') +
        '. See guide topic schema for an example.',
    )
}
function request(doc, a, actor) {
  const { revision } = doc,
    all = doc.proposals || []
  const owner = text(a.owner, 'owner') || actor
  const p = all.find((v) => v.id === a.id)
  if (a.action === 'list' || a.action === 'guidance') {
    const terms = String(a.query || '')
      .toLowerCase()
      .split(/\s+/)
    return {
      revision,
      items: all
        .filter(
          (v) =>
            (a.action === 'list' || (v.status === 'accepted' && !v.retired)) &&
            (!a.frame ||
              v.frames.includes(a.frame) ||
              v.impact.frames.includes(a.frame)) &&
            terms.every((t) =>
              JSON.stringify(summary(v)).toLowerCase().includes(t),
            ),
        )
        .map((v) => {
          const item = summary(v)
          if (a.action === 'guidance' && item.references)
            item.references = item.references.filter((id) =>
              doc.references?.some(
                (r) => r.id === id && r.status !== 'superseded',
              ),
            )
          return item
        }),
    }
  }
  if (a.action === 'inspect' && p)
    return { revision, proposal: summary(p), changes: p.patch }
  if (a.action === 'create') checkDraft(a)
  if (a.action !== 'preview' && a.revision !== revision)
    throw Error('Revision conflict. Refresh your board.')
  let next = doc,
    item
  if (a.action === 'create') {
    if (
      a.ops.length > 500 ||
      a.ops.some(
        (o) =>
          !o ||
          ![
            'add',
            'set',
            'tokens',
            'theme',
            'setToken',
            'point',
            'boolean',
            'remove',
          ].includes(o.op),
      )
    )
      throw Error(
        'Supply 1–500 operations using add, set, tokens, theme, setToken, point, boolean or remove.',
      )
    for (const k of ['criteria', 'frames', 'references', 'tags']) {
      const entries = a[k] ?? []
      if (!Array.isArray(entries) || entries.length > 500)
        throw Error('Supply ' + k)
      entries.forEach((s) => text(s, k, true))
    }
    for (const id of a.references || [])
      if (
        !doc.references?.some((r) => r.id === id && r.status !== 'superseded')
      )
        throw Error('Unknown reference ' + id)
    const draft = E.apply(doc, a.ops)
    E.checkLocks(doc, draft, {})
    for (const id of a.frames)
      if (!draft.nodes.some((n) => n.id === id && n.type === 'frame'))
        throw Error('Unknown frame ' + id)
    if (
      !eq(doc.references, draft.references) ||
      !eq(doc.preferences, draft.preferences) ||
      !eq(doc.comments, draft.comments) ||
      !eq(doc.assets, draft.assets)
    )
      throw Error(
        'Keep references, comments and shared assets intact. Upload new assets before proposing.',
      )
    const patch = diff(doc, draft),
      changes = impact(doc, draft)
    for (const op of a.ops)
      if (op.op === 'setToken')
        changes.tokens.push(op.namespace + '.' + op.path)
    if (
      !changes.tokens.length &&
      !changes.layers.length &&
      !changes.libraries.length
    )
      throw Error('No changes to propose.')
    if (JSON.stringify(patch).length > 2000000)
      throw Error('Split this proposal into smaller changes.')
    item = {
      id: 'p_' + randomUUID(),
      status: 'draft',
      owner,
      base: revision,
      goal: text(a.goal, 'goal', true),
      criteria: a.criteria,
      reason: text(a.reason, 'reason', true),
      evidence: text(a.evidence, 'evidence'),
      exceptions: text(a.exceptions, 'exceptions'),
      tags: a.tags || [],
      references: a.references || [],
      frames: a.frames,
      impact: changes,
      patch,
    }
  } else {
    if (!p) throw Error('Unknown proposal')
    item = { ...p }
    if (['accept', 'revert', 'preview'].includes(a.action)) {
      const reverse = a.action === 'revert'
      if (p.status !== (reverse ? 'accepted' : 'draft'))
        throw Error('Review a draft or revert an accepted decision.')
      const [from, to] = reverse ? [...p.patch].reverse() : p.patch
      if (
        [from, to].some((obj) =>
          Object.keys(obj).some(
            (k) => !['nodes', 'libraries', 'tokens'].includes(k),
          ),
        )
      )
        throw Error('Invalid proposal data')
      next = E.validate(inverse(doc, from, to))
      E.checkLocks(doc, next, {})
      item.impact = impact(doc, next)
      item.impact.tokens = [
        ...new Set([...p.impact.tokens, ...item.impact.tokens]),
      ]
      if (a.action === 'preview')
        return {
          revision,
          proposal: summary(item),
          preview: E.exportDesign(next),
        }
      if (
        !reverse &&
        item.impact.instances.some((id) => !p.impact.instances.includes(id)) &&
        !a.confirmImpact
      )
        throw Error(
          'Another instance now uses this master. Preview the updated impact and set confirmImpact with this revision.',
        )
      item.status = reverse ? 'reverted' : 'accepted'
      item[reverse ? 'revertedAt' : 'acceptedAt'] = revision + 1
      item.reviewer = actor
      if (a.evidence) item.evidence = text(a.evidence, 'evidence')
    } else if (p.status === 'accepted' && a.action === 'counterexample') {
      item.counterexamples = [
        ...(p.counterexamples || []),
        text(a.evidence, 'counterexample', true),
      ]
    } else if (p.status === 'accepted' && a.action === 'retire') {
      item.retired = {
        revision: revision + 1,
        reason: text(a.reason, 'retirement reason', true),
      }
    } else throw Error('Choose an accepted decision to retire or add evidence.')
  }
  next = {
    ...next,
    proposals: p ? all.map((v) => (v.id === p.id ? item : v)) : [...all, item],
  }
  return { revision: revision + 1, proposal: summary(item), next }
}
module.exports = { tool, request, impact }
