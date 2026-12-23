// Play sessions only hold values in memory. A frame change reuses the resolved
// layout, without writing a revision or applying an edit to the design.
function play(start = target(), clock = window, screen) {
  if (!start) return notify('Add a frame to play.')
  const snapshot = doc,
    initial = layout,
    { d } = layout
  const resolve = (id, overlay) => ({
    ...(!screen || overlay
      ? initial
      : E.layout(snapshot, { frame: id, ...screen })),
    state: { get: (key) => (secrets.has(key) ? undefined : values.get(key)) },
  })
  const values = new Map(),
    history = []
  const secrets = new Set(
    d.nodes
      .filter((n) => n.inputType === 'password')
      .map((n) => n.stateKey || n.id),
  )
  const value = (key) => values.get(key) ?? ''
  // Expressions are validated by the engine. The player evaluates only
  // scalar operators and never reads a password into a computed result.
  const truth = (v) => !!v && v !== 'false'
  function compute(expr) {
    if (typeof expr !== 'object') return expr
    if (typeof expr.var === 'string')
      return secrets.has(expr.var) ? '' : value(expr.var)
    const [a, b] = expr.args.map(compute)
    const x = Number(a),
      y = Number(b)
    switch (expr.op) {
      case 'not':
        return !truth(a)
      case 'and':
        return truth(a) && truth(b)
      case 'or':
        return truth(a) || truth(b)
      case 'number':
        return x
      case 'length':
        return String(a).length
      case 'concat':
        return (String(a) + String(b)).slice(0, 4096)
      case 'eq':
        return String(a) === String(b)
      case 'ne':
        return String(a) !== String(b)
      case 'lt':
        return x < y
      case 'lte':
        return x <= y
      case 'gt':
        return x > y
      case 'gte':
        return x >= y
      case 'min':
        return Math.min(x, y)
      case 'max':
        return Math.max(x, y)
      case 'add':
        return x + y
      case 'subtract':
        return x - y
      case 'multiply':
        return x * y
      case 'divide':
        return y ? x / y : NaN
    }
  }
  function trigger(view, layer, on, detail) {
    if (view !== current) return false
    let handled = false,
      dirty = false
    function flush() {
      if (dirty) {
        redraw(view)
        if (background) redraw(background)
        dirty = false
      } else refreshValues(view)
    }
    for (const rule of layer.interactions || []) {
      if (
        rule.on !== on ||
        (on === 'key' && rule.key !== detail) ||
        (rule.direction && rule.direction !== detail)
      )
        continue
      handled = true
      const tasks =
        rule.when == null || truth(compute(rule.when))
          ? rule.actions
          : rule.else || []
      for (const action of tasks) {
        const { type, key, target } = action
        if (type === 'set') {
          if (secrets.has(key)) continue
          const v = compute(action.value)
          const next =
            typeof v === 'number' && !Number.isFinite(v) ? '' : String(v)
          if (next !== value(key)) {
            values.set(key, next)
            if (d.nodes.some((n) => n.variantKey === key)) dirty = true
          }
          continue
        }
        flush()
        if (type === 'validate') {
          if (!validate(view)) return true
          continue
        }
        if (type === 'scrollTo') {
          view.svg
            .querySelector('[data-play-id="' + target + '"]')
            ?.scrollIntoView({ block: 'nearest' })
          continue
        }
        if (type === 'back' || type === 'close') {
          if (type === 'back' || background) back()
        } else show(target, { ...action, id: layer.id, playAction: type })
        return true
      }
    }
    if (handled) flush()
    return handled
  }
  function gestures(view, group, layer) {
    const has = (on) => layer.interactions.some((r) => r.on === on)
    if (has('hover')) group.onpointerenter = () => trigger(view, layer, 'hover')
    if (has('leave')) group.onpointerleave = () => trigger(view, layer, 'leave')
    if (has('doubleClick'))
      group.ondblclick = (e) => {
        e.stopPropagation()
        trigger(view, layer, 'doubleClick')
      }
    if (has('key'))
      group.onkeydown = (e) => {
        if (!e.repeat && !e.isComposing && trigger(view, layer, 'key', e.key)) {
          e.preventDefault()
          e.stopPropagation()
        }
      }
    if (!has('press') && !has('release') && !has('drag')) return
    let point
    if (has('drag')) group.style.touchAction = 'none'
    group.onpointerdown = (e) => {
      if (e.button !== 0) return
      point = [e.clientX, e.clientY]
      view.suppressClick = false
      if (has('drag') || has('release')) group.setPointerCapture(e.pointerId)
      trigger(view, layer, 'press')
    }
    group.onpointercancel = () => {
      point = null
    }
    group.onpointerup = (e) => {
      if (!point) return
      const dx = e.clientX - point[0],
        dy = e.clientY - point[1]
      point = null
      if (has('drag') && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
        view.suppressClick = true
        trigger(
          view,
          layer,
          'drag',
          Math.abs(dx) > Math.abs(dy)
            ? dx > 0
              ? 'right'
              : 'left'
            : dy > 0
              ? 'down'
              : 'up',
        )
      }
      trigger(view, layer, 'release')
    }
  }
  function motionLayers(view) {
    const entries = new Map()
    if (!view) return entries
    for (const el of view.svg.querySelectorAll('[data-play-id]')) {
      const layer = view.prepared.map.get(el.dataset.playId)
      const key = layer.motionKey || layer.name
      if (!key || layer.id === view.frame.id || !el.getClientRects().length)
        continue
      entries.set(
        key,
        entries.has(key) ? null : { el, box: el.getBoundingClientRect() },
      )
    }
    return entries
  }
  function animateMatch(view, before) {
    const moved = new Set()
    for (const [key, next] of motionLayers(view)) {
      const first = before.get(key)?.box
      if (!next || !first) continue
      const { box, el } = next
      if (!box.width || !box.height || !first.width || !first.height) continue
      let ancestor = el.parentElement
      while (ancestor && !moved.has(ancestor)) ancestor = ancestor.parentElement
      if (ancestor) continue
      const matrix = el.getScreenCTM()
      if (!matrix) continue
      const local = el.transform.baseVal.consolidate()?.matrix
      if (!local) continue
      const start = new DOMMatrix()
        .translate(first.x, first.y)
        .scale(first.width / box.width, first.height / box.height)
        .translate(-box.x, -box.y)
      if (start.isIdentity) continue
      const end = DOMMatrix.fromMatrix(local)
      const from = end
        .multiply(matrix.inverse())
        .multiply(start)
        .multiply(matrix)
      if (!Number.isFinite(from.a)) continue
      el.animate(
        [{ transform: from.toString() }, { transform: end.toString() }],
        { duration: 320, easing: 'cubic-bezier(.2,.75,.2,1)' },
      )
      moved.add(el)
    }
  }
  const matches = (rule) => {
    if (!rule) return true
    const v = value(rule.key)
    switch (rule.op) {
      case 'filled':
        return !!v.trim()
      case 'empty':
        return !v.trim()
      case 'notEquals':
        return v !== (rule.value ?? '')
      default:
        return v === (rule.value ?? '')
    }
  }
  modal(start.name, '', true)
  const viewport = $('#dialogbody'),
    title = $('dialog strong')
  const controls = document.createElement('div')
  controls.className = 'row playControls'
  controls.innerHTML =
    btn('Undo2', 'Back', 'id="playBack"') +
    btn('RotateCw', 'Restart', 'id="playRestart"')
  if ($('#workspace') || ($('[data-responsive]') && start.id === 'journal')) {
    const sizes = document.createElement('select')
    sizes.id = 'playSize'
    sizes.setAttribute('aria-label', 'Preview size')
    sizes.innerHTML =
      '<option value="">Design</option><option value="390,844">Phone</option><option value="768,1024">Tablet</option><option value="1440,900">Desktop</option><option value="custom">Custom</option>'
    if (screen)
      sizes.value =
        [...sizes.options].find(
          (o) => o.value === screen.width + ',' + screen.height,
        )?.value || 'custom'
    sizes.onchange = () => {
      if (!sizes.value) return resize()
      let pair = sizes.value
      if (pair === 'custom') {
        pair = prompt(
          'Width × height in pixels',
          (screen?.width || current.frame.w) +
            ' × ' +
            (screen?.height || current.frame.h),
        )
        if (!pair) {
          sizes.value = screen ? 'custom' : ''
          return
        }
      }
      const [w, h] = pair.split(/[,x×]/).map(Number)
      if (![w, h].every((v) => Number.isInteger(v) && v > 0 && v <= 4096)) {
        sizes.value = screen ? 'custom' : ''
        return (typeof notify === 'function' ? notify : alert)(
          'Use 1 to 4096 pixels per side.',
        )
      }
      resize({ width: w, height: h })
    }
    controls.append(sizes)
  }
  title.before(controls)
  const feedback = document.createElement('div')
  feedback.id = 'playFeedback'
  feedback.setAttribute('role', 'alert')
  feedback.hidden = true
  viewport.after(feedback)
  let current, background, timeout
  function stop() {
    clock.clearTimeout(timeout)
    window.removeEventListener('resize', size)
    dlg.removeEventListener('cancel', cancel)
    controls.remove()
    viewport.style.removeProperty('max-height')
    dlg.style.removeProperty('--playWidth')
    feedback.remove()
    values.clear()
    stopPlay = undefined
  }
  stopPlay = stop
  function cancel(e) {
    if (background) {
      e.preventDefault()
      back()
    }
  }
  dlg.addEventListener('cancel', cancel)
  const backButton = $('#playBack')
  backButton.onclick = back
  $('#playRestart').onclick = () => {
    history.length = 0
    values.clear()
    show(start.id)
  }
  function size() {
    for (const view of [background, current]) {
      if (!view) continue
      const { frame, svg } = view
      const z = Math.min(
        1,
        Math.max(1, Math.floor(innerWidth * 0.96) - (view.overlay ? 65 : 25)) /
          frame.w,
        view.overlay ? Math.max(1, viewport.clientWidth - 24) / frame.w : 1,
      )
      if (!view.overlay)
        dlg.style.setProperty('--playWidth', Math.ceil(frame.w * z) + 24 + 'px')
      if (!view.overlay)
        viewport.style.maxHeight = screen?.height
          ? 'min(calc(94dvh - 84px), ' + screen.height * z + 'px)'
          : ''
      svg.style.width = frame.w * z + 'px'
      svg.style.height = frame.h * z + 'px'
    }
  }
  window.addEventListener('resize', size)
  function remember(view) {
    return {
      id: view.frame.id,
      top: viewport.scrollTop,
      left: viewport.scrollLeft,
      regions: [...view.svg.querySelectorAll('[data-scroll]')].map((el) => [
        el.scrollLeft,
        el.scrollTop,
      ]),
    }
  }
  function back() {
    if (background) {
      current.svg.parentElement.remove()
      current = background
      background = null
      current.svg.removeAttribute('inert')
      viewport.classList.remove('hasOverlay')
      refreshValues(current)
      activate()
      current.restoreFocus?.focus({ preventScroll: true })
    } else if (history.length) {
      const previous = history.pop()
      show(previous.id, {}, previous)
    }
  }
  function activate() {
    clock.clearTimeout(timeout)
    const view = current
    title.textContent = view.frame.name
    feedback.hidden = true
    feedback.textContent = ''
    backButton.disabled = !background && !history.length
    backButton.title = background ? 'Close overlay' : 'Back'
    backButton.setAttribute('aria-label', backButton.title)
    if (view.frame.afterLink) {
      view.started = clock.performance.now()
      timeout = clock.setTimeout(() => {
        if (dlg.open && current === view && view.svg.isConnected)
          show(view.frame.afterLink, view.frame)
      }, view.delay)
    }
  }
  function show(id, action = {}, restore) {
    const motion =
      action.transition === 'smart' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
        ? motionLayers(current)
        : null
    const overlay = action.playAction === 'overlay' && !!current
    const prepared = resolve(id, overlay)
    const frame = prepared.map.get(id)
    if (!frame) return
    for (const [key, v] of Object.entries(frame.initialValues || {}))
      if (!secrets.has(key) && !values.has(key)) values.set(key, String(v))
    const holder = document.createElement('div')
    holder.innerHTML = E.svg(snapshot, id, canvasAssets, true, prepared)
    const svg = holder.firstElementChild
    const view = {
      prepared,
      frame,
      svg,
      overlay: !!overlay,
      delay: frame.afterMs ?? 1000,
      fields: [],
      conditions: [],
      outputs: [],
      actions: new Map(),
    }
    if (overlay) {
      if (background) current.svg.parentElement.remove()
      else {
        background = current
        background.restoreFocus = document.activeElement
        if (background.started != null)
          background.delay = Math.max(
            1,
            background.delay - (clock.performance.now() - background.started),
          )
        background.svg.setAttribute('inert', '')
      }
      viewport.classList.add('hasOverlay')
      holder.className = 'playOverlay'
      holder.style.transform =
        'translate(' + viewport.scrollLeft + 'px,' + viewport.scrollTop + 'px)'
      holder.setAttribute('role', 'dialog')
      holder.setAttribute('aria-label', frame.name)
      holder.onclick = (e) => {
        if (e.target === holder) back()
      }
      viewport.append(holder)
    } else {
      if (current && !restore && action.id) {
        history.push(remember(background || current))
        if (history.length > 200) history.shift()
      }
      background = null
      viewport.classList.remove('hasOverlay')
      viewport.replaceChildren(svg)
      viewport.scrollTo(0, 0)
    }
    current = view
    size()
    wire(view)
    refreshValues(view)
    activate()
    if (restore) {
      viewport.scrollTo(restore.left, restore.top)
      svg.querySelectorAll('[data-scroll]').forEach((el, i) => {
        if (restore.regions[i]) el.scrollTo(...restore.regions[i])
      })
    }
    if (
      action.transition &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      if (motion) animateMatch(view, motion)
      svg.animate(
        [
          {
            opacity: 0,
            transform:
              action.transition === 'slide' ? 'translateX(6%)' : 'none',
          },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 190, easing: 'ease-out' },
      )
    }
    if (overlay)
      svg
        .querySelector('[data-field],[role=button]')
        ?.focus({ preventScroll: true })
  }
  function updateText({ layer, text, template }) {
    const content = layer.stateKey
      ? secrets.has(layer.stateKey)
        ? ''
        : value(layer.stateKey) || template
      : template.replace(/\{\{([a-zA-Z][\w-]*)\}\}/g, (_, key) =>
          secrets.has(key) ? '' : value(key),
        )
    const size = layer.size || 16,
      step = layer.lineHeight || size * 1.25
    const x =
      layer.align === 'center'
        ? layer.w / 2
        : layer.align === 'right'
          ? layer.w
          : 0
    const lines = E.lines({ ...layer, text: content })
    text.replaceChildren(
      ...lines.map((line, i) => {
        const span = document.createElementNS(
          'http://www.w3.org/2000/svg',
          'tspan',
        )
        span.setAttribute('x', x)
        span.setAttribute('y', size * 0.88 + i * step)
        span.textContent = line
        return span
      }),
    )
  }
  function refreshValues(view, source) {
    for (const { group, rule } of view.conditions)
      group.style.display = matches(rule) ? '' : 'none'
    for (const { field, key } of view.fields) {
      if (field === source) continue
      const v = value(key)
      if (field.type === 'checkbox') field.checked = v === 'true'
      else field.value = secrets.has(key) && field.type !== 'password' ? '' : v
    }
    for (const output of view.outputs) updateText(output)
  }
  function input(view, layer, slot) {
    const kind = layer.inputType
    const key =
      layer.stateKey ||
      (slot.closest('[data-id]')?.dataset.id === layer.id
        ? layer.id
        : slot.closest('[data-id]')?.dataset.id + '/' + layer.id)
    if (kind === 'password') secrets.add(key)
    const field = document.createElement(
      ['textarea', 'select'].includes(kind) ? kind : 'input',
    )
    field.dataset.field = layer.id
    const hint = slot.dataset.hint
    field.setAttribute('aria-label', layer.name || hint || 'Input')
    field.autocomplete = kind === 'password' ? 'new-password' : 'off'
    field.required = !!layer.required
    field.setAttribute('aria-describedby', 'playFeedback')
    if (kind === 'select') {
      field.add(new Option(hint, ''))
      for (const label of layer.choices || [])
        field.add(new Option(label, label))
    } else {
      if (kind !== 'textarea') field.type = kind
      field.placeholder = hint
    }
    const ink = E.color(d, layer.fill)
    const style = {
      color: ink === 'none' ? '#191a1f' : ink,
      fontSize: (layer.size || 16) + 'px',
      lineHeight: layer.lineHeight ? layer.lineHeight + 'px' : '1.25',
      fontWeight: layer.weight || 400,
      fontFamily:
        layer.fontFamily ||
        (layer.font === 'serif' ? 'Georgia,serif' : 'Inter,Arial,sans-serif'),
      letterSpacing: (layer.letterSpacing || 0) + 'px',
      textAlign: layer.align || 'left',
    }
    if (kind === 'checkbox') {
      const label = document.createElement('label')
      label.className = 'playCheck'
      label.append(field, document.createTextNode(hint))
      Object.assign(label.style, style)
      slot.append(label)
    } else {
      Object.assign(field.style, style)
      slot.append(field)
    }
    view.fields.push({ field, key, layer })
    field.oninput = () => {
      values.set(
        key,
        kind === 'checkbox' ? (field.checked ? 'true' : '') : field.value,
      )
      feedback.hidden = true
      feedback.textContent = ''
      field.removeAttribute('aria-invalid')
      refreshValues(view, field)
      trigger(view, layer, 'change')
      if (view !== current) return
      if (!secrets.has(key) && d.nodes.some((n) => n.variantKey === key))
        redraw(view)
    }
  }
  function validate(view) {
    for (const { field, layer } of view.fields) {
      if (!field.getClientRects().length) continue
      const v = field.value
      let error = field.validationMessage
      if (!error && field.required && !v.trim()) error = 'Enter a value.'
      if (!error && v && layer.minLength && v.length < layer.minLength)
        error = 'Use at least ' + layer.minLength + ' characters.'
      if (!error && layer.matchKey && v !== value(layer.matchKey))
        error = 'The values must match.'
      if (!error) continue
      field.setAttribute('aria-invalid', 'true')
      feedback.textContent =
        (layer.name || 'Field') + ' · ' + (layer.errorText || error)
      feedback.hidden = false
      field.focus()
      field.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return false
    }
    return true
  }
  function act(view, layer) {
    if (current !== view) return
    if (layer.playAction === 'submit' && !validate(view)) return
    feedback.hidden = true
    if (trigger(view, layer, 'click')) return
    if (layer.setKey) {
      values.set(
        layer.setKey,
        layer.playAction === 'toggle'
          ? value(layer.setKey)
            ? ''
            : 'true'
          : (layer.setValue ?? ''),
      )
      refreshValues(view)
    }
    if (layer.setKey && d.nodes.some((n) => n.variantKey === layer.setKey)) {
      redraw(view)
      if (background) redraw(background)
    }
    if (layer.playAction === 'back') return back()
    if (layer.playAction === 'close') return background && back()
    const dest = matches(layer.branch) ? layer.link : layer.elseLink
    if (dest) show(dest, layer)
  }
  function wire(view) {
    const { svg, actions } = view
    for (const group of svg.querySelectorAll('[data-play-id]')) {
      const layer = view.prepared.map.get(group.dataset.playId)
      if (layer.interactions?.length) gestures(view, group, layer)
      if (layer.visibleWhen)
        view.conditions.push({ group, rule: layer.visibleWhen })
      if (layer.inputType) {
        const slot = group.querySelector('[data-play-key]')
        if (slot) input(view, layer, slot)
      } else if (layer.type === 'text') {
        const text = group.querySelector('text')
        const template = group.dataset.template
        if (text && template != null)
          view.outputs.push({ text, template, layer })
      }
      if (
        !layer.inputType &&
        (layer.link ||
          layer.elseLink ||
          layer.setKey ||
          layer.playAction ||
          layer.interactions?.length)
      ) {
        group.setAttribute('tabindex', '0')
        group.setAttribute('role', 'button')
        group.setAttribute('aria-label', layer.name || layer.id)
        actions.set(group, layer)
      }
    }
    svg.onclick = (e) => {
      if (view.suppressClick) {
        view.suppressClick = false
        return
      }
      if (e.target.closest('[data-play-key]')) return
      const layer = actions.get(e.target.closest('[role=button]'))
      if (layer) act(view, layer)
    }
    svg.onkeydown = (e) => {
      if (e.isComposing || e.repeat || !['Enter', ' '].includes(e.key)) return
      if (e.target.matches('input')) {
        if (e.key !== 'Enter') return
        for (const [group, layer] of actions) {
          if (layer.playAction === 'submit' && group.getClientRects().length) {
            e.preventDefault()
            return act(view, layer)
          }
        }
      } else if (actions.has(e.target)) {
        e.preventDefault()
        act(view, actions.get(e.target))
      }
    }
  }
  // Keep the view object, history and clock alive through a reflow.
  function redraw(view) {
    const id = view.frame.id
    const previous = remember(view)
    const marker = (element) =>
      element?.closest('[data-play-id]')?.dataset.playId +
      '@' +
      element?.closest('[data-id]')?.dataset.id
    const focused = document.activeElement,
      focusId = marker(focused),
      restoreId = marker(view.restoreFocus)
    const range =
      focused.selectionStart != null
        ? [focused.selectionStart, focused.selectionEnd]
        : null
    const errors = new Set(
      view.fields
        .filter(({ field }) => field.hasAttribute('aria-invalid'))
        .map((f) => f.key),
    )
    const prepared = resolve(id, view.overlay)
    const holder = document.createElement('div')
    holder.innerHTML = E.svg(snapshot, id, canvasAssets, true, prepared)
    const svg = holder.firstElementChild
    view.svg.replaceWith(svg)
    if (view === background) svg.setAttribute('inert', '')
    Object.assign(view, {
      svg,
      prepared,
      frame: prepared.map.get(id),
      fields: [],
      conditions: [],
      outputs: [],
      actions: new Map(),
    })
    wire(view)
    refreshValues(view)
    size()
    viewport.scrollTo(previous.left, previous.top)
    svg.querySelectorAll('[data-scroll]').forEach((el, i) => {
      if (previous.regions[i]) el.scrollTo(...previous.regions[i])
    })
    for (const { field, key } of view.fields)
      if (errors.has(key)) field.setAttribute('aria-invalid', 'true')
    for (const el of [
      ...view.fields.map((v) => v.field),
      ...view.actions.keys(),
    ]) {
      if (marker(el) === restoreId) view.restoreFocus = el
      if (marker(el) === focusId && view === current) {
        el.focus({ preventScroll: true })
        if (range && el.setSelectionRange && el.selectionStart != null)
          el.setSelectionRange(...range)
      }
    }
  }
  function resize(next) {
    screen = next
    redraw(background || current)
    if (background) size()
  }
  show(start.id)
  const read = () => ({
    current,
    background,
    screen,
    canGoBack: !backButton.disabled,
  })
  read.resize = resize
  return read
}

