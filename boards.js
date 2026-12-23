const $ = (selector) => document.querySelector(selector)
const dialog = $('dialog')
const escapeText = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const btn = (text, icon, attr = '') =>
  '<button type="button" ' +
  attr +
  ' title="' +
  escapeText(text) +
  '" aria-label="' +
  escapeText(text) +
  '">' +
  (icons[icon] || '') +
  (attr.includes('compact') ? '' : escapeText(text)) +
  '</button>'
const roles = { none: 'No access', viewer: 'Can view', editor: 'Can edit' }
let state,
  timer,
  selected = new URLSearchParams(location.search).get('project')
function notice(text) {
  $('#notice').textContent = text
  $('#notice').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => ($('#notice').hidden = true), 3000)
}
async function api(body) {
  const r = await fetch(
    '/boards',
    body
      ? {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forma-Workspace': state.workspace,
          },
          body: JSON.stringify({ ...body, revision: state.revision }),
        }
      : {},
  )
  if (r.status === 401) {
    location.replace('/')
    throw Error('Sign in again.')
  }
  const result = await r.json()
  if (!r.ok) throw Error(result.error)
  if (!body) result.workspace = r.headers.get('X-Forma-Workspace')
  return result
}
function navigate(id) {
  selected = id
  history.replaceState(
    null,
    '',
    (state.local ? '/boards.html' : '/') + (id ? '?project=' + id : ''),
  )
  $('#query').value = ''
  render()
}
async function load() {
  state = await api()
  if (!state.projects.some((p) => p.id === selected)) selected = null
  render()
}
function render() {
  $('header form').hidden = state.local
  const manage = state.local || state.admin
  $('#account').innerHTML = state.local
    ? icons.Layers + ' Local workspace'
    : '<span class="avatar">' +
      escapeText(state.user[0].toUpperCase()) +
      '</span>' +
      escapeText(state.user) +
      (state.admin ? ' · Admin' : '')
  $('#navigation').innerHTML =
    btn(
      'All boards',
      'LayoutGrid',
      'data-project="" class="' + (!selected ? 'active' : '') + '"',
    ) +
    (state.admin ? btn('People & agents', 'Group', 'id="members"') : '') +
    '<section>Projects' +
    (manage
      ? btn('New project', 'Plus', 'id="newProject" class="compact"')
      : '') +
    '</section>' +
    state.projects
      .map(
        (p) =>
          '<button data-project="' +
          p.id +
          '" class="' +
          (p.id === selected ? 'active' : '') +
          '">' +
          icons.Layers +
          '<span class="ellipsis">' +
          escapeText(p.name) +
          '</span><small>' +
          p.boards.length +
          '</small></button>',
      )
      .join('')
  const p = state.projects.find((p) => p.id === selected)
  $('#heading').innerHTML =
    '<h1>' +
    escapeText(p?.name || 'All boards') +
    '</h1>' +
    (p && manage
      ? btn('Rename project', 'Pencil', 'id="renameProject" class="compact"') +
        (state.admin
          ? btn('Project access', 'Lock', 'id="projectAccess" class="outline"')
          : '')
      : '') +
    (!p && manage
      ? btn('New project', 'Plus', 'id="addProject" class="outline"')
      : '') +
    ((p ? p.role === 'editor' : state.projects.some((p) => p.role === 'editor'))
      ? btn('New board', 'Plus', 'id="newBoard" class="primary"')
      : '')
  renderCards()
}
function renderCards() {
  const q = $('#query').value.toLowerCase().trim()
  const items = state.projects
    .filter((p) => !selected || p.id === selected)
    .flatMap((p) =>
      p.boards
        .filter((b) => (p.name + ' ' + b.name).toLowerCase().includes(q))
        .map((b) => ({ p, b })),
    )
  $('#count').textContent =
    items.length + (items.length === 1 ? ' board' : ' boards')
  $('#boards').innerHTML =
    items
      .map(
        ({ p, b }) =>
          '<article data-project-id="' +
          p.id +
          '" data-board-id="' +
          b.id +
          '"><a href="/?board=' +
          b.id +
          '"><div class="preview"><img alt="" loading="lazy" src="/preview?board=' +
          b.id +
          '"></div><div class="info">' +
          icons.Frame +
          '<div><b>' +
          escapeText(b.name) +
          '</b><small>' +
          escapeText(p.name) +
          (state.local ? '' : ' · ' + roles[b.role]) +
          '</small></div></div></a><div class="controls">' +
          btn('Copy board link', 'Copy', 'data-copy class="compact"') +
          (state.local
            ? btn('Edit board', 'Pencil', 'data-edit class="compact"')
            : state.admin
              ? btn('Board access', 'Lock', 'data-access class="compact"')
              : '') +
          '</div></article>',
      )
      .join('') ||
    '<div class="empty">' +
      (q
        ? 'No matching boards.'
        : selected
          ? 'No boards yet.'
          : state.admin
            ? 'Create a project to organize your boards.'
            : 'No boards are shared with you yet.') +
      '</div>'
}
function show(title, html) {
  $('#dialog').innerHTML =
    '<div class="row"><h2 id="dialogTitle">' +
    escapeText(title) +
    '</h2>' +
    btn('Close', 'X', 'data-close class="compact"') +
    '</div>' +
    html +
    '<div id="error" role="alert"></div>'
  if (!dialog.open) dialog.showModal()
}
function form(title, fields, action, fn) {
  show(
    title,
    '<form>' +
      fields +
      '<div class="row footer">' +
      btn('Cancel', '', 'data-close') +
      '<button class="primary">' +
      action +
      '</button></div></form>',
  )
  const el = $('#dialog form')
  ;(el.querySelector('input') || el.querySelector('select'))?.focus()
  el.onsubmit = async (e) => {
    e.preventDefault()
    const submit = el.querySelector('.primary')
    try {
      submit.disabled = true
      await fn(Object.fromEntries(new FormData(el)))
    } catch (err) {
      $('#error').textContent = err.message
    } finally {
      submit.disabled = false
    }
  }
}
function create(type, p, b) {
  const item = b || p
  const action = item
    ? 'rename'
    : type === 'project'
      ? 'createProject'
      : 'createBoard'
  const parent = p?.id || selected
  const pick =
    action === 'createBoard' || (state.local && b)
      ? '<label>Project<select name="' +
        (b ? 'destination' : 'project') +
        '">' +
        state.projects
          .filter((p) => p.role === 'editor')
          .map(
            (p) =>
              '<option value="' +
              p.id +
              '" ' +
              (parent === p.id ? 'selected' : '') +
              '>' +
              escapeText(p.name) +
              '</option>',
          )
          .join('') +
        '</select></label>'
      : ''
  form(
    (state.local && b ? 'Edit ' : item ? 'Rename ' : 'New ') + type,
    pick +
      '<label>Name<input required name="name" maxlength="90" value="' +
      escapeText(item?.name || '') +
      '"></label>' +
      (action === 'createBoard'
        ? '<label>Start with<select name="template"><option value="blank">Blank board</option><option value="signup">Interactive signup flow</option><option value="responsive">Responsive travel guide</option><option value="cart">Interactive coffee order</option></select></label>'
        : '') +
      (item || state.local
        ? ''
        : type === 'project'
          ? '<p>Only team admins can access this project until you share it.</p>'
          : '<p>This board will inherit project access.</p>'),
    item ? 'Save' : 'Create ' + type,
    async (data) => {
      const result = await api({
        action,
        ...data,
        ...(p ? { project: p.id } : {}),
        ...(b ? { board: b.id } : {}),
      })
      dialog.close()
      if (state.local && action === 'createBoard')
        return location.assign('/?board=' + result.id)
      await load()
      navigate(
        action === 'createProject'
          ? result.id
          : data.destination || data.project || p?.id,
      )
    },
  )
}
const identity = (m) =>
  '<div class="identity">' +
  (m.kind === 'agent' ? icons.Code : icons.Group) +
  '<div><b>' +
  escapeText(m.name) +
  '</b><small>' +
  (m.kind === 'agent' ? 'Agent' : 'Person') +
  (m.role === 'admin' ? ' · Admin' : '') +
  '</small></div></div>'
