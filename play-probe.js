// Browser-side adapter used only in the MCP client's isolated Play context.
// Only the native Play runtime handles actions, form validation and navigation.
const E = Engine,
  $ = (selector) => document.querySelector(selector),
  dlg = $('dialog'),
  canvasAssets = {}
let doc, layout, stopPlay, readPlay, clock
function modal(title) {
  stopPlay?.()
  $('dialog strong').textContent = title
  dlg.showModal()
}
function btn(icon, title, attr) {
  return (
    '<button ' + attr + ' title="' + title + '">' + icons[icon] + '</button>'
  )
}
function manualClock() {
  let now = 0,
    next
  return {
    performance: { now: () => now },
    setTimeout(fn, ms) {
      next = { fn, time: now + ms }
      return next
    },
    clearTimeout(timer) {
      if (next === timer) next = null
    },
    advance(ms) {
      const end = now + ms
      let count = 0
      while (next && next.time <= end) {
        if (++count > 100)
          throw Error(
            'Over 100 timed transitions. Check the flow for a timer loop.',
          )
        const { fn, time } = next
        next = null
        now = time
        fn()
      }
      now = end
    },
  }
}
async function launchPlay({ design, frame, manual, screen }) {
  doc = design
  layout = E.layout(doc)
  clock = manual ? manualClock() : window
  readPlay = play(layout.map.get(frame), clock, screen)
  await document.fonts.ready
}
function activeLayer(id, instance) {
  const { current } = readPlay()
  const items = [...current.svg.querySelectorAll('g[data-play-id]')].filter(
    (g) =>
      g.dataset.playId === id &&
      (!instance || g.closest('[data-id]')?.dataset.id === instance) &&
      g.getClientRects().length,
  )
  if (items.length > 1) throw Error('Repeated layer. Supply the instance ID.')
  return items[0]
}
function controlFor(group) {
  if (!group) return null
  return (
    group.querySelector(
      ':scope > foreignObject > [data-field],:scope > foreignObject > label > [data-field]',
    ) || group
  )
}
function inView(el) {
  const b = el.getBoundingClientRect()
  let left = Math.max(b.left, 0),
    top = Math.max(b.top, 0),
    right = Math.min(b.right, innerWidth),
    bottom = Math.min(b.bottom, innerHeight)
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (!parent.matches('[data-scroll],#dialogbody,.playOverlay,svg,dialog'))
      continue
    const r = parent.getBoundingClientRect()
    left = Math.max(left, r.left)
    top = Math.max(top, r.top)
    right = Math.min(right, r.right)
    bottom = Math.min(bottom, r.bottom)
  }
  return right > left && bottom > top
}
function regionInfo(el) {
  return {
    x: el.scrollLeft,
    y: el.scrollTop,
    maxX: Math.max(0, el.scrollWidth - el.clientWidth),
    maxY: Math.max(0, el.scrollHeight - el.clientHeight),
  }
}
function scrollContainer(group) {
  const { current } = readPlay()
  if (!group)
    return current.overlay ? current.svg.parentElement : $('#dialogbody')
  const region = [...group.querySelectorAll('[data-scroll]')].find(
    (el) => el.closest('[data-play-id]') === group,
  )
  return (
    region ||
    (group.dataset.playId === current.frame.id ? scrollContainer() : null)
  )
}
function describeLayer(g) {
  const id = g.dataset.playId,
    layer = readPlay().current.prepared.map.get(id),
    el = controlFor(g)
  const info = {
    id,
    name: String(layer.name || id).slice(0, 180),
    inView: inView(el),
  }
  const box = el.getBoundingClientRect(),
    root = readPlay().current.svg.getBoundingClientRect()
  info.bounds = {
    x: Math.round(box.left - root.left),
    y: Math.round(box.top - root.top),
    w: Math.round(box.width),
    h: Math.round(box.height),
  }
  if (g.dataset.id === id) {
    const frame = readPlay().current.frame
    info.layout = {
      x: Math.round(layer.ax - frame.ax),
      y: Math.round(layer.ay - frame.ay),
      w: Math.round(layer.w),
      h: Math.round(layer.h),
    }
  }
  if (info.inView && (layer.inputType || g.getAttribute('role') === 'button')) {
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    )
    if (hit && !g.contains(hit)) {
      const cover = hit.closest('[data-play-id]')
      if (cover) info.centerCoveredBy = cover.dataset.playId
    }
  }
  const instance = g.closest('[data-id]')?.dataset.id
  if (instance && instance !== id) info.instance = instance
  if (layer.inputType) {
    info.kind = layer.inputType
    info.required = !!el.required
    info.invalid = el.getAttribute('aria-invalid') === 'true'
    info.focused = document.activeElement === el
    if (layer.inputType === 'checkbox') info.checked = el.checked
    else if (layer.inputType === 'password') info.filled = !!el.value
    else info.value = el.value.slice(0, 1024)
    if (layer.minLength) info.minLength = layer.minLength
    if (layer.choices)
      info.choices = layer.choices.slice(0, 50).map((v) => v.slice(0, 100))
  } else if (g.getAttribute('role') === 'button') {
    info.kind = 'button'
    info.focused = el === document.activeElement
    const behavior = E.interactionInfo(layer)
    Object.assign(info, behavior)
    info.action =
      layer.playAction ||
      (layer.link
        ? 'navigate'
        : behavior.effects?.length === 1
          ? behavior.effects[0]
          : 'interactions')
    if (layer.link) info.link = layer.link
    if (layer.elseLink) info.elseLink = layer.elseLink
    if (layer.branch) info.branch = layer.branch
  } else info.kind = layer.type
  if (layer.inputType && layer.interactions?.length)
    Object.assign(info, E.interactionInfo(layer))
  if (layer.scroll) info.scroll = regionInfo(scrollContainer(g))
  if (layer.type === 'text' && !layer.inputType)
    info.text = [...g.querySelectorAll('text > tspan')]
      .map((s) => s.textContent)
      .join(' ')
      .slice(0, 1024)
  return info
}
function playState() {
  const { current, background, canGoBack } = readPlay()
  const { frame, svg } = current
  const layers = []
  let truncated = false,
    bytes = 0
  for (const g of svg.querySelectorAll('g[data-play-id]')) {
    const layer = readPlay().current.prepared.map.get(g.dataset.playId)
    if (
      !layer.scroll &&
      layer.type !== 'text' &&
      !g.hasAttribute('role') &&
      !layer.blockedEmbed
    )
      continue
    if (!g.getClientRects().length) continue
    if (bytes >= 32000 || layers.length >= 160) {
      truncated = true
      break
    }
    const info = describeLayer(g)
    if (layer.blockedEmbed) info.kind = 'blockedHTML'
    layers.push(info)
    bytes += JSON.stringify(info).length
  }
  const keyboard = [
    ...svg.querySelectorAll('input,textarea,select,[tabindex="0"]'),
  ]
    .filter((el) => !el.disabled && el.getClientRects().length)
    .map((el) => ({
      id: el.closest('[data-play-id]')?.dataset.playId,
      role: el.getAttribute('role') || el.type || el.localName,
      name: el.getAttribute('aria-label') || '',
      required: !!el.required,
    }))
  const measured = E.measure(current.prepared, frame.id)
  return {
    keyboard: keyboard.slice(0, 160),
    keyboardTruncated: keyboard.length > 160,
    width: readPlay().screen?.width ?? frame.w,
    height: readPlay().screen?.height ?? frame.h,
    contentSize: { width: frame.w, height: frame.h },
    overflow: !!measured.overflow.length,
    issues: measured.overflow.slice(0, 80),
    warnings: measured.warnings,
    frame: frame.id,
    name: frame.name,
    overlay: current.overlay,
    underlay: background?.frame.id,
    canGoBack,
    error: $('#playFeedback').hidden ? '' : $('#playFeedback').textContent,
    focus:
      document.activeElement.closest('[data-play-id]')?.dataset.playId ?? null,
    timer: frame.afterLink
      ? {
          to: frame.afterLink,
          remainingMs: Math.max(
            0,
            Math.ceil(
              current.delay - clock.performance.now() + current.started,
            ),
          ),
        }
      : null,
    scroll: regionInfo(scrollContainer()),
    layers,
    truncated,
  }
}