function prototypePanel(n) {
  const screens = Object.fromEntries([
    ['', 'None'],
    ...doc.nodes
      .filter((f) => f.type === 'frame')
      .map((f) => [f.id, f.name || f.id]),
  ])
  const selected = (id) => {
    const [key, sub] = id.split('.')
    return sub ? n?.[key]?.[sub] : n?.[key]
  }
  const select = (id, label, choices) =>
    '<label class="playOption">' +
    label +
    '<select id="' +
    id +
    '">' +
    Object.entries(choices)
      .map(
        ([value, name]) =>
          '<option value="' +
          esc(value) +
          '" ' +
          (selected(id) === value ? 'selected' : '') +
          '>' +
          esc(name) +
          '</option>',
      )
      .join('') +
    '</select></label>'
  const text = (id, label, placeholder = '', v = selected(id)) =>
    '<label class="playOption">' +
    label +
    '<input id="' +
    id +
    '" value="' +
    esc(v ?? '') +
    '" placeholder="' +
    esc(placeholder) +
    '"></label>'
  const number = (id, label, min, max, val) =>
    '<label class="field"><span>' +
    label +
    '</span><input id="' +
    id +
    '" type="number" required min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    val +
    '"></label>'
  const rule = (id, label) => {
    const condition = selected(id)
    return (
      '<details ' +
      (condition ? 'open' : '') +
      '><summary>' +
      label +
      '</summary>' +
      text(id + '.key', 'Variable', 'e.g. plan') +
      (condition
        ? select(id + '.op', 'Condition', {
            equals: 'Equals',
            notEquals: 'Does not equal',
            filled: 'Has a value',
            empty: 'Is empty',
          }) +
          (['equals', 'notEquals'].includes(condition.op)
            ? text(id + '.value', 'Value', 'e.g. Team')
            : '') +
          (id === 'branch'
            ? select('elseLink', 'Otherwise go to', screens)
            : '')
        : '') +
      '</details>'
    )
  }
  const kind = n?.inputType
  const action = n?.playAction
  const fields = {
    '': 'Static text',
    text: 'Text',
    textarea: 'Multiline',
    search: 'Search',
    email: 'Email',
    password: 'Password',
    number: 'Number',
    tel: 'Phone',
    url: 'URL',
    select: 'Dropdown',
    checkbox: 'Checkbox',
  }
  let html = ''
  if (!n)
    html = panel('Prototype', '<p>Select a layer to add an interaction.</p>')
  if (n?.type === 'text') {
    const validation =
      '<details ' +
      (n.required || n.minLength || n.matchKey || n.errorText ? 'open' : '') +
      '><summary>Validation</summary><label class="row"><input type="checkbox" id="required" ' +
      (n.required ? 'checked' : '') +
      '> Required</label>' +
      (!['checkbox', 'select'].includes(kind)
        ? number('minLength', 'Min. length', 0, 10000, n.minLength || 0) +
          text('matchKey', 'Must match variable', 'Optional')
        : '') +
      text('errorText', 'Error message', 'Use default message') +
      '</details>'
    html += panel(
      'Form field',
      select('inputType', 'Type', fields) +
        (kind === 'select'
          ? '<label class="playOption">Choices, one per line<textarea id="choices" rows="3">' +
            esc((n.choices || []).join('\n')) +
            '</textarea></label>'
          : '') +
        (kind
          ? text('stateKey', 'Save as', n.id) +
            validation +
            '<p>Use the text layer as the field hint. Show its value in another layer with <code>{{' +
            esc(n.stateKey || n.id) +
            '}}</code>.</p>'
          : text('stateKey', 'Display variable', 'Optional') +
            text('playTemplate', 'Play copy', 'Total {{total}}')),
    )
  }
  if (n && !kind) {
    const isBack = ['back', 'close'].includes(action)
    const click = select('playAction', 'Action', {
      '': 'Navigate',
      submit: 'Submit form',
      overlay: 'Open overlay',
      close: 'Close overlay',
      back: 'Back',
      toggle: 'Toggle variable',
    })
    const write =
      action === 'toggle'
        ? text('setKey', 'Variable', 'e.g. expanded')
        : '<details ' +
          (n.setKey ? 'open' : '') +
          '><summary>Set variable</summary>' +
          text('setKey', 'Variable', 'e.g. plan') +
          text('setValue', 'Value', 'e.g. Team') +
          '</details>'
    html += panel(
      'On click',
      click +
        write +
        (isBack
          ? ''
          : select('link', 'Navigate to', screens) +
            rule('branch', 'Branch by variable') +
            (n.link || n.elseLink
              ? select('transition', 'Transition', {
                  '': 'Instant',
                  fade: 'Fade',
                  slide: 'Slide in',
                  smart: 'Match layers',
                })
              : '')),
    )
  }
  if (['frame', 'group', 'component'].includes(n?.type))
    html += panel(
      'Scrolling',
      select('scroll', 'Overflow', {
        '': 'No scrolling',
        vertical: 'Vertical',
        horizontal: 'Horizontal',
        both: 'Both axes',
      }),
    )
  if (n?.type === 'frame')
    html += panel(
      'After delay',
      select('afterLink', 'Navigate to', screens) +
        (n.afterLink
          ? number('afterMs', 'Delay (ms)', 1, 2147483647, n.afterMs ?? 1000)
          : ''),
    )
  if (n) {
    const json = (id, title) =>
      '<label>' +
      title +
      '<textarea spellcheck="false" rows="5" id="' +
      id +
      '">' +
      esc(n[id] ? JSON.stringify(n[id], null, 2) : '') +
      '</textarea></label>'
    html += panel(
      'Interactions',
      '<details><summary>Triggers & actions · ' +
        (n.interactions?.length || 0) +
        '</summary><p>Use click, hover, leave, press, release, doubleClick, drag, key or change. Rules run in order.</p>' +
        json('interactions', 'Rules (JSON)') +
        '<button id="addTrigger">+ Add click counter</button>' +
        (n.type === 'frame'
          ? json('initialValues', 'Initial values (JSON)')
          : '') +
        text('motionKey', 'Motion key', 'Match by name') +
        '</details>',
    )
  }
  if (n) html += panel('Visibility', rule('visibleWhen', 'Show when'))
  ins.innerHTML =
    '<div class="playOptions">' +
    html +
    panel(
      'Flow',
      '<button id="start" class="primary">' +
        ic('Play') +
        ' Play prototype</button>',
    ) +
    '</div>'
  for (const field of ins.querySelectorAll('select,input,textarea')) {
    field.onchange = () => {
      if (!field.reportValidity()) return
      const [key, sub] = field.id.split('.')
      let v =
        field.type === 'number'
          ? field.valueAsNumber
          : field.type === 'checkbox'
            ? field.checked
            : field.value
      if (['interactions', 'initialValues'].includes(key)) {
        try {
          v = v.trim() ? JSON.parse(v) : null
        } catch {
          return notify('Check the JSON syntax. No changes saved.')
        }
      }
      if (key === 'choices')
        v = v
          .split('\n')
          .map((x) => x.trim())
          .filter(Boolean)
      if (sub)
        v = sub === 'key' && !v ? null : { op: 'equals', ...n[key], [sub]: v }
      const props = { [key]: v }
      if (key === 'branch' && !v) props.elseLink = ''
      if (key === 'playAction' && ['close', 'back'].includes(v))
        Object.assign(props, { link: '', elseLink: '', branch: null })
      apply([set(n.id, props)])
    }
  }
  if ($('#addTrigger'))
    $('#addTrigger').onclick = () => {
      const field = $('#interactions')
      try {
        const rules = JSON.parse(field.value || '[]')
        rules.push({
          on: 'click',
          actions: [
            {
              type: 'set',
              key: 'count',
              value: { op: 'add', args: [{ var: 'count' }, 1] },
            },
          ],
        })
        field.value = JSON.stringify(rules, null, 2)
        field.onchange()
      } catch {
        notify('Use a JSON array for rules.')
      }
    }
  $('#start').onclick = () => play()
}
