// Render a named Essentials state from one token tree and one set of
// strings. The native examples reuse the invitation flow's CSS.
const E = require('./engine')
const T = require('./tokens')
function example(kit, component, state, theme, slots = {}) {
  const L = require('./libraries.cjs')
  const master = kit.nodes.find(
    (n) => n.id === component && n.type === 'component',
  )
  if (
    !master?.guide?.states.includes(state) ||
    !['button', 'field', 'select', 'dialog', 'status'].includes(component)
  )
    throw Error(
      'Choose an Essentials component and a state from library inspect.',
    )
  const d = E.apply(
    { nodes: [{ id: 'main', type: 'page' }] },
    L.install(kit, 'ui', theme),
  )
  const styles = T.compile(kit.themes[theme])
  const color = (k) => T.colour(styles.get(k).value)
  const id = 'ui_' + component
  const get = (key) => d.nodes.find((n) => n.id === 'ui_' + key)
  const control = get(component)
  const patch = (key, props) => {
    const n = get(key)
    Object.assign(n, props)
    for (const k of Object.keys(props)) if (n.bindings) delete n.bindings[k]
  }
  const copy = (key, slot, def) => {
    const v = String(slots[slot] ?? def ?? get(key).text).slice(0, 500)
    patch(key, { text: v })
    return E.escape(v)
  }
  const disabled = state === 'disabled' || state === 'busy'
  const focus = state === 'focus'
  const invalid = state === 'invalid'
  const attrs =
    (disabled ? ' disabled' : '') +
    (invalid ? ' aria-invalid="true"' : '') +
    (focus ? ' class="ring"' : '')
  let html = ''
  if (component === 'button') {
    const label = copy(
      'button_label',
      'label',
      state === 'busy' ? 'Sending…' : 'Send invitations',
    )
    if (disabled) control.opacity = 0.55
    if (state === 'hover') {
      const c = styles.get('button.background').value
      patch('button', {
        fill: T.colour({ ...c, components: c.components.map((v) => v * 0.9) }),
      })
    }
    html =
      '<button class="primary ' +
      (state === 'hover' ? 'hover' : focus ? 'ring' : '') +
      '" ' +
      (disabled ? 'disabled' : '') +
      '>' +
      label +
      '</button>'
  } else if (component === 'select' || component === 'field') {
    const select = component === 'select'
    const label = copy(component + '_label', 'label')
    const value = copy(
      component + '_value',
      'value',
      select ? 'Viewer' : invalid ? 'example' : 'alex@example.org',
    )
    if (disabled)
      get(component + '_box').opacity = get(component + '_value').opacity = 0.55
    if (invalid)
      patch(component + '_box', {
        stroke: color('color.danger'),
        strokeWidth: 2,
      })
    html =
      '<label>' +
      label +
      (select
        ? '<select' + attrs + '><option>' + value + '</option></select>'
        : '<input' + attrs + ' value="' + value + '">') +
      '</label>'
  } else if (component === 'dialog') {
    const title = copy('dialog_title', 'title')
    const body = copy('dialog_body', 'body')
    const cancel = copy('dialog_cancel', 'cancel')
    html =
      '<dialog open><h2>' +
      title +
      '</h2><p>' +
      body +
      '</p><div class="actions"><button>' +
      cancel +
      '</button><button class="primary">Send invitations</button></div></dialog>'
    if (state !== 'open') {
      control.hidden = true
      html = ''
    }
  } else {
    const message = copy(
      'status_message',
      'message',
      {
        idle: '',
        sending: 'Sending invitations…',
        success: 'Invitations sent',
        'partial failure': 'One invitation failed. Retry.',
      }[state],
    )
    const ink =
      state === 'success'
        ? 'color.success'
        : state === 'partial failure'
          ? 'color.danger'
          : 'color.text'
    patch('status_message', { fill: color(ink) })
    if (!message) control.hidden = true
    html =
      '<div role="status" style="color:var(--ui-' +
      ink.replace('.', '-') +
      ')">' +
      message +
      '</div>'
  }
  const original = get(component)
  if (focus) {
    const n = component === 'button' ? original : get(component + '_box')
    patch(n.id.slice(3), { stroke: color('focus.color'), strokeWidth: 4 })
  }
  const markup = E.svg(d, id)
  return {
    component,
    state,
    theme,
    svg: markup,
    html,
    width: control.w,
    height: control.h,
    design: d,
  }
}
const css = `
  .sample svg{display:block}
  .sample{width:var(--w);height:var(--h);overflow:hidden;background:var(--ui-color-surface)}
  .sample button.primary{width:100%;min-height:46px;padding-inline:5px}
  .sample button.hover{filter:brightness(.9)}
  .sample .ring{outline:var(--ui-focus-width) solid var(--ui-focus-color);outline-offset:-2px}
  .sample [aria-invalid]{border:2px solid var(--ui-color-danger)}
  .sample :is(select,input):disabled{opacity:.55}
  .sample dialog{position:relative;inset:auto;margin:0;width:100%;height:100%;padding:20px 22px;display:grid;align-content:space-between}
  .sample dialog p{margin:0}
  .sample dialog button.primary{width:184px}
  .sample [role=status]:not(:empty){display:flex;align-items:center;height:100%;font:var(--ui-type-label-font-weight) var(--ui-type-label-font-size)/var(--ui-type-label-line-height) var(--ui-type-label-font-family);padding-inline:16px;background:var(--ui-color-subtle);border-radius:var(--ui-radius-control)}
`
module.exports = { example, css }
