// The stdio client owns one short-lived, offline browser. The team server
// never accepts arbitrary browser commands or hosts an agent's test inputs.
const path = require('node:path')
const E = require('./engine')
const str = { type: 'string' },
  bool = { type: 'boolean' },
  int = { type: 'integer' }
const conditions = {
  width: int,
  height: int,
  overflow: bool,
  x: int,
  y: int,
  w: int,
  h: int,
  frame: str,
  overlay: bool,
  underlay: str,
  scrollY: int,
  scrollX: int,
  error: str,
  focus: str,
  visible: bool,
  inView: bool,
  text: str,
  value: str,
  checked: bool,
  invalid: bool,
}
const actions = [
  'resize',
  'click',
  'hover',
  'doubleClick',
  'drag',
  'fill',
  'type',
  'select',
  'check',
  'press',
  'scroll',
  'wait',
  'advance',
  'assert',
  'back',
  'restart',
]
const stepProps = {
  width: { ...int, minimum: 280, maximum: 2560 },
  height: { ...int, minimum: 280, maximum: 1800 },
  action: { ...str, enum: actions },
  target: { ...str, description: 'Layer ID in the active frame or overlay.' },
  instance: { ...str, description: 'Instance ID for repeated layers.' },
  value: { ...str, description: 'Synthetic text or exact dropdown option.' },
  checked: bool,
  key: str,
  x: int,
  y: int,
  ms: { ...int, minimum: 0, maximum: 60000 },
  expect: {
    type: 'object',
    properties: conditions,
    additionalProperties: false,
    minProperties: 1,
  },
}
const props = {
  ...stepProps,
  action: {
    ...str,
    enum: [
      'saveTest',
      'tests',
      'replay',
      'removeTest',
      'start',
      'state',
      'audit',
      'run',
      'screenshot',
      'stop',
      ...actions,
    ],
  },
  frame: { ...str, description: 'Starting frame ID. Required on start.' },
  revision: int,
  decision: {
    ...str,
    description:
      'Design intent behind the test. saveTest stores a passing flow, synthetic inputs and per-step previews on this board.',
  },
  id: { ...str, description: 'Saved test ID for replay or removeTest.' },
  auto: { ...bool, description: 'Replay after MCP edits. Defaults to true.' },

  reducedMotion: {
    ...bool,
    description: 'Emulate reduced motion on start. Defaults to true.',
  },
  manualTime: {
    ...bool,
    description: 'On start, freeze native timers until advance.',
  },
  screenshot: {
    ...bool,
    description:
      'Attach the current Play view as a PNG, including on a failed step.',
  },
  steps: {
    type: 'array',
    minItems: 1,
    maxItems: 60,
    items: {
      type: 'object',
      properties: stepProps,
      required: ['action'],
      additionalProperties: false,
    },
  },
}
const tool = [
  'Interact with native prototypes in a private browser. Start with frame ID, optionally revision, width, height, manualTime and steps. Use resize with width and height to reflow the same session. Assert width, height, overflow or target x/y/w/h. Inspect state for layer IDs and keyboard order. Use audit to check active artwork with axe-core. Use click, doubleClick, hover or drag with x/y deltas, enter values, scroll, or press keys. Perform one action per call or run steps. Assert or wait with expect. Failures stop the batch and include the observed state. Use synthetic inputs. Use saveTest with revision, decision, frame, steps and assertions to persist a verified design decision. tests lists saved checks, replay runs one by id, removeTest deletes it. Assert scrollY and underlay to check reading position and overlays. After a fix start on the latest revision. See guide topic schema.',
  props,
  ['action'],
]
const idPattern = /^[a-zA-Z][\w-]{0,99}$/
const check = (ok, message) => {
  if (!ok) throw Error(message)
}
function validate(input, schema) {
  check(
    input && typeof input === 'object' && !Array.isArray(input),
    'Expected a Play object.',
  )
  for (const [key, v] of Object.entries(input)) {
    check(Object.hasOwn(schema, key), 'Unknown Play option ' + key)
    const s = schema[key]
    check(
      s.type === 'integer'
        ? Number.isSafeInteger(v)
        : s.type === 'array'
          ? Array.isArray(v)
          : typeof v === s.type && v !== null && !Array.isArray(v),
      'Invalid Play ' + key,
    )
    if (s.enum) check(s.enum.includes(v), 'Unknown Play ' + key)
    if (s.minimum != null)
      check(v >= s.minimum && v <= s.maximum, 'Play ' + key + ' out of range.')
    if (typeof v === 'string') check(v.length <= 4096, 'Play input too long.')
    if (['target', 'instance', 'frame'].includes(key))
      check(idPattern.test(v), 'Use a layer ID for ' + key)
  }
}
function validateStep(s) {
  validate(s, stepProps)
  check(s.action, 'Each Play step needs an action.')
  if (s.action === 'resize')
    check(s.width || s.height, 'Supply width or height for resize.')
  else
    check(
      s.width == null && s.height == null,
      'Use dimensions on resize or start.',
    )
  if (s.action === 'drag')
    check(
      (s.x || s.y) && Math.max(Math.abs(s.x || 0), Math.abs(s.y || 0)) <= 4096,
      'Supply a drag delta x or y up to 4096.',
    )
  if (
    [
      'click',
      'hover',
      'doubleClick',
      'drag',
      'fill',
      'type',
      'select',
      'check',
    ].includes(s.action)
  )
    check(s.target, 'Supply target layer ID.')
  if (['fill', 'type', 'select'].includes(s.action))
    check(typeof s.value === 'string', 'Supply value.')
  if (s.action === 'type')
    check(s.value.length <= 256, 'Use fill for text over 256 characters.')
  if (s.instance) check(s.target, 'An instance requires a target layer.')
  if (s.action === 'check')
    check(typeof s.checked === 'boolean', 'Supply checked.')
  if (s.action === 'press')
    check(
      [
        'Tab',
        'Shift+Tab',
        'Enter',
        'Space',
        'Escape',
        'Backspace',
        'Delete',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Home',
        'End',
        'PageUp',
        'PageDown',
      ].includes(s.key),
      'Use a navigation or editing key.',
    )
  if (s.action === 'scroll')
    check(
      (s.x || s.y) && Math.max(Math.abs(s.x || 0), Math.abs(s.y || 0)) <= 1e6,
      'Use x or y scroll deltas.',
    )
  if (s.action === 'advance') check(s.ms != null, 'Supply ms to advance.')
  if (s.action === 'assert' || (s.action === 'wait' && s.ms == null))
    check(s.expect, 'Supply expect.')
  if (s.expect) {
    validate(s.expect, conditions)
    const keys = Object.keys(s.expect)
    check(keys.length, 'Supply a condition.')
    if (
      keys.some((k) =>
        [
          'x',
          'y',
          'w',
          'h',
          'inView',
          'visible',
          'text',
          'value',
          'checked',
          'invalid',
        ].includes(k),
      )
    )
      check(s.target, 'Supply target for a layer condition.')
  }
}
function outside({ width, height }) {
  return {
    width: Math.ceil((width + 26) / 0.96),
    height: Math.ceil((height + 90) / 0.94),
  }
}
let session, idle
async function close() {
  clearTimeout(idle)
  const old = session
  session = null
  if (old) await old.browser.close().catch(() => {})
}
async function start(design, a, boardId) {
  const frame = design.nodes.find((n) => n.id === a.frame)
  check(
    frame?.type === 'frame' && !frame.hidden,
    'Choose a visible starting frame ID from inspect.',
  )
  const viewport = {
    width:
      a.width ?? Math.min(1920, Math.max(480, Math.ceil(frame.w * 1.08 + 40))),
    height:
      a.height ?? Math.min(1200, Math.max(640, Math.ceil(frame.h * 1.1 + 120))),
  }
  const screen =
    a.width || a.height
      ? {
          width: a.width ?? Math.min(2560, Math.ceil(frame.w)),
          height: a.height ?? Math.min(1800, Math.ceil(frame.h)),
        }
      : undefined
  if (screen) Object.assign(viewport, screen)
  // Never run imported code, including on subsequent frames or in instances.
  const safe = E.exportDesign(design)
  safe.nodes = safe.nodes.map((n) =>
    n.type !== 'html'
      ? n
      : {
          id: n.id,
          name: n.name,
          type: 'rect',
          parent: n.parent,
          x: n.x,
          y: n.y,
          w: n.w,
          h: n.h,
          hidden: n.hidden,
          fill: '#e6e6e8',
          blockedEmbed: true,
        },
  )
  clearTimeout(idle)
  const previous = session
  session = null
  // New contexts discard all DOM, storage and input data while keeping the
  // browser process warm for repeated flows against this board.
  if (previous)
    await previous.page
      .context()
      .close()
      .catch(() => {})
  const browser = previous?.browser.isConnected()
    ? previous.browser
    : await require('playwright-core').chromium.launch({
        executablePath: require('./browser-path.cjs')(),
        chromiumSandbox: true,
        timeout: 15000,
      })
  try {
    const context = await browser.newContext({
      viewport: screen ? outside(viewport) : viewport,
      offline: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
      reducedMotion: a.reducedMotion === false ? 'no-preference' : 'reduce',
    })
    const origin = 'https://play.forma.invalid/'
    const scripts = [
      'tokens.js',
      'layout.js',
      'engine.js',
      'icons.js',
      'play.js',
      'play-probe.js',
    ]
    const styles = ['style.css', 'play.css']
    const allowed = new Set([
      ...scripts,
      ...styles,
      'inter.woff2',
      'hiker.webp',
      'peaks.webp',
      'mountains.webp',
    ])
    const shell =
      '<!doctype html><meta charset="utf-8">' +
      styles
        .map((file) => '<link rel="stylesheet" href="' + file + '">')
        .join('') +
      '<body><dialog class="player"><div class="row between"><strong></strong><button id="close" title="Close">×</button></div><div id="dialogbody"></div></dialog>' +
      scripts.map((file) => '<script src="' + file + '"></script>').join('')
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (url === origin)
        return route.fulfill({
          contentType: 'text/html',
          headers: {
            'Content-Security-Policy':
              "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
          },
          body: shell,
        })
      const file = url.slice(origin.length)
      if (!url.startsWith(origin) || !allowed.has(file)) return route.abort()
      return route.fulfill({ path: path.join(__dirname, file) })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(2500)
    await page.goto(origin, { timeout: 10000 })
    await page.evaluate((data) => launchPlay(data), {
      design: safe,
      screen,
      frame: frame.id,
      manual: !!a.manualTime,
    })
    session = {
      browser,
      page,
      boardId,
      revision: design.revision,
      viewport,
      manualTime: !!a.manualTime,
    }
  } catch (e) {
    await browser.close().catch(() => {})
    throw e
  }
}
async function observe(page, s = {}) {
  return page.evaluate(
    ({ target, instance }) => {
      const result = playState()
      if (target) {
        const layer = activeLayer(target, instance)
        result.target = layer ? describeLayer(layer) : null
      }
      return result
    },
    { target: s.target, instance: s.instance },
  )
}
function mismatch(state, expect) {
  for (const [key, wanted] of Object.entries(expect)) {
    const actual =
      key === 'scrollY' || key === 'scrollX'
        ? (state.target ? state.target.scroll : state.scroll)?.[
            key === 'scrollY' ? 'y' : 'x'
          ]
        : ['x', 'y', 'w', 'h'].includes(key)
          ? (state.target?.layout || state.target?.bounds)?.[key]
          : key === 'visible'
            ? !!state.target
            : ['text', 'value', 'checked', 'inView', 'invalid'].includes(key)
              ? state.target?.[key]
              : state[key]
    if (
      key === 'text'
        ? typeof actual !== 'string' || !actual.includes(wanted)
        : actual !== wanted
    )
      return key === 'text' &&
        typeof actual === 'string' &&
        actual.replace(/\s+/g, ' ').includes(wanted.replace(/\s+/g, ' '))
        ? 'Text differs in whitespace. Check the rendered spacing or match a shorter substring.'
        : 'Expected ' + key + ' did not match. Inspect the observed state.'
  }
}
async function perform(page, s) {
  const { action, target, instance } = s
  if (action === 'audit') return
  if (action === 'resize') {
    const next = {
      width: s.width ?? session.viewport.width,
      height: s.height ?? session.viewport.height,
    }
    await page.setViewportSize(outside(next))
    await page.evaluate((size) => readPlay.resize(size), next)
    Object.assign(session.viewport, next)
  } else if (action === 'back' || action === 'restart') {
    const button = page.locator(
      action === 'back' ? '#playBack' : '#playRestart',
    )
    check(await button.isEnabled(), 'No previous frame.')
    await button.click()
  } else if (action === 'scroll') {
    await page.evaluate(({ target, instance, x = 0, y = 0 }) => {
      const g = target && activeLayer(target, instance)
      if (target && !g) throw Error('Scroll target is not visible.')
      const el = scrollContainer(g)
      if (!el) throw Error('Choose a scrollable frame or group.')
      el.scrollBy(x, y)
    }, s)
  } else if (action === 'advance') {
    check(
      session.manualTime,
      'Start with manualTime true before using advance.',
    )
    await page.evaluate((ms) => clock.advance(ms), s.ms)
  } else if (action === 'wait') {
    if (!s.expect) await page.waitForTimeout(s.ms)
  } else if (action === 'press' && !target) {
    if (s.key === 'Escape')
      check(
        (await observe(page)).overlay,
        'Escape requires an open overlay. Use stop to end Play.',
      )
    await page.keyboard.press(s.key)
  } else if (!['assert', 'state', 'screenshot'].includes(action)) {
    const handle = await page.evaluateHandle(
      ({ target, instance }) => controlFor(activeLayer(target, instance)),
      { target, instance },
    )
    try {
      const el = handle.asElement()
      check(
        el,
        'Target ' + target + ' is missing or hidden on the active screen.',
      )
      const kind = await el.evaluate((e) =>
        e.dataset.field ? e.type : e.getAttribute('role'),
      )
      if (['fill', 'type', 'select'].includes(action))
        await el.click({ trial: true })
      if (action === 'hover') await el.hover()
      else if (action === 'doubleClick') await el.dblclick()
      else if (action === 'drag') {
        await el.hover()
        const b = await el.boundingBox()
        check(b, 'Missing drag target.')
        await page.mouse.down()
        try {
          await page.mouse.move(
            b.x + b.width / 2 + (s.x || 0),
            b.y + b.height / 2 + (s.y || 0),
            { steps: 8 },
          )
        } finally {
          await page.mouse.up()
        }
      } else if (action === 'click') await el.click()
      else if (action === 'press') {
        if (s.key === 'Escape')
          check(
            (await observe(page)).overlay,
            'Escape requires an open overlay.',
          )
        await el.focus()
        await page.keyboard.press(s.key)
      } else if (action === 'check') {
        check(kind === 'checkbox', 'Choose a checkbox.')
        await el.setChecked(s.checked)
      } else if (action === 'select') {
        check(kind === 'select-one', 'Choose a dropdown.')
        check(
          await el.evaluate(
            (e, v) => [...e.options].some((o) => o.value === v),
            s.value,
          ),
          'Unknown option. Read choices in state.',
        )
        await el.selectOption({ value: s.value })
      } else {
        check(
          E.fieldTypes.includes(kind) && !['select', 'checkbox'].includes(kind),
          'Choose an editable text field.',
        )
        if (action === 'fill') await el.fill(s.value)
        else {
          await el.focus()
          await page.keyboard.type(s.value)
        }
      }
    } finally {
      await handle.dispose()
    }
  }
  if (s.expect) {
    if (s.target)
      check(
        await page.evaluate((id) => layout.map.has(id), s.target),
        'Unknown layer ID.',
      )
    const until = Date.now() + (action === 'wait' ? (s.ms ?? 2500) : 0)
    for (;;) {
      const issue = mismatch(await observe(page, s), s.expect)
      if (!issue) break
      if (Date.now() >= until) throw Error(issue)
      await page.waitForTimeout(40)
    }
  }
}
async function playback(a, { read, boardId, onStep }) {
  validate(a, props)
  if (a.action === 'stop') {
    await close()
    return {
      content: [{ type: 'text', text: JSON.stringify({ stopped: true }) }],
    }
  }
  const {
    action,
    frame,
    revision,
    width,
    height,
    manualTime,
    reducedMotion,
    screenshot,
    steps,
    ...rest
  } = a
  const batch = ['start', 'run'].includes(action)
  if (action !== 'start')
    check(
      [
        ...(action === 'resize' ? [] : [width, height]),
        manualTime,
        reducedMotion,
        frame,
      ].every((x) => x == null),
      'Set frame and clock on start. Use resize to change viewport.',
    )
  if (batch)
    check(!Object.keys(rest).length, 'Put each interaction inside steps.')
  else check(!steps, 'Use start or run with steps.')
  const commands = batch
    ? steps || []
    : [
        {
          action,
          ...rest,
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      ]
  check(
    commands.length <= 60 && (action === 'start' || commands.length),
    'Supply 1 to 60 steps.',
  )
  if (!['state', 'audit', 'screenshot'].includes(action))
    commands.forEach(validateStep)
  check(
    commands.reduce(
      (sum, s) => sum + (s.action === 'wait' ? (s.ms ?? 2500) : 0),
      0,
    ) <= 15000,
    'Limit total wait time to 15000 ms per call.',
  )
  if (action === 'start') {
    const design = await read()
    check(
      revision == null || revision === design.revision,
      'Revision changed. Inspect before starting Play.',
    )
    await start(design, a, boardId())
  }
  clearTimeout(idle)
  check(
    session,
    'Start Play with a frame ID. Sessions expire after five idle minutes.',
  )
  const {
    page,
    revision: base,
    boardId: board,
    viewport,
    manualTime: manual,
  } = session
  async function verify() {
    try {
      check(
        boardId() === board && !(await read(base)),
        'Board changed during Play. Inspect and start again on the latest revision.',
      )
    } catch (e) {
      await close()
      throw e
    }
  }
  try {
    check(
      revision == null || revision === base,
      'Revision differs from this Play session. Start again.',
    )
    if (action !== 'start') await verify()
    const trace = []
    let failure
    const deadline = Date.now() + 30000
    for (const [index, s] of commands.entries()) {
      const item = { step: index + 1, action: s.action, target: s.target }
      try {
        check(Date.now() < deadline, 'Flow elapsed time exceeded 30 seconds.')
        await perform(page, s)
        Object.assign(
          item,
          await page.evaluate(() => {
            const focus = document.activeElement.closest('[data-play-id]')
            const scroll = regionInfo(scrollContainer())
            return {
              frame: readPlay().current.frame.id,
              focus: focus?.dataset.playId || null,
              focusInView: focus ? inView(controlFor(focus)) : undefined,
              scrollY: scroll.y,
            }
          }),
        )
        if (onStep) await onStep(page, index)
        trace.push(item)
      } catch (e) {
        const reason = e.message.split('\n')[0].replace(/^.*?Error: /, '')
        // Never echo browser call logs, selectors, or typed test values.
        failure = {
          ...item,
          message: /^[\w .'-]{1,200}$/.test(reason)
            ? reason
            : 'Could not interact with this layer. Check its type, visibility and hit area.',
        }
        break
      }
    }
    const state = await observe(page, batch || failure ? {} : a)
    if (failure?.target) {
      const failed = commands[failure.step - 1]
      state.target = await page.evaluate(
        ({ target, instance }) => {
          try {
            const g = activeLayer(target, instance)
            return g ? describeLayer(g) : null
          } catch {
            return null
          }
        },
        { target: failed.target, instance: failed.instance },
      )
    }
    if (
      failure &&
      state.target?.centerCoveredBy &&
      ['click', 'select', 'fill', 'type', 'check'].includes(failure.action)
    ) {
      failure.message =
        'The center of this target is covered by ' +
        state.target.centerCoveredBy +
        '. Check layer order and hit areas.'
    }
    if (action === 'audit') {
      if (!(await page.evaluate(() => !!window.axe)))
        await page.evaluate(
          require('node:fs').readFileSync(
            require.resolve('axe-core/axe.min.js'),
            'utf8',
          ),
        )
      state.accessibility = await page.evaluate(async () => {
        const svg = readPlay().current.svg
        const result = await axe.run(svg, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          },
        })
        const summarize = (items) =>
          items.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            targets: v.nodes.slice(0, 24).map((n) => n.target),
          }))
        return {
          violations: summarize(result.violations),
          manual: summarize(result.incomplete),
          passed: result.passes.map((p) => p.id),
        }
      })
    }
    // These are observations, not failed assertions. A dynamic overlay
    // may intentionally intercept a control. Surface them before large states.
    const covered = state.layers
      .filter((layer) => layer.centerCoveredBy)
      .map(({ id, instance, centerCoveredBy }) => ({
        id,
        instance,
        centerCoveredBy,
      }))
    const result = {
      ok: !failure,
      ...(covered.length
        ? {
            hitTest: {
              covered,
              tip: 'Check layer order before continuing. Test the intended target by click and keyboard. Put labels inside an interactive group or the hit area above the artwork.',
            },
          }
        : {}),
      ...(failure
        ? {
            troubleshooting:
              'Inspect failure.step, state.error, focus and target bounds. Use play screenshot or state with the target ID. Compare against the intended outcome, check guide topic play, then inspect before any authorized edit. Start a fresh session on the new revision and repeat the failed steps.',
          }
        : {}),
      boardId: board,
      revision: base,
      viewport,
      manualTime: manual,
      trace,
      failure,
      state,
    }
    const content = [{ type: 'text', text: JSON.stringify(result) }]
    if (screenshot || action === 'screenshot' || (failure && onStep)) {
      const png = await page
        .locator('dialog')
        .screenshot({ animations: 'disabled', timeout: 5000 })
      check(
        (await page.evaluate(() => readPlay().current.frame.id)) ===
          state.frame,
        'Screen changed during the screenshot. Use manualTime to freeze timers.',
      )
      content.push({
        type: 'image',
        mimeType: 'image/png',
        data: png.toString('base64'),
      })
    }
    await verify()
    return { content, ...(failure ? { isError: true } : {}) }
  } finally {
    if (session) idle = setTimeout(close, 300000).unref()
  }
}
// Requests on one stdio connection are serialized. Preserve the agent's
// interactive browser while tests run in fresh contexts.
async function isolated(fn) {
  clearTimeout(idle)
  const previous = session
  session = null
  try {
    return await fn()
  } finally {
    await close()
    session = previous
    if (session) idle = setTimeout(close, 300000).unref()
  }
}
module.exports = { tool, playback, close, isolated }

