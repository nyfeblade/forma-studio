const $ = (selector) => document.querySelector(selector)
const E = Engine,
  dlg = $('dialog'),
  canvasAssets = {}
let doc, layout, stopPlay
const btn = (icon, title, attr) =>
  '<button ' +
  attr +
  ' title="' +
  title +
  '" aria-label="' +
  title +
  '">' +
  icons[icon] +
  '</button>'
for (const el of document.querySelectorAll('[data-icon]'))
  el.innerHTML = icons[el.dataset.icon]
function modal(title) {
  stopPlay?.()
  $('dialog strong').textContent = title
  dlg.showModal()
}
$('#close').onclick = () => dlg.close()
dlg.onclose = () => {
  stopPlay?.()
  $('#dialogbody').replaceChildren()
}
for (const button of document.querySelectorAll('[data-try]'))
  button.onclick = async () => {
    try {
      if (!layout?.map.has('signup')) {
        const response = await fetch('signup.json')
        doc = E.validate(await response.json())
        layout = E.layout(doc)
      }
      play(layout.map.get('signup'))
    } catch {
      $('#demoError').hidden = false
      $('#demoError').textContent =
        'Could not load the example. Refresh to try again.'
      $('#demoError').scrollIntoView({ block: 'center' })
    }
  }
$('[data-responsive]').onclick = async () => {
  try {
    const response = await fetch('responsive.json')
    doc = E.validate(await response.json())
    layout = E.layout(doc)
    play(layout.map.get('journal'), window, {
      width: innerWidth < 600 ? 390 : innerWidth < 1100 ? 768 : 1440,
      height: innerWidth < 600 ? 844 : innerWidth < 1100 ? 1024 : 900,
    })
  } catch {
    $('#demoError').hidden = false
    $('#demoError').textContent =
      'Could not load the travel guide. Refresh to try again.'
  }
}
const code = $('pre code')
const start = code.textContent
const tabs = document.querySelectorAll('[data-mode]')
for (const tab of tabs)
  tab.onclick = () => {
    const canvas = tab.dataset.mode === 'canvas'
    for (const other of tabs)
      other.setAttribute('aria-pressed', String(other === tab))
    code.textContent = canvas ? start : start.replace('serve open', 'config')
    $('#instruction').hidden = !canvas
    $('#connection').hidden = canvas
    $('#copyStatus').textContent = ''
  }
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(code.textContent)
    $('#copyStatus').textContent = 'Commands copied'
  } catch {
    window.getSelection().selectAllChildren(code)
    $('#copyStatus').textContent =
      'Press Ctrl+C or ⌘C to copy the selected commands.'
  }
}
