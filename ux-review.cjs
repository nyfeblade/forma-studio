// Targeted, offline checks adapted from UI UX Pro Max. See ProMax-LICENSE.
// Recommendations are observations to verify, never a replacement brand brief.
const E = require('./engine')
const rules = {
  form: [
    [
      'focus-management',
      'Submit incomplete data by keyboard. Check that focus lands on the visible invalid field or summary and no panel covers it.',
    ],
    [
      'error-recovery',
      'Keep one field valid, correct another, and submit again. Verify the valid value survives and the old error clears.',
    ],
    [
      'submit-feedback',
      'Try two activations while pending. Check for a single result and a retry that preserves progress.',
    ],
  ],
  drawer: [
    [
      'escape-routes',
      'Open from a scrolled passage. Escape and Back should dismiss the surface and return focus to its opener at the same reading position.',
    ],
    [
      'focus-not-obscured',
      'Tab in both directions. Check the active control is visible, the background cannot steal input, and the open panel leaves a readable column.',
    ],
  ],
  navigation: [
    [
      'keyboard-nav',
      'Finish the task with Tab and Enter. Compare focus order with visual order and look for a trapped or unreachable action.',
    ],
    [
      'multi-step-progress',
      'Go forward, resize, then go back. Verify the same selection, step, scroll position and recovery route.',
    ],
  ],
  motion: [
    [
      'reduced-motion',
      'Repeat with reducedMotion true. Essential feedback and the resulting focus should survive skipped animation.',
    ],
    [
      'motion-meaning',
      'Interrupt or reverse the transition. Check for a stale overlay, a double action or lost input.',
    ],
  ],
  layout: [
    [
      'long-token-wrapping',
      'Try an unbroken identifier, a long translation and larger text. Check clipping and narrow columns between breakpoints.',
    ],
    [
      'compact-label-overflow',
      'Verify the key label and action remain legible and reachable on a short phone with other panels open.',
    ],
  ],
  data: [
    [
      'contextual-live-badge-updates',
      'Change a filter and check the count, status announcement, empty view and clear action without losing focus.',
    ],
  ],
}
function checks(prepared, frame, topic) {
  const { d, map } = prepared
  if (frame && map.get(frame)?.type !== 'frame')
    throw Error('Choose an existing frame to review.')
  if (topic && !Object.hasOwn(rules, topic))
    throw Error('Unknown review topic.')
  const found = new Set()
  if (topic) found.add(topic)
  else {
    const seen = new Set()
    function visit(n) {
      if (!n || seen.has(n.id) || n.hidden) return
      seen.add(n.id)
      const actions = E.interactionInfo(n).effects || []
      if (n.inputType || n.required || actions.includes('validate'))
        found.add('form')
      if (
        n.playAction === 'overlay' ||
        actions.some((x) => ['overlay', 'openOverlay', 'close'].includes(x))
      )
        found.add('drawer')
      if (n.link || actions.some((x) => ['navigate', 'back'].includes(x)))
        found.add('navigation')
      if ((n.transition && n.transition !== 'none') || n.afterMs)
        found.add('motion')
      if (n.type === 'instance') visit(map.get(n.ref))
      for (const c of E.children(d, n.id)) visit(c)
    }
    if (frame) visit(map.get(frame))
    else for (const n of d.nodes) if (n.type === 'frame') visit(n)
    found.add('layout')
  }
  const picks = []
  for (let i = 0; i < 3; i++)
    for (const k of found)
      if (rules[k][i] && picks.length < 5) {
        const [id, test] = rules[k][i]
        picks.push({ topic: k, id, test })
      }
  return {
    source: 'UI UX Pro Max · web quick reference',
    scope:
      'Potential checks only. Keep the brief, active reference details and approved components. Confirm failures in Play and the app before recommending changes.',
    checks: picks,
  }
}
function groups(issues) {
  const result = new Map()
  for (const { id, title, level, fix } of issues) {
    const key = title + '\0' + fix
    if (!result.has(key))
      result.set(key, { title, level, fix, count: 0, samples: [] })
    const group = result.get(key)
    group.count++
    if (group.samples.length < 3) group.samples.push(id)
  }
  return [...result.values()].sort(
    (a, b) => Number(b.level === 'error') - Number(a.level === 'error'),
  )
}
function geometry(p, frame) {
  const measurement = E.measure(p, frame)
  const problems = []
  const ids = new Set()
  for (const b of measurement.bounds) {
    ids.add(b.id)
    const n = p.map.get(b.id)
    if (n?.type !== 'text' || n.inputType || b.instance) continue
    const rows = E.lines(n)
      .map((x) => Array.from(x.trim()).length)
      .filter(Boolean)
    if (
      rows.length >= 4 &&
      rows.filter((n) => n <= 2).length / rows.length >= 0.7 &&
      !(n.text || '').includes('\n')
    )
      problems.push({
        id: b.id,
        reason: 'extreme wrapping',
        lines: rows.length,
        width: b.w,
        parent: n.parent,
      })
  }
  for (const item of measurement.overflow)
    problems.push({
      ...item,
      reason: item.reason === 'text' ? 'text overflow' : 'outside parent',
    })
  return { problems, ids }
}
function scan(doc, { frame, from = 1440, to = 320, height = 844 }) {
  if (
    !frame ||
    !doc.nodes.some((n) => n.id === frame && n.type === 'frame' && !n.hidden)
  )
    throw Error('Choose a visible frame for the width scan.')
  if (
    ![from, to, height].every(
      (x) => Number.isInteger(x) && x >= 240 && x <= 2400,
    )
  )
    throw Error('Scan widths and height must be 240–2400.')
  const step = from <= to ? 1 : -1
  const start = Date.now()
  let checked = 0
  for (let width = from; ; width += step) {
    const p = E.layout(doc, { frame, width, height })
    const { problems, ids } = geometry(p, frame)
    for (const issue of E.review(doc, p))
      if (ids.has(issue.id) && issue.title.startsWith('Control may be covered'))
        problems.push({ id: issue.id, reason: issue.title })
    checked++
    if (problems.length)
      return {
        from,
        to,
        height,
        checked,
        firstWidth: width,
        problems: problems.slice(0, 12),
        confirm:
          'Verify this width in Play. Text and occlusion checks are estimates.',
      }
    if (width === to)
      return { from, to, height, checked, firstWidth: null, complete: true }
    if (Date.now() - start >= 4000)
      return {
        from,
        to,
        height,
        checked,
        complete: false,
        resume: { frame, scan: true, from: width + step, to, height },
      }
  }
}
module.exports = { rules, checks, groups, geometry, scan }