// Capture only the running prototype viewport at 1 CSS px per pixel, without
// the transport toolbar. Preserve native validation feedback under the artwork.
async function captureState({
  revision,
  boardId,
  frame,
  width,
  height,
  anchor,
}) {
  check(
    session && session.revision === revision && session.boardId === boardId,
    'Start Play on this board revision before comparing.',
  )
  const { page } = session
  const info = await page.evaluate((anchor) => {
    const state = playState()
    const rect = $('#dialogbody').getBoundingClientRect()
    const target = anchor ? activeLayer(anchor) : null
    const y = target
      ? Math.round(target.getBoundingClientRect().top - rect.top)
      : null
    const feedback = $('#playFeedback')
    return {
      frame: state.frame,
      underlay: state.underlay,
      overlay: state.overlay,
      width: state.width,
      height: state.height,
      renderedWidth: Math.round(rect.width),
      focus: state.focus,
      scroll: state.scroll,
      hasError: !!state.error,
      anchorY: y,
      anchorInView: target && inView(target),
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      fonts: document.fonts.status,
      feedback: !feedback.hidden,
      zoom: devicePixelRatio,
      // Use viewport geometry after scrolling, variant changes and reflow.
      // Never use field values for attribution.
      visible: Array.from(
        readPlay().current.svg.querySelectorAll('g[data-play-id]'),
      )
        .flatMap((g) => {
          const id = g.dataset.playId
          const layer = readPlay().current.prepared.map.get(id)
          if (!layer || id === state.frame || !g.getClientRects().length)
            return []
          const r = controlFor(g).getBoundingClientRect()
          if (
            r.width < 1 ||
            r.height < 1 ||
            r.right <= rect.left ||
            r.bottom <= rect.top ||
            r.top >= rect.bottom ||
            r.left >= rect.right
          )
            return []
          const instance = g.closest('[data-id]')?.dataset.id
          return [
            {
              id,
              instance: instance === id ? undefined : instance,
              type: layer.type,
              x: r.left - rect.left,
              y: r.top - rect.top,
              w: r.width,
              h: r.height,
            },
          ]
        })
        .slice(0, 480),
    }
  }, anchor)
  check(info.frame === frame, 'Use the active Play frame ID as compareTo.')
  check(
    info.width === width &&
      info.height === height &&
      info.renderedWidth === width,
    'Resize Play to the same width and height first. Check frame min/max width.',
  )
  check(
    !anchor || info.anchorInView,
    'Scroll the anchor into view before comparing.',
  )
  const png = await page
    .locator('#dialogbody')
    .screenshot({ animations: 'disabled', timeout: 5000 })
  const feedback = info.feedback
    ? await page
        .locator('#playFeedback')
        .screenshot({ animations: 'disabled', timeout: 5000 })
    : null
  const latest = await observe(page)
  check(
    latest.frame === frame &&
      latest.focus === info.focus &&
      !!latest.error === info.hasError,
    'Play state changed during capture. Use manualTime to freeze timers.',
  )
  const layers = require('./comparison-review.js').prioritize(info.visible)
  delete info.visible
  return {
    layers,
    src: 'data:image/png;base64,' + png.toString('base64'),
    feedback: feedback
      ? 'data:image/png;base64,' + feedback.toString('base64')
      : null,
    info,
  }
}
module.exports.captureState = captureState