function members() {
  show(
    'People & agents',
    '<p>Give each person and agent a separate key. Grant access from a project or board.</p>' +
      state.members
        .map((m) => '<div class="row member">' + identity(m) + '</div>')
        .join('') +
      '<div class="row footer">' +
      btn('Add member', 'Plus', 'id="addMember" class="primary"') +
      '</div>',
  )
  $('#addMember').onclick = () =>
    form(
      'Add member',
      '<label>Name<input required name="name" pattern="[a-z][a-z0-9_\\-]{0,39}" placeholder="design-agent"></label><label>Account type<select name="kind"><option value="person">Person</option><option value="agent">Agent</option></select></label><p>Use lowercase letters, digits, underscores or hyphens. New members start without access.</p>',
      'Create key',
      async (data) => {
        const { key } = await api({ action: 'addMember', ...data })
        await load()
        show(
          'Key for ' + data.name,
          '<p>This key is shown once. Save it privately, then assign access to a project or board.</p><input id="secret" aria-label="Access key" readonly value="' +
            escapeText(key) +
            '"><div class="row footer">' +
            btn('Copy key', 'Copy', 'id="copyKey" class="outline"') +
            btn('Done', 'Check', 'data-close class="primary"') +
            '</div>',
        )
        $('#copyKey').onclick = async (e) => {
          try {
            await navigator.clipboard.writeText(key)
            e.currentTarget?.blur()
            $('#copyKey').textContent = 'Copied'
          } catch {
            $('#secret').select()
          }
        }
      },
    )
}
function access(p, b) {
  const target = b || p
  const rows = state.members
    .map((m) => {
      const grant = target.access.find((g) => g.member === m.id)
      const parent = p.access.find((g) => g.member === m.id).role
      const base =
        b &&
        b.id === 'main' &&
        p.access.find((g) => g.member === m.id).grant === 'inherit' &&
        roles[m.role]
          ? m.role
          : b
            ? parent
            : 'none'
      const options = ['inherit', 'none', 'viewer', 'editor']
        .map(
          (k) =>
            '<option value="' +
            k +
            '" ' +
            (grant.grant === k ? 'selected' : '') +
            '>' +
            (k === 'inherit' ? 'Default · ' + roles[base] : roles[k]) +
            '</option>',
        )
        .join('')
      return (
        '<div class="member row">' +
        identity(m) +
        (m.role === 'admin'
          ? '<small>Full access</small>'
          : '<select aria-label="Access for ' +
            escapeText(m.name) +
            '" name="' +
            m.id +
            '">' +
            options +
            '</select>') +
        '</div>'
      )
    })
    .join('')
  form(
    (b ? 'Board' : 'Project') + ' access',
    '<p><b>' +
      escapeText(target.name) +
      '</b></p><p>' +
      (b
        ? 'Board overrides take priority over project access. Choose Default to inherit again.'
        : 'These permissions apply to boards without an override. Project editors can create boards.') +
      '</p>' +
      rows +
      (b ? btn('Rename board', 'Pencil', 'id="renameBoard"') : ''),
    'Save access',
    async (data) => {
      const changes = target.access
        .filter((g) => data[g.member] && data[g.member] !== g.grant)
        .map((g) => ({ member: g.member, role: data[g.member] }))
      if (changes.length)
        await api({
          action: 'access',
          project: p.id,
          ...(b ? { board: b.id } : {}),
          changes,
        })
      dialog.close()
      await load()
      notice('Access saved')
    },
  )
  if (b) $('#renameBoard').onclick = () => create('board', p, b)
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
dialog.onclose = () => $('#dialog').replaceChildren()
$('#query').oninput = renderCards
document.addEventListener('click', async (e) => {
  const button = e.target.closest('button')
  if (!button || button.type === 'submit') return
  const card = button.closest('article')
  const p = state.projects.find(
    (x) => x.id === (card?.dataset.projectId || selected),
  )
  const b = p?.boards.find((x) => x.id === card?.dataset.boardId)
  if (button.hasAttribute('data-project')) navigate(button.dataset.project)
  if (['newProject', 'addProject'].includes(button.id)) create('project')
  if (button.id === 'newBoard') create('board')
  if (button.id === 'renameProject') create('project', p)
  if (button.id === 'projectAccess') access(p)
  if (button.id === 'members') members()
  if (button.hasAttribute('data-edit')) create('board', p, b)
  if (button.hasAttribute('data-access')) access(p, b)
  if (button.hasAttribute('data-close')) dialog.close()
  if (button.hasAttribute('data-copy')) {
    try {
      await navigator.clipboard.writeText(card.querySelector('a').href)
      notice('Board link copied')
    } catch {
      notice('Copy the board URL from its link.')
    }
  }
})
async function refreshDirectory() {
  if (dialog.open || document.hidden) return
  const current = state
  try {
    const next = await api()
    if (
      current === state &&
      !dialog.open &&
      JSON.stringify(next) !== JSON.stringify(state)
    ) {
      state = next
      if (!state.projects.some((p) => p.id === selected)) selected = null
      render()
    }
  } catch (err) {
    notice(err.message)
  }
}
window.onfocus = refreshDirectory
setInterval(refreshDirectory, 7000)
load()
  .then(() => {
    if (
      state.local &&
      new URLSearchParams(location.search).get('new') === 'board'
    ) {
      navigate(selected)
      create('board')
    }
  })
  .catch((err) => notice(err.message))
