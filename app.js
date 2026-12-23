const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)],
  E = Engine,
  esc = E.escape
const ws = $('#workspace'),
  stage = $('#stage'),
  ins = $('#inspector'),
  dlg = $('dialog')
const ic = (n) => icons[n] || '',
  btn = (name, title, attr = '') =>
    '<button title="' + title + '" ' + attr + '>' + ic(name) + '</button>'
all('[data-icon]').forEach((b) => (b.innerHTML = ic(b.dataset.icon)))
let doc,
  page,
  ids = [],
  tab = 0,
  zoom = 1,
  ox = 0,
  oy = 0,
  tool = 'select',
  drag,
  space = false,
  timer,
  busy = false,
  layout,
  clipboard,
  collapsed = new Set(['stats']),
  first = true
let lookupDoc, lookup
function get(id) {
  if (doc !== lookupDoc) {
    lookupDoc = doc
    lookup = new Map(doc.nodes.map((n) => [n.id, n]))
    E.index(doc)
  }
  return lookup.get(id)
}
const kids = (id) => E.children(doc, id),
  node = () => get(ids.at(-1)),
  uid = () => 'n' + crypto.randomUUID().slice(0, 10),
  set = (id, props) => ({ op: 'set', id, props })
const types = {
  frame: 'Frame',
  rect: 'Square',
  ellipse: 'Circle',
  text: 'Type',
  path: 'PenTool',
  image: 'Image',
  component: 'Component',
  instance: 'Diamond',
  group: 'Group',
  html: 'CodeXml',
}
function notify(t) {
  clearTimeout(timer)
  $('#message').textContent = t
  $('#message').hidden = false
  timer = setTimeout(() => ($('#message').hidden = true), 3200)
}
let workspaceId
const editorId = (() => {
  try {
    const key = 'forma-editor-id'
    const id = localStorage.getItem(key) || crypto.randomUUID()
    localStorage.setItem(key, id)
    return id
  } catch {
    return crypto.randomUUID()
  }
})()
let boardId = new URLSearchParams(location.search).get('board')
let boardName, boardProject, activeUser
async function studioFetch(url, opts = {}) {
  const r = await fetch(url, {
    ...opts,
    headers: {
      ...opts.headers,
      ...(boardId ? { 'X-Forma-Board': boardId } : {}),
      'X-Forma-Owner': 'browser-' + editorId,
      ...(workspaceId ? { 'X-Forma-Workspace': workspaceId } : {}),
    },
  })
  if (r.status === 401) {
    location.replace('/')
    throw Error('Sign in again.')
  }
  const user = r.headers.get('x-forma-user')
  if (
    (user || boardId) &&
    r.status === 403 &&
    !r.headers.has('x-forma-board')
  ) {
    location.replace('/')
    throw Error('Board access changed.')
  }
  if (r.headers.has('x-forma-board')) {
    boardId ||= r.headers.get('x-forma-board')
    boardProject = r.headers.get('x-forma-project')
    if (
      activeUser &&
      (activeUser !== user ||
        document.body.dataset.role !== r.headers.get('x-forma-role'))
    ) {
      location.reload()
      throw Error('Your access changed.')
    }
    boardName = decodeURIComponent(r.headers.get('x-forma-board-name') || '')
    document.title = boardName + ' · Forma'
    if (boardName) $('#project').textContent = boardName
    activeUser = user
  }
  if (boardProject && !$('.allBoards')) {
    const home = document.createElement('a')
    home.href = user ? '/' : '/boards.html'
    home.className = 'allBoards'
    home.title = 'Boards'
    home.innerHTML = icons.LayoutGrid + ' Boards'
    home.onclick = (e) => {
      if (busy) {
        e.preventDefault()
        notify('Wait for your change to save.')
      }
    }
    $('#brand').after(home)
  }
  if (user && !$('#signOut')) {
    const role = r.headers.get('x-forma-role')
    const form = document.createElement('form')
    form.id = 'signOut'
    form.method = 'post'
    form.action = '/logout'
    form.innerHTML =
      '<button type="submit" title="Sign out">' +
      esc(user) +
      ' · ' +
      esc(role) +
      ' · Sign out</button>'
    $('#right').after(form)
    document.body.dataset.role = role
  }
  const actual = r.headers.get('x-forma-workspace')
  if (workspaceId && actual !== workspaceId)
    throw Error('This studio changed projects. Refresh before continuing.')
  if (actual) workspaceId = actual
  return r
}
let imageCache,
  canvasAssets = {}
function syncImageUrls() {
  if (canvasAssets.shared === doc.assets) return
  for (const url of Object.values(canvasAssets.urls || {}))
    URL.revokeObjectURL(url)
  const urls = {}
  for (const [id, src] of Object.entries(doc.assets || {})) {
    const at = src.indexOf(',')
    const bytes = Uint8Array.from(atob(src.slice(at + 1)), (c) =>
      c.charCodeAt(0),
    )
    urls[id] = URL.createObjectURL(
      new Blob([bytes], { type: src.slice(5, at - 7) }),
    )
  }
  canvasAssets = { shared: doc.assets, urls }
}
async function compactDoc(url, opts = {}) {
  const cache = imageCache
  const r = await studioFetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(cache ? { 'X-Forma-Assets': cache.id } : {}),
    },
  })
  const d = await r.json()
  if (!r.ok) throw Error(d.error)
  const tag = r.headers.get('X-Forma-Assets')
  if (d && tag) {
    if (tag === cache?.id) d.assets = cache.assets
    imageCache = { id: tag, assets: d.assets }
  }
  return d
}
async function load() {
  if (
    busy ||
    drag ||
    dlg.open ||
    document.activeElement.matches('input,textarea,select')
  )
    return
  try {
    const revision = doc?.revision || 0
    const d = await compactDoc('/doc?compact&since=' + revision)
    if (!busy && !drag && d && (doc?.revision || 0) === revision) {
      doc = d
      refresh()
      if (first) {
        first = false
        fit()
      } else notify('Shared document updated · v' + d.revision)
    }
    $('#agent i').style.background = ''
  } catch (e) {
    $('#agent i').style.background = '#ee5345'
    if (first) console.error(e)
  }
}
async function change(body, selection = ids) {
  if (document.body.dataset.role === 'viewer') {
    refresh()
    return notify('Viewer access is read-only.')
  }
  if (busy) return notify('Saving the previous change. Try again.')
  busy = true
  try {
    const d = await compactDoc('/doc?compact', {
      method: 'POST',
      body: JSON.stringify({ revision: doc.revision, ...body }),
    })
    doc = d
    ids = selection
    refresh()
    return true
  } catch (e) {
    notify(e.message)
    if ($('#systemStatus')) $('#systemStatus').textContent = e.message
    if ($('#versionStatus')) $('#versionStatus').textContent = e.message
    if ($('#refError')) $('#refError').textContent = e.message
    refresh()
  } finally {
    busy = false
  }
}
const apply = (ops, s) => change({ ops }, s)
function refresh() {
  if (!get(page)) page = doc.nodes.find((n) => n.type === 'page').id
  ids = ids.filter(get)
  render()
  tree()
  inspector()
  updateLibrary()
  $('#pagename').textContent = get(page).name
  $('#project').textContent = boardName || doc.name || 'Design file'
}
function render(affected) {
  syncImageUrls()
  layout = E.layout(doc, { base: drag?.base })
  const prior = new Map(
    [...stage.children]
      .filter((n) => n.classList.contains('art'))
      .map((n) => [n.dataset.art, n]),
  )
  let previous = null
  for (const n of E.children(layout.d, page)) {
    if (n.hidden) continue
    let el = prior.get(n.id)
    prior.delete(n.id)
    if (!el) {
      el = document.createElement('div')
      el.dataset.art = n.id
    }
    if (!affected || affected.has(n.id) || !el.isConnected) {
      el.className =
        'art ' + (['frame', 'component'].includes(n.type) ? 'board' : '')
      el.style.left = n.x + 'px'
      el.style.top = n.y + 'px'
      const markup =
        (['frame', 'component', 'html'].includes(n.type)
          ? '<div data-id="' +
            n.id +
            '" class="caption">' +
            esc(n.name) +
            '</div>'
          : '') + E.svg(doc, n.id, canvasAssets, false, layout)
      if (el.formaMarkup !== markup) {
        el.innerHTML = markup
        el.formaMarkup = markup
      }
    }
    const before = previous
      ? previous.nextElementSibling
      : stage.firstElementChild
    if (el !== before) stage.insertBefore(el, before)
    previous = el
  }
  for (const el of prior.values()) el.remove()
  transform()
  paintAgents()
}
function transform() {
  stage.style.transform =
    'translate(' + ox + 'px,' + oy + 'px) scale(' + zoom + ')'
  all('.caption').forEach(
    (n) => (n.style.transform = 'scale(' + 1 / zoom + ')'),
  )
  renderPins()
  drawPeers()
  $('#scale').textContent = Math.round(zoom * 100) + '%'
  selection()
}
function selection() {
  $('#selection').innerHTML = ids
    .map((id) => layout.map.get(id))
    .filter((n) => n?.ax != null)
    .map(
      (n) =>
        '<div class="outline" style="left:' +
        (ox + n.ax * zoom) +
        'px;top:' +
        (oy + n.ay * zoom) +
        'px;width:' +
        n.w * zoom +
        'px;height:' +
        n.h * zoom +
        'px;transform:rotate(' +
        (n.rotation || 0) +
        'deg)">' +
        (ids.length === 1 && !n.locked && !get(page).locked
          ? ['00', '10', '01', '11']
              .map(
                (k) =>
                  '<i data-resize="' +
                  k +
                  '" style="left:' +
                  k[0] * 100 +
                  '%;top:' +
                  k[1] * 100 +
                  '%;cursor:' +
                  (k[0] === k[1] ? 'nwse' : 'nesw') +
                  '-resize"></i>',
              )
              .join('') +
            '<small>' +
            Math.round(n.w) +
            ' × ' +
            Math.round(n.h) +
            '</small>'
          : '') +
        '</div>',
    )
    .join('')
}
function fit(nodes = E.children(layout.d, page).filter((n) => !n.hidden)) {
  if (!nodes.length) {
    ox = 60
    oy = 70
    zoom = 1
    return transform()
  }
  const x = Math.min(...nodes.map((n) => n.ax ?? n.x)),
    y = Math.min(...nodes.map((n) => n.ay ?? n.y)),
    w = Math.max(...nodes.map((n) => (n.ax ?? n.x) + n.w)) - x,
    h = Math.max(...nodes.map((n) => (n.ay ?? n.y) + n.h)) - y
  zoom = Math.max(
    0.025,
    Math.min(1.5, (ws.clientWidth - 86) / w, (ws.clientHeight - 142) / h),
  )
  ox = (ws.clientWidth - w * zoom) / 2 - x * zoom
  oy = (ws.clientHeight - 42 - h * zoom) / 2 - y * zoom
  transform()
}
function scaleBy(amount, x = ws.clientWidth / 2, y = ws.clientHeight / 2) {
  const z = Math.max(0.02, Math.min(8, zoom * amount))
  ox = x - ((x - ox) * z) / zoom
  oy = y - ((y - oy) * z) / zoom
  zoom = z
  transform()
}
function select(id, multi = false) {
  ids = multi
    ? ids.includes(id)
      ? ids.filter((i) => i !== id)
      : [...ids, id]
    : id
      ? [id]
      : []
  selection()
  tree()
  inspector()
}
function jump(id) {
  let n = get(id)
  while (n && n.type !== 'page') {
    collapsed.delete(n.parent)
    n = get(n.parent)
  }
  if (n && page !== n.id) {
    page = n.id
    refresh()
    fit()
  }
  select(id)
  const current = layout.map.get(id)
  if (
    current &&
    (current.ax * zoom + ox < 0 ||
      current.ay * zoom + oy < 0 ||
      (current.ax + current.w) * zoom + ox > ws.clientWidth ||
      (current.ay + current.h) * zoom + oy > ws.clientHeight)
  )
    fit([current])
}
let treeKey,
  treeSelection = []
function openLab() {
  if (document.body.dataset.role)
    return notify('Use the local HTML Lab for executable prototypes.')
  window.open('/Lab.html', '_blank', 'noopener')
}
function tree() {
  const root = $('#tree'),
    pos = root.scrollTop
  // Position, text and paint edits don't change the layer list.
  const key = JSON.stringify([
    page,
    [...collapsed],
    doc.nodes.map((n) => [n.id, n.parent, n.type, n.name, n.hidden, n.locked]),
  ])
  if (key === treeKey) {
    for (const id of new Set([...treeSelection, ...ids]))
      root
        .querySelector('[data-node="' + id + '"]')
        ?.classList.toggle('selected', ids.includes(id))
    treeSelection = ids.slice()
    return
  }
  treeKey = key
  treeSelection = ids.slice()
  function branch(parent, depth = 0) {
    return kids(parent)
      .slice()
      .reverse()
      .map((n) => {
        const open = !collapsed.has(n.id),
          has = kids(n.id).length
        return (
          '<div class="item ' +
          (ids.includes(n.id) ? 'selected ' : '') +
          (['component', 'instance'].includes(n.type) ? 'violet' : '') +
          '" data-node="' +
          n.id +
          '" style="padding-left:' +
          (depth * 12 + 3) +
          'px;opacity:' +
          (n.hidden ? 0.5 : 1) +
          '">' +
          (has
            ? btn(
                open ? 'ChevronDown' : 'ChevronRight',
                'Toggle',
                'data-collapse',
              )
            : '<i style="width:18px"></i>') +
          ic(types[n.type]) +
          '<span>' +
          esc(n.name || n.type) +
          '</span>' +
          btn(
            n.locked ? 'Lock' : 'LockOpen',
            'Lock',
            'class="state ' +
              (n.locked ? 'keep' : '') +
              '" data-toggle="locked"',
          ) +
          btn(
            n.hidden ? 'EyeOff' : 'Eye',
            'Visibility',
            'class="state ' +
              (n.hidden ? 'keep' : '') +
              '" data-toggle="hidden"',
          ) +
          '</div>' +
          (open && has ? branch(n.id, depth + 1) : '')
        )
      })
      .join('')
  }
  root.innerHTML =
    '<div class="tree"><div class="row between"><h3>Pages</h3>' +
    btn('Plus', 'New page', 'id="addPage"') +
    '</div>' +
    doc.nodes
      .filter((n) => n.type === 'page')
      .map(
        (n) =>
          '<div data-page="' +
          n.id +
          '" class="item ' +
          (page === n.id ? 'selected' : '') +
          '"><span>' +
          esc(n.name) +
          '</span>' +
          (page === n.id ? ic('Check') : '') +
          btn(
            n.locked ? 'Lock' : 'LockOpen',
            n.locked ? 'Unlock page' : 'Lock page',
            'data-lock-page="' +
              n.id +
              '" class="state ' +
              (n.locked ? 'keep' : '') +
              '"',
          ) +
          '</div>',
      )
      .join('') +
    '</div><div class="tree"><div class="row between"><h3>Layers</h3>' +
    '<div class="row">' +
    btn('Search', 'Find a layer · ⌘ / Ctrl F', 'id="findLayer"') +
    btn('Layers', 'Collapse or expand all', 'id="collapse"') +
    '</div>' +
    '</div>' +
    branch(page) +
    '</div><div class="foot"><button id="lab">' +
    ic('CodeXml') +
    ' HTML Lab ' +
    ic('ArrowUpRight') +
    '</button></div>'
  root.scrollTop = pos
  $('#addPage').onclick = async () => {
    const name = prompt('Page name')
    if (name) {
      let id = uid()
      await apply([{ op: 'add', node: { type: 'page', name, id } }], [])
      page = id
      refresh()
      fit()
    }
  }
  $('#findLayer').onclick = findLayer
  $('#collapse').onclick = () => {
    collapsed = collapsed.size ? new Set() : new Set(doc.nodes.map((n) => n.id))
    tree()
  }
  $('#lab').onclick = openLab
  for (const b of all('[data-lock-page]')) {
    b.onclick = (e) => {
      e.stopPropagation()
      const p = get(b.dataset.lockPage)
      apply([set(p.id, { locked: !p.locked })])
    }
    b.ondblclick = (e) => e.stopPropagation()
  }
  all('[data-page]').forEach((b) => {
    b.onclick = () => {
      page = b.dataset.page
      ids = []
      refresh()
      fit()
    }
    b.ondblclick = () => {
      const name = prompt('Page name', get(page).name)
      if (name) apply([set(page, { name })])
    }
  })
  all('[data-node]').forEach(
    (b) =>
      (b.onclick = (e) => {
        const id = b.dataset.node,
          t = e.target.closest('button')
        if (t?.hasAttribute('data-collapse')) {
          collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id)
          tree()
        } else if (t) {
          let k = t.dataset.toggle
          apply([set(id, { [k]: !get(id)[k] })])
        } else select(id, e.shiftKey || e.metaKey)
      }),
  )
}
const panel = (title, html) =>
  '<div class="panel"><h3>' + title + '</h3>' + html + '</div>'
let embedded
async function previewAssets() {
  if (embedded) return embedded
  const assets = {}
  await Promise.all(
    ['hiker.webp', 'peaks.webp', 'mountains.webp', 'inter.woff2'].map(
      async (f) => {
        const r = await fetch('/' + f)
        if (!r.ok) throw Error('Could not load ' + f)
        const blob = await r.blob(),
          reader = new FileReader()
        assets[f === 'inter.woff2' ? 'font' : f] = await new Promise(
          (resolve, reject) => {
            reader.onload = () => resolve(reader.result)
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(blob)
          },
        )
      },
    ),
  )
  embedded = assets
  return assets
}
function inspector() {
  const n = node()
      ? {
          ...node(),
          ...Object.fromEntries(
            [
              'fill',
              'stroke',
              'size',
              'weight',
              'letterSpacing',
              'lineHeight',
              'gap',
              'pad',
              'radius',
              'strokeWidth',
              'opacity',
            ].map((k) => [k, layout.map.get(node().id)?.[k]]),
          ),
        }
      : null,
    scroll = $('#properties').scrollTop
  all('nav button').forEach((b, i) => b.classList.toggle('active', i === tab))
  if (tab === 3) return devPanel(n || target())
  if (tab === 2) {
    const checks = E.review(doc, layout),
      grouped = new Map()
    for (const c of checks) {
      const k = c.title + c.fix
      if (!grouped.has(k)) grouped.set(k, [])
      grouped.get(k).push(c)
    }
    ins.innerHTML =
      panel(
        'Design brief',
        '<textarea rows="5" id="brief">' +
          esc(doc.brief) +
          '</textarea><button class="row" id="guide">' +
          ic('BookOpen') +
          ' Review playbook</button>',
      ) +
      panel(
        'Screen comparison',
        '<button id="reviewScreens">App · Frame · Reference</button><button id="blindScreens">Blind comparison</button><p>' +
          E.layerBudget(doc).remaining.toLocaleString() +
          ' of 20,000 expanded layers available</p>',
      ) +
      panel('Design preferences', preferenceList()) +
      panel(
        'Proposals & decisions',
        '<button id="openProposals">Review drafts · ' +
          (doc.proposals || []).filter((p) => p.status === 'draft').length +
          '</button>',
      ) +
      (doc.flowTests?.length
        ? panel(
            'Design decisions',
            doc.flowTests
              .map(
                (t) =>
                  `<div class="tastePin"><p>${esc(t.decision)}</p><small>${t.stepCount} steps · ${t.auto ? 'Auto on MCP edits' : 'Manual'} · r${t.baseline}</small><details><summary>Replay in MCP</summary><pre>${esc(JSON.stringify({ action: 'replay', id: t.id }, null, 2))}</pre></details></div>`,
              )
              .join(''),
          )
        : '') +
      panel(
        'Rendered contrast',
        '<button id="pixels" class="primary">Check current frame</button><div id="results"></div>',
      ) +
      panel(
        'Review · ' + checks.length + ' findings',
        Array.from(grouped.values())
          .map(
            (a) =>
              '<button class="issue ' +
              a[0].level +
              '" data-find="' +
              a[0].id +
              '"><small>' +
              esc(a.map((c) => get(c.id).name).join(', ')) +
              '</small>' +
              esc(a[0].title) +
              '<span>' +
              esc(a[0].fix) +
              '</span></button>',
          )
          .join('') || '<p>No automated findings. Check the flow in Play.</p>',
      ) +
      panel(
        'Visual critique',
        '<p>What gets attention first? Is that what the task needs?</p><p>Can someone predict the next step and recover from a mistake?</p><p>Try twice the copy length, then check at actual size.</p>',
      )
    $('#reviewScreens').onclick = () => screenComparison()
    $('#blindScreens').onclick = () => screenComparison(true)
    if ($('#addPreference'))
      $('#addPreference').onclick = () => recordPreference()
    for (const button of all('[data-forget]'))
      button.onclick = () =>
        apply([{ op: 'forgetPreference', id: button.dataset.forget }])
    $('#openProposals').onclick = () => reviewDrafts()
    $('#pixels').onclick = async () => {
      const out = $('#results'),
        n = target()
      if (!n) return
      out.textContent = 'Sampling…'
      try {
        const assets = await previewAssets()
        const rows = await pixelReview(E, doc, assets, n.id)
        out.innerHTML =
          '<p>' +
          esc(n.name) +
          ' · estimated minimum behind unrotated text, excluding instances.</p>' +
          rows
            .map(
              (r) =>
                '<div class="row between"><span>' +
                esc(get(r.id).name) +
                '</span><b style="color:' +
                (r.fix ? '#b63822' : '#19734b') +
                '">' +
                r.minimum +
                ':1</b></div>' +
                (r.fix
                  ? '<p>' +
                    r.belowPercent +
                    '% below ' +
                    r.threshold +
                    ':1. ' +
                    r.fix +
                    '</p>'
                  : ''),
            )
            .join('')
      } catch (e) {
        out.textContent = e.message
      }
    }
    $('#brief').onchange = (e) =>
      apply([{ op: 'brief', value: e.target.value }])
    $('#guide').onclick = async () =>
      modal(
        'Design playbook',
        '<pre>' + esc(await (await fetch('/coach.md')).text()) + '</pre>',
      )
    all('[data-find]').forEach((b) => (b.onclick = () => jump(b.dataset.find)))
  } else if (tab === 1) {
    prototypePanel(n)
  } else if (!n) {
    ins.innerHTML =
      panel(
        'Page',
        '<input id="pageName" aria-label="Page name" value="' +
          esc(get(page).name) +
          '"><div class="row between"><span class="muted">Canvas</span><span>#EDEDF0</span></div>',
      ) +
      panel(
        'Local colors',
        Object.entries(doc.tokens || {})
          .map(
            ([k, v]) =>
              '<div class="row"><input type="color" data-token="' +
              esc(k) +
              '" value="' +
              esc(v) +
              '"><span>' +
              esc(k) +
              '</span><small style="margin-left:auto">' +
              esc(v) +
              '</small></div>',
          )
          .join('') +
          '<button id="token">' +
          ic('Plus') +
          ' New color</button>',
      ) +
      panel(
        'Components',
        doc.nodes
          .filter((c) => c.type === 'component')
          .map(
            (c) =>
              '<button class="violet" data-ref="' +
              c.id +
              '">' +
              ic('Component') +
              esc(c.name) +
              '</button>',
          )
          .join('') || '<p>Create a component with the diamond tool.</p>',
      ) +
      panel(
        'Document',
        '<div class="row between"><span>' +
          doc.nodes.length +
          ' layers</span><small>Revision ' +
          doc.revision +
          '</small></div>',
      )
    $('#pageName').onchange = (e) =>
      apply([set(page, { name: e.target.value })])
    all('[data-token]').forEach(
      (b) =>
        (b.onchange = () =>
          apply([{ op: 'tokens', values: { [b.dataset.token]: b.value } }])),
    )
    $('#token').onclick = () => {
      const k = prompt('Color name')
      if (k) apply([{ op: 'tokens', values: { [k]: '#4285ff' } }])
    }
    all('[data-ref]').forEach(
      (b) => (b.onclick = () => instance(b.dataset.ref)),
    )
  } else if (ids.length > 1) {
    ins.innerHTML = panel(
      ids.length + ' layers',
      '<div class="row">' +
        [
          'AlignLeft',
          'AlignCenter',
          'AlignRight',
          'AlignStartVertical',
          'AlignCenterVertical',
          'AlignEndVertical',
        ]
          .map((k, i) =>
            btn(
              k,
              ['Left', 'Center', 'Right', 'Top', 'Middle', 'Bottom'][i],
              'data-align="' + i + '"',
            ),
          )
          .join('') +
        '</div>' +
        (ids.length > 2
          ? '<div class="grid"><button data-space="x">Space X</button><button data-space="y">Space Y</button></div>'
          : '') +
        '<button id="group">' +
        ic('Group') +
        ' Group selection</button><button id="stack">Auto layout · ⇧A</button><button id="make">' +
        ic('Component') +
        ' Create component</button>' +
        (['rect', 'ellipse', 'path'].includes(n?.type) ||
        ids.every((k) => ['rect', 'ellipse', 'path'].includes(get(k)?.type))
          ? '<div class="grid">' +
            ['union', 'subtract', 'intersect', 'exclude']
              .map((k) => '<button data-combine="' + k + '">' + k + '</button>')
              .join('') +
            '</div>'
          : ''),
    )
    all('[data-space]').forEach(
      (b) => (b.onclick = () => distribute(b.dataset.space)),
    )
    all('[data-align]').forEach(
      (b) => (b.onclick = () => align(+b.dataset.align)),
    )
    all('[data-combine]').forEach(
      (b) =>
        (b.onclick = () => {
          const id = uid()
          apply(
            [{ op: 'boolean', id, ids: [...ids], mode: b.dataset.combine }],
            [id],
          )
        }),
    )
    $('#group').onclick = () => group('group')
    $('#stack').onclick = () => group('group', true)
    $('#make').onclick = () => group('component')
  } else {
    const f = (key, label, def = 0) =>
      '<div class="field"><span>' +
      label +
      '</span><input aria-label="' +
      label +
      '" data-key="' +
      key +
      '" type="number" ' +
      (key === 'letterSpacing'
        ? 'step="0.1" title="Letter spacing in px. Use a negative value to tighten."'
        : key === 'weight'
          ? 'step="1" min="1" max="1000" list="weights" title="Inter variable weights 100–900"'
          : 'step="any"') +
      ' value="' +
      esc(
        (['w', 'h', 'x', 'y'].includes(key)
          ? Math.round(layout.map.get(n.id)[key] * 100) / 100
          : n[key]) ?? def,
      ) +
      '"></div>'
    const grid = (...a) => '<div class="grid">' + a.join('') + '</div>'
    const choices = (key, list) =>
      '<select aria-label="' +
      key +
      '" data-key="' +
      key +
      '">' +
      list
        .map(
          (k) =>
            '<option ' +
            (n[key] === k ? 'selected' : '') +
            '>' +
            k +
            '</option>',
        )
        .join('') +
      '</select>'
    const area = (k, v, rows = 3) =>
      '<textarea rows="' +
      rows +
      '" aria-label="' +
      k +
      '" data-key="' +
      k +
      '">' +
      esc(v) +
      '</textarea>'
    const flag = (key, label) =>
      '<label class="row flag"><input type="checkbox" data-key="' +
      key +
      '" ' +
      (n[key] ? 'checked' : '') +
      '>' +
      label +
      '</label>'
    const pickList = (key, label, list) =>
      '<label class="sizing">' + label + choices(key, list) + '</label>'
    const stack = ['row', 'column', 'grid'].includes(n.layout),
      parent = get(n.parent),
      inStack = ['row', 'column', 'grid'].includes(parent?.layout)
    const mode = ['fixed', 'hug', 'fill'],
      justify = [
        'start',
        'center',
        'end',
        'space-between',
        'space-around',
        'space-evenly',
      ],
      align = ['start', 'center', 'end', 'stretch', 'baseline']
    const sizing =
      grid(
        pickList('widthMode', 'Width', mode),
        pickList('heightMode', 'Height', mode),
      ) +
      (inStack ? flag('absolute', 'Absolute position') : '') +
      (parent?.layout === 'grid' && !n.absolute
        ? grid(f('columnSpan', 'Span X', 1), f('rowSpan', 'Span Y', 1))
        : '') +
      (inStack && !n.absolute
        ? pickList('alignSelf', 'Align self', ['auto', ...align])
        : parent?.type !== 'page'
          ? grid(
              pickList('constraintX', 'Horizontal', [
                'left',
                'center',
                'right',
                'stretch',
                'scale',
              ]),
              pickList('constraintY', 'Vertical', [
                'top',
                'center',
                'bottom',
                'stretch',
                'scale',
              ]),
            )
          : '') +
      '<details><summary>Size limits & growth</summary>' +
      grid(
        f('minW', 'Min W', ''),
        f('maxW', 'Max W', ''),
        f('minH', 'Min H', ''),
        f('maxH', 'Max H', ''),
        f('grow', 'Grow', 1),
        f('basis', 'Basis', ''),
      ) +
      '</details>' +
      '<details><summary>Breakpoints · ' +
      (n.breakpoints?.length || 0) +
      '</summary>' +
      (n.breakpoints || [])
        .map(
          (r, i) =>
            '<div class="row between"><span>' +
            esc(
              (r.minWidth || 0) +
                '–' +
                (r.maxWidth || '∞') +
                ' px · ' +
                Object.keys(r.set).join(', '),
            ) +
            '</span><button data-rule="' +
            i +
            '" aria-label="Remove rule">×</button></div>',
        )
        .join('') +
      '<label class="sizing">At or below (px)<input id="ruleWidth" type="number" min="1" value="600"></label>' +
      '<select id="ruleType" aria-label="Override"><option value="hidden">Hide</option><option value="fill">Fill width</option><option value="row">Row</option><option value="column">Column</option><option value="grid">Grid</option><option value="size">Font size</option><option value="pad">Padding</option><option value="columns">Columns</option></select>' +
      '<input aria-label="Override value" type="number" hidden id="ruleValue" value="16"><button id="addRule">+ Add width rule</button><details><summary>Advanced overrides</summary>' +
      area('breakpoints', JSON.stringify(n.breakpoints || [], null, 2), 5) +
      '</details></details>'
    const paint = (k) =>
      '<div class="row"><input aria-label="' +
      k +
      ' color" type="color" data-key="' +
      k +
      '" value="' +
      esc(
        n[k]?.startsWith('$') ? doc.tokens[n[k].slice(1)] : n[k] || '#ffffff',
      ) +
      '"><input data-key="' +
      k +
      '" aria-label="' +
      k +
      '" list="tokens" value="' +
      esc(n[k] || 'none') +
      '"></div>'
    ins.innerHTML =
      panel(
        esc(n.type[0].toUpperCase() + n.type.slice(1)),
        '<input aria-label="Layer name" data-key="name" value="' +
          esc(n.name) +
          '"><div class="row">' +
          btn('ArrowUp', 'Bring forward', 'id="up"') +
          btn('ArrowDown', 'Send backward', 'id="down"') +
          btn('Copy', 'Duplicate', 'id="copy"') +
          btn('Trash2', 'Delete', 'id="delete"') +
          '</div>',
      ) +
      panel(
        'Position',
        grid(
          f('x', 'X'),
          f('y', 'Y'),
          f('w', 'W'),
          f('h', 'H'),
          f('rotation', '°'),
          f('radius', 'R'),
        ),
      ) +
      panel('Resizing', sizing) +
      (n.type === 'text'
        ? panel(
            'Typography',
            area('text', n.text) +
              '<details><summary>Text styles & slot</summary><label>Override slot<input data-key="slot" value="' +
              esc(n.slot || '') +
              '"></label>' +
              area('runs', JSON.stringify(n.runs || [], null, 2), 4) +
              '<button id="styleRange">Style selection</button></details>' +
              grid(
                choices('font', ['sans', 'serif']),
                f('size', 'Size', 16),
                f('weight', 'Wt', 400),
                f('lineHeight', 'Line', (n.size || 16) * 1.25),
              ) +
              grid(
                f('letterSpacing', 'Track', 0),
                choices('align', ['left', 'center', 'right']),
              ) +
              '<datalist id="weights">' +
              [
                'Thin',
                'Extra light',
                'Light',
                'Regular',
                'Medium',
                'Semibold',
                'Bold',
                'Extra bold',
                'Black',
              ]
                .map(
                  (label, i) =>
                    '<option value="' +
                    (i + 1) * 100 +
                    '">' +
                    label +
                    '</option>',
                )
                .join('') +
              '</datalist><small>Tracking in px · Inter 100–900</small>',
          )
        : '') +
      (n.type === 'path'
        ? panel(
            'Vector path',
            '<button id="editPath">Edit points & handles</button>' +
              area('path', n.path) +
              area('viewBox', n.viewBox || '0 0 24 24', 1),
          )
        : '') +
      (n.type === 'html' ? panel('HTML source', area('html', n.html, 8)) : '') +
      (n.type === 'instance'
        ? panel(
            'Component & states',
            '<label>Main component</label><select data-key="ref" aria-label="Main component">' +
              doc.nodes
                .filter((m) => m.type === 'component')
                .map(
                  (m) =>
                    '<option value="' +
                    m.id +
                    '" ' +
                    (m.id === n.ref ? 'selected' : '') +
                    '>' +
                    esc(m.name) +
                    '</option>',
                )
                .join('') +
              '</select>' +
              '<div class="row"><button id="goMain">Go to master</button><button id="detach">Detach</button></div><button id="resetInstance">Reset overrides</button><label>Text overrides</label>' +
              area('overrides', JSON.stringify(n.overrides || {})) +
              '<details><summary>Variants & nested swaps</summary><label>State → master ID</label>' +
              area('variants', JSON.stringify(n.variants || {}, null, 2)) +
              pickList('variant', 'Default state', [
                '',
                ...Object.keys(n.variants || {}),
              ]) +
              '<label>Play variable<input data-key="variantKey" value="' +
              esc(n.variantKey || '') +
              '"></label><label>Nested instance → master ID</label>' +
              area('swaps', JSON.stringify(n.swaps || {}, null, 2)) +
              '</details>' +
              '<button id="master">Go to main component</button>',
          )
        : '') +
      (['component', 'frame', 'group'].includes(n.type)
        ? panel(
            'Auto layout',
            choices('layout', ['free', 'row', 'column', 'grid']) +
              (stack
                ? grid(f('pad', 'Pad'), f('gap', 'Gap')) +
                  grid(
                    pickList('justify', 'Distribute', justify),
                    pickList('alignItems', 'Align', align),
                  ) +
                  (n.layout === 'grid'
                    ? grid(
                        f('columns', 'Cols', ''),
                        f('minColumnWidth', 'Min col', 160),
                      ) + flag('reverse', 'Reverse')
                    : grid(flag('wrap', 'Wrap'), flag('reverse', 'Reverse'))) +
                  (n.wrap || n.layout === 'grid'
                    ? pickList('alignContent', 'Rows', [...justify, 'stretch'])
                    : '') +
                  '<details><summary>Individual spacing</summary>' +
                  grid(
                    ...['Left', 'Right', 'Top', 'Bottom'].map((k) =>
                      f('pad' + k, k, ''),
                    ),
                    f('rowGap', 'Rows', ''),
                    f('columnGap', 'Cols', ''),
                  ) +
                  '</details>'
                : '') +
              flag('clip', 'Clip content') +
              (n.type === 'component'
                ? flag('responsive', 'Reflow instances')
                : '') +
              (n.type === 'component'
                ? '<button id="instance">Insert instance</button>'
                : ''),
          )
        : '') +
      panel(
        'Appearance',
        f('opacity', 'Opacity', 1) +
          '<label>Fill</label>' +
          paint('fill') +
          '<label>Stroke</label>' +
          paint('stroke') +
          f('strokeWidth', 'Width', 1) +
          '<datalist id="tokens">' +
          Object.keys(doc.tokens || {})
            .map((k) => '<option value="$' + esc(k) + '">')
            .join('') +
          '</datalist>',
      ) +
      (n.type === 'image'
        ? panel(
            'Crop and focal point',
            grid(f('focalX', 'X', 0.5), f('focalY', 'Y', 0.5)) +
              f('cropZoom', 'Zoom', 1) +
              '<small>X and Y from 0 to 1 · Zoom from 1 to 32</small><select id="sharedAsset" aria-label="Shared image"><option value="">Shared images</option>' +
              Object.keys(doc.assets || {})
                .map(
                  (k) =>
                    '<option ' +
                    (k === n.asset ? 'selected' : '') +
                    '>' +
                    esc(k) +
                    '</option>',
                )
                .join('') +
              '</select>',
          )
        : '') +
      (n.type === 'frame'
        ? panel(
            'Comments',
            (doc.comments || [])
              .filter((c) => c.frame === n.id)
              .map(
                (c) =>
                  '<button class="issue" data-comment="' +
                  c.id +
                  '">' +
                  (c.resolved ? '✓ ' : '') +
                  esc(c.text) +
                  '</button>',
              )
              .join('') + '<button id="commentHere">Pin a comment · C</button>',
          )
        : '') +
      panel(
        'Appearance',
        pickList('blendMode', 'Blend', E.blendModes) +
          '<details><summary>Shape & paints</summary>' +
          (['frame', 'component', 'group', 'rect', 'image'].includes(n.type)
            ? '<label>Corner radii · TL TR BR BL</label>' +
              area('corners', JSON.stringify(n.corners || null), 1)
            : '') +
          '<label>Stroke dashes</label>' +
          area('strokeDash', JSON.stringify(n.strokeDash || []), 1) +
          (['frame', 'component', 'group', 'rect', 'ellipse'].includes(n.type)
            ? '<label>Fill layers · bottom to top</label>' +
              area('fills', JSON.stringify(n.fills || []), 2)
            : '') +
          '<label>Clip to sibling shape</label><select id="clipMask" aria-label="Clip to sibling shape"><option value="">None</option>' +
          kids(n.parent)
            .filter(
              (v) =>
                v.id !== n.id &&
                !v.maskId &&
                ['rect', 'ellipse', 'path'].includes(v.type),
            )
            .map(
              (v) =>
                '<option value="' +
                esc(v.id) +
                '" ' +
                (n.maskId === v.id ? 'selected' : '') +
                '>' +
                esc(v.name || v.id) +
                '</option>',
            )
            .join('') +
          '</select></details>',
      ) +
      effectsPanel(n, f, grid) +
      bindPanel(n) +
      panel(
        'Parent',
        '<select id="parent">' +
          doc.nodes
            .filter(
              (p) =>
                ['frame', 'group', 'component', 'page'].includes(p.type) &&
                p.id !== n.id,
            )
            .map(
              (p) =>
                '<option value="' +
                p.id +
                '" ' +
                (p.id === n.parent ? 'selected' : '') +
                '>' +
                esc(p.name) +
                '</option>',
            )
            .join('') +
          '</select><small>' +
          esc(n.id) +
          '</small>',
      )
    if ($('#styleRange'))
      $('#styleRange').onclick = () => {
        const field = $('[data-key=text]'),
          from = field.selectionStart,
          to = field.selectionEnd
        if (from === to)
          return notify('Select text in the Typography field first.')
        const weight = Number(
          prompt('Weight for selected text · 100–900', '700'),
        )
        if (weight >= 100 && weight <= 900)
          apply([
            set(n.id, { runs: [...(n.runs || []), { from, to, weight }] }),
          ])
      }
    all('[data-rule]').forEach(
      (b) =>
        (b.onclick = () =>
          apply([
            set(n.id, {
              breakpoints: n.breakpoints.filter(
                (_, i) => i !== +b.dataset.rule,
              ),
            }),
          ])),
    )
    if ($('#addRule')) {
      $('#ruleType').onchange = (e) => {
        $('#ruleValue').hidden = !['size', 'pad', 'columns'].includes(
          e.target.value,
        )
        $('#ruleValue').value = e.target.value === 'columns' ? 2 : 16
      }
      $('#addRule').onclick = () => {
        const key = $('#ruleType').value,
          maxWidth = $('#ruleWidth').valueAsNumber
        const rule =
          key === 'hidden'
            ? { hidden: true }
            : key === 'fill'
              ? { widthMode: 'fill' }
              : ['row', 'column', 'grid'].includes(key)
                ? { layout: key }
                : { [key]: $('#ruleValue').valueAsNumber }
        apply([
          set(n.id, {
            breakpoints: [...(n.breakpoints || []), { maxWidth, set: rule }],
          }),
        ])
      }
    }
    if ($('#detach')) {
      $('#goMain').onclick = () => jump(n.variants?.[n.variant] || n.ref)
      $('#resetInstance').onclick = () =>
        apply([set(n.id, { overrides: {}, swaps: {} })])
      $('#detach').onclick = () => apply([{ op: 'detach', id: n.id }])
    }
    if ($('#editPath')) $('#editPath').onclick = () => editVector(n)
    $('#clipMask').onchange = (e) =>
      apply([set(n.id, { maskId: e.target.value || null })])
    wireEffects(n)
    if ($('#commentHere')) $('#commentHere').onclick = () => pick('comment')
    all('[data-key]').forEach(
      (b) =>
        (b.onchange = () => {
          try {
            const k = b.dataset.key
            apply([
              set(n.id, {
                [k]: [
                  'corners',
                  'fills',
                  'strokeDash',
                  'overrides',
                  'breakpoints',
                  'runs',
                  'variants',
                  'swaps',
                ].includes(k)
                  ? JSON.parse(b.value)
                  : b.type === 'checkbox'
                    ? b.checked
                    : b.type === 'number'
                      ? b.value === ''
                        ? null
                        : +b.value
                      : b.value,
                ...(k === 'w' && n.widthMode ? { widthMode: 'fixed' } : {}),
                ...(k === 'h' && n.heightMode ? { heightMode: 'fixed' } : {}),
              }),
            ])
          } catch {
            notify('Check the JSON syntax.')
          }
        }),
    )
    $('#parent').onchange = (e) =>
      apply([set(n.id, { parent: e.target.value })])
    if ($('#instance')) $('#instance').onclick = () => instance(n.id)
    if ($('#master')) $('#master').onclick = () => jump(n.ref)
    $('#up').onclick = () => order(1)
    $('#down').onclick = () => order(-1)
    $('#copy').onclick = () => duplicate()
    $('#delete').onclick = remove
  }
  $('#properties').scrollTop = scroll
}
function roots() {
  return ids.map(get).filter((n) => {
    let p = n
    while (p.parent) {
      if (ids.includes(p.parent)) return false
      p = get(p.parent)
    }
    return !n.locked
  })
}
function remove() {
  if (!roots().length) return
  apply(
    roots().map((n) => ({ op: 'remove', id: n.id })),
    [],
  )
}
function order(offset) {
  let n = node()
  apply([
    {
      op: 'order',
      id: n.id,
      index: Math.max(0, kids(n.parent).indexOf(n) + offset),
    },
  ])
}
function copy() {
  let source = roots(),
    set = new Set(source.map((n) => n.id))
  for (const id of set) kids(id).forEach((c) => set.add(c.id))
  return {
    source: source.map((n) => n.id),
    nodes: structuredClone(doc.nodes.filter((n) => set.has(n.id))),
    page,
  }
}
function duplicate(c = copy()) {
  if (!c?.source.length) return
  const keys = new Map(c.nodes.map((n) => [n.id, uid()]))
  apply(
    c.nodes.map((n) => ({
      op: 'add',
      node: {
        ...n,
        id: keys.get(n.id),
        parent: keys.get(n.parent) || (c.page !== page ? page : n.parent),
        x:
          n.x +
          (c.source.includes(n.id) ? (n.type === 'frame' ? n.w + 48 : 16) : 0),
        y: n.y + (c.source.includes(n.id) && n.type !== 'frame' ? 16 : 0),
        maskId: keys.get(n.maskId) || (c.page === page ? n.maskId : undefined),
        interactions: E.remapActions(n.interactions, keys),
        link: keys.get(n.link) || n.link,
        afterLink: keys.get(n.afterLink) || n.afterLink,
        elseLink: keys.get(n.elseLink) || n.elseLink,
        ref: keys.get(n.ref) || n.ref,
      },
    })),
    c.source.map((k) => keys.get(k)),
  )
}
function bounds(ns) {
  const x = Math.min(...ns.map((n) => n.x)),
    y = Math.min(...ns.map((n) => n.y))
  return {
    x,
    y,
    w: Math.max(...ns.map((n) => n.x + n.w)) - x,
    h: Math.max(...ns.map((n) => n.y + n.h)) - y,
  }
}
function group(type, auto = false) {
  const ns = roots().map((n) => layout.map.get(n.id))
  if (!ns.length || ns.some((n) => n.parent !== ns[0].parent))
    return notify('Select unlocked siblings to group.')
  const box = bounds(ns),
    id = uid()
  apply(
    [
      {
        op: 'add',
        node: {
          id,
          type,
          parent: ns[0].parent,
          name: auto ? 'Stack' : type === 'group' ? 'Group' : 'Component',
          ...(auto
            ? {
                layout: box.w >= box.h ? 'row' : 'column',
                widthMode: 'hug',
                heightMode: 'hug',
                gap: 12,
              }
            : {}),
          ...box,
        },
      },
      ...ns.map((n) =>
        set(n.id, { parent: id, x: n.x - box.x, y: n.y - box.y }),
      ),
    ],
    [id],
  )
}
function distribute(axis) {
  const size = axis === 'x' ? 'w' : 'h',
    ns = roots()
      .map((n) => layout.map.get(n.id))
      .sort((a, b) => a[axis] - b[axis])
  if (
    ns.length < 3 ||
    ns.some(
      (n) =>
        n.parent !== ns[0].parent ||
        (!n.absolute &&
          ['row', 'column', 'grid'].includes(get(n.parent).layout)),
    )
  )
    return notify('Choose three free layers under one parent.')
  const total = ns.at(-1)[axis] + ns.at(-1)[size] - ns[0][axis],
    gap = (total - ns.reduce((v, n) => v + n[size], 0)) / (ns.length - 1)
  let pos = ns[0][axis] + ns[0][size] + gap
  apply(
    ns.slice(1, -1).map((n) => {
      const prop = set(n.id, { [axis]: pos })
      pos += n[size] + gap
      return prop
    }),
  )
}
function snapTargets(nodes) {
  if (!nodes.length) return
  const p = get(nodes[0].parent),
    flow = ['row', 'column', 'grid'].includes(p.layout)
  if (nodes.some((n) => n.parent !== p.id || (flow && !n.absolute))) return
  const selected = new Set(nodes.map((n) => n.id))
  const siblings = kids(p.id)
    .filter((n) => !selected.has(n.id))
    .map((n) => layout.map.get(n.id))
    .filter((n) => n.ax != null && !n.hidden)
  const parent = layout.map.get(p.id)
  if (parent.ax != null) siblings.push(parent)
  const moving = nodes.map((n) => layout.map.get(n.id))
  return ['ax', 'ay'].map((k, i) => {
    const size = i ? 'h' : 'w',
      start = Math.min(...moving.map((n) => n[k])),
      end = Math.max(...moving.map((n) => n[k] + n[size]))
    return {
      anchors: [start, (start + end) / 2, end],
      marks: siblings.flatMap((n) => [
        n[k],
        n[k] + n[size] / 2,
        n[k] + n[size],
      ]),
    }
  })
}
function snapMove(d, dx, dy, alt) {
  const ruler = $('#ruler')
  ruler.replaceChildren()
  if (!d.snap || alt) return [dx, dy]
  ruler.style.cssText =
    'position:absolute;inset:0;pointer-events:none;overflow:hidden'
  return [dx, dy].map((delta, i) => {
    const axis = d.snap[i]
    let best = 4 / zoom,
      point,
      value = delta
    for (const a of axis.anchors)
      for (const m of axis.marks) {
        const distance = Math.abs(m - a - delta)
        if (distance < best) {
          best = distance
          point = m
          value = m - a
        }
      }
    if (point != null) {
      const line = document.createElement('div')
      line.style.cssText =
        'position:absolute;background:#ec4173;' +
        (i
          ? 'left:0;right:0;height:1px;top:'
          : 'top:0;bottom:0;width:1px;left:') +
        Math.round((i ? oy : ox) + point * zoom) +
        'px'
      ruler.append(line)
    }
    return value
  })
}
function findLayer() {
  modal(
    'Find a layer',
    '<input id="layerQuery" type="search" aria-label="Layer search" placeholder="Name, text, type or layer ID"><div id="layerHits"></div>',
  )
  const input = $('#layerQuery')
  input.oninput = () => {
    const q = input.value.toLowerCase().trim()
    const hits = doc.nodes
      .filter(
        (n) =>
          n.type !== 'page' &&
          [n.name, n.text, n.type, n.id].some((v) =>
            String(v || '')
              .toLowerCase()
              .includes(q),
          ),
      )
      .slice(0, 100)
    $('#layerHits').innerHTML =
      hits
        .map(
          (n) =>
            '<button class="devItem" data-hit="' +
            esc(n.id) +
            '"><span>' +
            esc(n.name || n.id) +
            '</span><small>' +
            esc(get(n.parent)?.name) +
            ' / ' +
            esc(n.type) +
            '</small></button>',
        )
        .join('') || '<p>No matching layers.</p>'
    all('[data-hit]').forEach(
      (el) =>
        (el.onclick = () => {
          dlg.close()
          jump(el.dataset.hit)
        }),
    )
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') $('#layerHits button')?.click()
  }
  input.oninput()
  input.focus()
}
function align(i) {
  const ns = roots().map((n) => layout.map.get(n.id)),
    b = bounds(ns),
    k = i < 3 ? 'x' : 'y',
    m = i < 3 ? 'w' : 'h'
  if (ns.some((n) => n.parent !== ns[0].parent))
    return notify('Align layers with a shared parent.')
  apply(ns.map((n) => set(n.id, { [k]: b[k] + ((b[m] - n[m]) * (i % 3)) / 2 })))
}
function center() {
  return {
    x: Math.round((ws.clientWidth / 2 - ox) / zoom),
    y: Math.round((ws.clientHeight / 2 - oy) / zoom),
  }
}
function insert(type, props) {
  const id = uid()
  apply(
    [
      {
        op: 'add',
        node: {
          id,
          type,
          name: type[0].toUpperCase() + type.slice(1),
          parent: page,
          ...props,
        },
      },
    ],
    [id],
  )
}
function instance(id) {
  const n = get(id),
    p = center()
  insert('instance', {
    ref: id,
    x: p.x - n.w / 2,
    y: p.y - n.h / 2,
    w: n.w,
    h: n.h,
    name: n.name,
  })
}
const tools = [
  ['select', 'MousePointer2', 'Move · V'],
  ['hand', 'Hand', 'Pan · H'],
  ['frame', 'Frame', 'Frame · F'],
  ['rect', 'Square', 'Rectangle · R'],
  ['ellipse', 'Circle', 'Ellipse · O'],
  ['path', 'PenTool', 'Draw vector · P'],
  ['text', 'Type', 'Text · T'],
  ['image', 'Image', 'Place image'],
  ['component', 'Component', 'Make component'],
  ['html', 'CodeXml', 'Embed HTML'],
  ['comment', 'Pencil', 'Pin a comment · C'],
]
$('#toolbar').innerHTML = tools
  .map(
    ([k, i, t], j) =>
      ([2, 8].includes(j) ? '<em></em>' : '') +
      btn(i, t, 'data-tool="' + k + '"'),
  )
  .join('')
function pick(t) {
  if (t === 'component') return group('component')
  if (t === 'image' || t === 'html') return file(t)
  tool = t
  ws.style.cursor =
    t === 'hand' ? 'grab' : t === 'select' ? 'default' : 'crosshair'
  all('[data-tool]').forEach((b) =>
    b.classList.toggle('active', b.dataset.tool === t),
  )
}
all('[data-tool]').forEach((b) => (b.onclick = () => pick(b.dataset.tool)))
pick('select')
function point(e) {
  const r = ws.getBoundingClientRect()
  return {
    x: Math.round((e.clientX - r.left - ox) / zoom),
    y: Math.round((e.clientY - r.top - oy) / zoom),
  }
}
function containerAt(p) {
  return [...layout.d.nodes]
    .reverse()
    .find(
      (n) =>
        ['frame', 'group', 'component'].includes(n.type) &&
        n.ax != null &&
        p.x >= n.ax &&
        p.x <= n.ax + n.w &&
        p.y >= n.ay &&
        p.y <= n.ay + n.h &&
        onPage(n),
    )
}
function onPage(n) {
  while (n.parent) n = get(n.parent)
  return n.id === page
}
ws.onpointerdown = (e) => {
  if (e.target.closest('button,#toolbar,#zoom') || e.button === 2 || busy)
    return
  e.preventDefault()
  ws.setPointerCapture(e.pointerId)
  const p = point(e),
    id = e.target.closest('[data-id]')?.dataset.id,
    handle = e.target.dataset.resize
  if (tool === 'comment' && !space) return pinNote(p)
  drag = { p, cx: e.clientX, cy: e.clientY, ox, oy }
  if (tool === 'hand' || space || e.button === 1) {
    drag.pan = true
    return
  }
  if (tool !== 'select') {
    const parent = tool === 'frame' ? null : containerAt(p)
    drag.draw = tool
    drag.points = [p]
    drag.parent = parent
    return
  }
  if (!handle) {
    if (!id) {
      select()
      drag.box = true
      return
    }
    if (!ids.includes(id) || e.shiftKey) select(id, e.shiftKey)
    if (get(page).locked || document.body.dataset.role === 'viewer') {
      drag = null
      return
    }
    if (!ids.includes(id)) {
      drag = null
      return
    }
  }
  drag.handle = handle
  drag.nodes = roots().map((n) => ({ ...n }))
  if (!handle) drag.snap = snapTargets(drag.nodes)
  if (handle) {
    drag.base = new Map(drag.nodes.map((n) => [n.id, n]))
    drag.sizes = new Map(drag.nodes.map((n) => [n.id, layout.map.get(n.id)]))
  }
}
function rubber(a, b) {
  $('#ruler').style.cssText =
    'position:absolute;pointer-events:none;border:1px solid #217dff;background:#217dff12;left:' +
    (ox + Math.min(a.x, b.x) * zoom) +
    'px;top:' +
    (oy + Math.min(a.y, b.y) * zoom) +
    'px;width:' +
    Math.abs(a.x - b.x) * zoom +
    'px;height:' +
    Math.abs(a.y - b.y) * zoom +
    'px'
}
ws.onpointermove = (e) => {
  if (!drag) return
  let d = drag,
    b = point(e),
    dx = b.x - d.p.x,
    dy = b.y - d.p.y
  if (d.pan) {
    ox = d.ox + e.clientX - d.cx
    oy = d.oy + e.clientY - d.cy
    return transform()
  }
  if (d.box || d.draw) {
    if (d.draw === 'path') {
      d.points.push(b)
      $('#ruler').style.cssText =
        'position:absolute;inset:0;pointer-events:none'
      $('#ruler').innerHTML =
        '<svg width="100%" height="100%"><polyline fill="none" stroke="#207bff" stroke-width="2" points="' +
        d.points
          .map((v) => [ox + v.x * zoom, oy + v.y * zoom].join(','))
          .join(' ') +
        '"/></svg>'
    } else rubber(d.p, b)
    return
  }
  if (!dx && !dy && !d.ops) return
  if (!d.handle) [dx, dy] = snapMove(d, dx, dy, e.altKey)
  d.ops = d.nodes.map((n) => {
    const k = d.handle
    let props = { x: n.x + dx, y: n.y + dy }
    if (k) {
      const start = d.sizes.get(n.id)
      const w = Math.max(1, start.w + (k[0] === '1' ? dx : -dx)),
        h = Math.max(1, start.h + (k[1] === '1' ? dy : -dy))
      props = {
        ...(dx ? { w, ...(n.widthMode ? { widthMode: 'fixed' } : {}) } : {}),
        ...(dy ? { h, ...(n.heightMode ? { heightMode: 'fixed' } : {}) } : {}),
        x: n.x + (k[0] === '0' ? start.w - w : 0),
        y: n.y + (k[1] === '0' ? start.h - h : 0),
      }
      Object.assign(get(n.id), n)
    }
    Object.assign(get(n.id), props)
    return set(n.id, props)
  })
  if (!d.dirty) {
    d.dirty = new Set()
    for (let n of d.nodes) {
      while (n.parent !== page && get(n.parent)) n = get(n.parent)
      if (n.type === 'component') {
        d.dirty = null
        break
      }
      d.dirty.add(n.id)
    }
  }
  if (!d.raf)
    d.raf = requestAnimationFrame(() => {
      d.raf = 0
      if (drag === d) render(d.dirty)
    })
}
ws.onpointerup = (e) => {
  const d = drag
  if (!d) return
  drag = null
  if (d.raf) {
    cancelAnimationFrame(d.raf)
    render(d.dirty)
  }
  $('#ruler').removeAttribute('style')
  $('#ruler').replaceChildren()
  const a = d.p,
    b = point(e),
    x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y),
    w = Math.abs(a.x - b.x),
    h = Math.abs(a.y - b.y)
  if (d.box) {
    ids = kids(page)
      .filter(
        (n) =>
          !n.hidden &&
          n.x >= x &&
          n.y >= y &&
          n.x + n.w <= x + w &&
          n.y + n.h <= y + h,
      )
      .map((n) => n.id)
    refresh()
  } else if (d.draw) {
    const t = d.draw,
      p = d.parent,
      props = {
        x: x - (p?.ax || 0),
        y: y - (p?.ay || 0),
        w: w || 120,
        h: h || 100,
        parent: p?.id || page,
        fill: '#c5c8d1',
      }
    if (t === 'frame')
      Object.assign(props, {
        w: w || 390,
        h: h || 844,
        clip: true,
        fill: '#ffffff',
      })
    if (t === 'text')
      Object.assign(props, {
        text: 'Text',
        size: 20,
        fill: '#202124',
        w: w || 180,
        h: h || 32,
      })
    if (t === 'path') {
      const ps = d.points,
        bb = bounds(ps.map((q) => ({ ...q, w: 1, h: 1 })))
      Object.assign(props, {
        ...bb,
        x: bb.x - (p?.ax || 0),
        y: bb.y - (p?.ay || 0),
        stroke: '#202124',
        fill: 'none',
        strokeWidth: 2,
        path:
          ps.length < 2
            ? 'M0 24L24 0'
            : 'M' + ps.map((q) => q.x + ' ' + q.y).join(' L'),
        viewBox: [bb.x, bb.y, bb.w, bb.h].join(' '),
      })
      if (ps.length < 2)
        Object.assign(props, { viewBox: '0 0 24 24', w: 100, h: 100 })
    }
    insert(t, props)
    pick('select')
  } else if (d.ops) {
    d.nodes.forEach((n) => Object.assign(get(n.id), n))
    apply(d.ops)
  }
}
ws.onpointercancel = () => {
  const d = drag
  if (!d) return
  drag?.nodes?.forEach((n) => Object.assign(get(n.id), n))
  drag = null
  if (d.raf) {
    cancelAnimationFrame(d.raf)
    render(d.dirty)
  }
  $('#ruler').removeAttribute('style')
  $('#ruler').replaceChildren()
  refresh()
}
ws.ondblclick = (e) => {
  const n = get(e.target.closest('[data-id]')?.dataset.id)
  if (n?.type === 'text') {
    select(n.id)
    tab = 0
    inspector()
    $('[data-key=text]').select()
  }
}
ws.onwheel = (e) => {
  e.preventDefault()
  const r = ws.getBoundingClientRect()
  if (e.ctrlKey || e.metaKey)
    scaleBy(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
  else {
    ox -= e.deltaX
    oy -= e.deltaY
    transform()
  }
}
$('#zoom button').onclick = () => scaleBy(0.8)
$('#zoom button:last-child').onclick = () => scaleBy(1.25)
$('#scale').onclick = () => fit()
all('nav button').forEach(
  (b, i) =>
    (b.onclick = () => {
      tab = i
      inspector()
      $('#properties').scrollTop = 0
    }),
)
$('#undo').onclick = () => change({ action: 'undo' })
$('#redo').onclick = () => change({ action: 'redo' })
for (const [b, a] of [
  ['left', 'tree'],
  ['right', 'properties'],
])
  $('#' + b).onclick = () => {
    if (a === 'tree' && !$('#library').hidden) return toggleLibrary(false)
    $('#' + a).hidden = !$('#' + a).hidden
    fit()
  }
if (innerWidth < 901) $('#tree').hidden = $('#properties').hidden = true
let stopPlay
function modal(title, html, player = false) {
  stopPlay?.()
  dlg.classList.toggle('player', player)
  $('dialog strong').textContent = title
  $('#dialogbody').innerHTML = html
  if (!dlg.open) dlg.showModal()
}
$('#close').onclick = () => dlg.close()
dlg.onclose = () => {
  if (!dlg.open) {
    stopPlay?.()
    dlg.classList.remove('referenceView', 'player', 'comparisonView')
    $('#dialogbody').replaceChildren()
  }
}
function menu(title, rows) {
  modal(
    title,
    rows
      .map(
        ([i, t], j) =>
          '<button data-action="' + j + '">' + ic(i) + esc(t) + '</button>',
      )
      .join(''),
  )
  all('[data-action]').forEach(
    (b, i) =>
      (b.onclick = () => {
        dlg.close()
        setTimeout(rows[i][2], 0)
      }),
  )
}
function target() {
  let n = node()
  while (n && n.parent !== page) n = get(n.parent)
  return n || kids(page).find((n) => !n.hidden)
}
$('#play').onclick = () => play()
function save(name, data, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    data instanceof Blob ? data : new Blob([data], { type }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
async function artwork(png) {
  const n = node() || target()
  if (!n) return notify('Select a layer.')
  const s = await (await studioFetch('/svg?id=' + n.id)).text()
  if (!png) return save(n.id + '.svg', s, 'image/svg+xml')
  const c = document.createElement('canvas')
  c.width = Math.ceil(layout.map.get(n.id).w * 2)
  c.height = Math.ceil(layout.map.get(n.id).h * 2)
  const img = new Image()
  img.src = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }))
  try {
    await img.decode()
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    c.toBlob((b) => save(n.id + '.png', b))
  } catch {
    notify('PNG unavailable. Export SVG or use the HTML Lab.')
  } finally {
    URL.revokeObjectURL(img.src)
  }
}
$('#kits').onclick = () => systems()
$('#export').onclick = () =>
  menu('Export', [
    ['Image', 'PNG · 2×', () => artwork(true)],
    ['PenTool', 'SVG · Editable vector', () => artwork(false)],
    [
      'FileJson',
      'Design only · JSON',
      () =>
        save(
          'design.json',
          JSON.stringify(E.exportDesign(doc), null, 2),
          'application/json',
        ),
    ],
    ['CodeXml', 'HTML + CSS', exportHTML],
    [
      'ClipboardCheck',
      'Review report',
      () =>
        save(
          'review.json',
          JSON.stringify(E.review(doc), null, 2),
          'application/json',
        ),
    ],
  ])
async function versionHistory() {
  modal(
    'Version history',
    `<section id="versions">
    <div class="row between"><b id="currentRevision">Current project</b><button class="primary" id="checkpoint">Save version</button></div>
    <p>Saved versions include the design and all references. Restoring creates a new revision and keeps the current one.</p>
    <button id="fullBackup">${ic('Download')}Download full project</button>
    <p role="status" id="versionStatus"></p>
    <div id="pastVersions"></div></section>`,
  )
  const list = $('#pastVersions'),
    status = $('#versionStatus')
  const label = {
    legacy: 'Original project',
    upgrade: 'Before update',
    replace: 'Before replacement',
    checkpoint: 'Saved version',
    edit: 'Autosave',
  }
  async function show() {
    const result = await studioFetch('/versions')
    const { revision, versions } = await result.json()
    if (!list.isConnected) return
    $('#currentRevision').textContent = 'Current revision · ' + revision
    list.innerHTML =
      versions
        .map(
          (v) => `<div class="row between">
      <div><b>${label[v.kind]} · r${v.revision}</b>
      <small>${esc(new Date(v.at).toLocaleString())} · Forma ${esc(v.version)}</small></div>
      <button data-restore="${esc(v.id)}" aria-label="Restore revision ${v.revision}">Restore</button></div>`,
        )
        .join('') || '<p>Save a version to keep it here.</p>'
    all('[data-restore]').forEach(
      (b, i) =>
        (b.onclick = async () => {
          if (
            !confirm(
              'Restore revision ' +
                versions[i].revision +
                ' for everyone? The current project and reference library will be saved first.',
            )
          )
            return
          const ok = await change({ restore: b.dataset.restore, revision }, [])
          if (ok) {
            dlg.close()
            fit()
            notify('Restored as revision ' + doc.revision)
          }
        }),
    )
    $('#checkpoint').onclick = async () => {
      try {
        const r = await studioFetch('/checkpoint', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision }),
        })
        if (!r.ok) throw Error((await r.json()).error)
        status.textContent = 'Revision ' + revision + ' saved'
        await show()
      } catch (e) {
        status.textContent = e.message
      }
    }
  }
  $('#fullBackup').onclick = async () => {
    try {
      const r = await studioFetch('/doc')
      if (!r.ok) throw Error('Could not read the full project.')
      const saved = await r.json()
      save(
        'r' + saved.revision + '.forma-backup.json',
        JSON.stringify(saved, null, 2),
        'application/json',
      )
    } catch (e) {
      status.textContent = e.message
    }
  }
  try {
    await show()
  } catch (e) {
    status.textContent = e.message
  }
}

function file(t) {
  const f = $('#file')
  f.value = ''
  f.accept = {
    html: '.html,.htm',
    image: 'image/png,image/jpeg,image/webp,image/gif',
    json: '.json',
  }[t]
  f.onchange = async () => {
    const input = f.files[0]
    if (!input) return
    try {
      const p = center(),
        name = input.name
      if (t === 'json') {
        const d = E.validate(JSON.parse(await input.text()))
        if (
          confirm(
            'Replace this design with ' +
              name +
              '?' +
              (doc.references?.length
                ? ' This also replaces the reference library. The current project will be saved in Version history.'
                : ''),
          )
        ) {
          await change({ document: d }, [])
          fit()
        }
      }
      if (t === 'html')
        insert('html', {
          name,
          html: await input.text(),
          x: p.x - 390,
          y: p.y - 300,
          w: 780,
          h: 600,
        })
      if (t === 'image') {
        const reader = new FileReader()
        reader.onload = async () => {
          const img = new Image()
          img.src = reader.result
          await img.decode()
          let w = Math.min(440, img.width),
            h = Math.round((w * img.height) / img.width)
          insert('image', {
            name,
            src: img.src,
            x: p.x - w / 2,
            y: p.y - h / 2,
            w,
            h,
          })
        }
        reader.readAsDataURL(input)
      }
    } catch (e) {
      notify(e.message)
    }
  }
  f.click()
}
$('#brand').onclick = () =>
  menu(
    'Forma Studio',
    [
      [
        'File',
        'New board',
        () =>
          busy
            ? notify('Wait for your change to save.')
            : location.assign(
                '/boards.html?new=board&project=' +
                  encodeURIComponent(boardProject || 'default'),
              ),
      ],
      ['Upload', 'Open design JSON', () => file('json')],
      ['RotateCw', 'Version history', versionHistory],
      ['ExternalLink', 'Import website as layers', importWeb],
      ['Component', 'Design libraries', () => systems()],
      ['LayoutGrid', 'Design references', () => toggleLibrary(true)],
      ['Image', 'Place image', () => file('image')],
      ['CodeXml', 'Embed HTML harness', () => file('html')],
      ['ExternalLink', 'Open HTML Lab', openLab],
      [
        'BookOpen',
        'Keyboard shortcuts',
        () =>
          modal(
            'Keyboard shortcuts',
            '<pre>V   Move     H   Hand     F   Frame\nR   Rectangle     O   Ellipse     T   Text     P   Draw     C   Comment\nSpace + drag   Pan     Pinch or Ctrl + wheel   Zoom\nShift + 1   Fit     Shift + 2   Zoom to selection\nShift + click   Multi-select     Tab   Toggle panels\n⌘ / Ctrl + G   Group     ⌘ / Ctrl + D   Duplicate\n⌘ / Ctrl + Z   Undo     Add Shift to redo\n⌘ / Ctrl + F   Find a layer     Alt + drag   Ignore snapping\nArrow keys   Nudge     Hold Shift for 10 px</pre>',
          ),
      ],
    ].filter(([icon, title]) => {
      if (!document.body.dataset.role) return true
      if (
        icon === 'CodeXml' ||
        title === 'Open HTML Lab' ||
        title === 'New board'
      )
        return false
      return (
        document.body.dataset.role !== 'viewer' ||
        [
          'Design libraries',
          'Design references',
          'Keyboard shortcuts',
        ].includes(title)
      )
    }),
  )
const cursorId = crypto.randomUUID()
let sessionCursor,
  peers = [],
  position,
  lastSent = 0,
  sending = false
function drawPeers() {
  let layer = $('#peers')
  if (!layer) {
    layer = document.createElement('div')
    layer.id = 'peers'
    ws.append(layer)
  }
  layer.innerHTML = peers
    .filter((peer) => peer.page === page)
    .map((peer) => {
      const color =
        'hsl(' + (parseInt(peer.id.slice(0, 4), 16) % 360) + ' 67% 43%)'
      const outlines = peer.selection
        .map((k) => layout.map.get(k))
        .filter((n) => n?.ax != null)
        .map(
          (n) =>
            '<i style="left:' +
            (ox + n.ax * zoom) +
            'px;top:' +
            (oy + n.ay * zoom) +
            'px;width:' +
            n.w * zoom +
            'px;height:' +
            n.h * zoom +
            'px;border:1px solid ' +
            color +
            '"></i>',
        )
        .join('')
      return (
        outlines +
        '<b style="left:' +
        (ox + peer.x * zoom) +
        'px;top:' +
        (oy + peer.y * zoom) +
        'px;background:' +
        color +
        '"><svg width="16" height="20" viewBox="0 0 16 20"><path d="M1 1L14 12L8 13L4 18Z" stroke="white" fill="' +
        color +
        '"/></svg>' +
        esc(peer.name) +
        '</b>'
      )
    })
    .join('')
}
async function shareCursor() {
  if (
    !doc ||
    !position ||
    document.hidden ||
    sending ||
    Date.now() - lastSent < 95 ||
    dlg.open
  )
    return
  sending = true
  lastSent = Date.now()
  try {
    const res = await studioFetch('/team', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forma-Cursor': cursorId,
      },
      body: JSON.stringify({
        action: 'cursor',
        page,
        ...position,
        selection: ids.slice(0, 25),
      }),
    })
    if (res.ok) {
      const result = await res.json()
      sessionCursor = result.self
      peers = result.cursors
      drawPeers()
    }
  } catch {
  } finally {
    sending = false
  }
}
ws.addEventListener('pointermove', (e) => {
  position = point(e)
  shareCursor()
})
ws.addEventListener('pointerleave', () => {
  position = null
})
setInterval(shareCursor, 850)
let teamState
function paintAgents() {
  if (!teamState) return
  const { agents, claims, recent, capturing, queued } = teamState
  $('#agent span').textContent = agents.length
    ? 'Agents · ' + agents.length
    : 'Agents'
  for (const caption of all('.caption')) {
    const claim = claims.find((c) => c.frame === caption.dataset.id)
    const badge = caption.querySelector('.claim')
    if (!claim) {
      badge?.remove()
      continue
    }
    if (
      badge?.textContent === claim.name &&
      badge.dataset.expires === claim.expiresAt
    )
      continue
    const el = badge || document.createElement('span')
    el.className = 'claim'
    el.dataset.expires = claim.expiresAt
    el.textContent = claim.name
    el.title =
      'Reserved until ' + new Date(claim.expiresAt).toLocaleTimeString()
    caption.append(el)
  }
  const activity = $('#teamStatus')
  if (!activity) return
  const frameLabel = (k) => get(k)?.name || k
  activity.innerHTML =
    '<div class="row between"><b>Connected agents</b><small>Revision ' +
    teamState.revision +
    '</small></div>' +
    (agents.length
      ? agents
          .map((a) => {
            const frames = claims
              .filter((c) => c.owner === a.id)
              .map(
                (c) =>
                  esc(frameLabel(c.frame)) +
                  ' until ' +
                  new Date(c.expiresAt).toLocaleTimeString(),
              )
              .join(', ')
            return (
              '<div class="member"><b>' +
              esc(a.name) +
              '</b> <small>· ' +
              esc(a.id.slice(0, 6)) +
              '</small><div>' +
              esc(a.task || 'Available') +
              '</div>' +
              (frames ? '<small>Reserved · ' + frames + '</small>' : '') +
              '</div>'
            )
          })
          .join('')
      : '<p>No active MCP sessions. A connected agent can reserve a frame with the collaborate tool.</p>') +
    (capturing
      ? '<p>Website captures · ' +
        capturing +
        ' running, ' +
        queued +
        ' queued</p>'
      : '') +
    (recent.length
      ? '<b>Recent changes</b>' +
        recent
          .slice(0, 6)
          .map(
            (c) =>
              '<div class="teamEdit"><small>v' +
              c.revision +
              ' · ' +
              esc(c.by) +
              (c.merged ? ' · merged' : '') +
              '</small><div>' +
              esc(c.action) +
              ' ' +
              esc(
                c.targets
                  .map((k) => frameLabel(k.replace(/^node:/, '')))
                  .join(', '),
              ) +
              '</div></div>',
          )
          .join('')
      : '')
}
async function pollAgents() {
  try {
    const r = await studioFetch('/team')
    if (!r.ok) return
    teamState = await r.json()
    if (!position) {
      peers = (teamState.cursors || []).filter(
        (c) => c.id !== cursorId && c.id !== sessionCursor,
      )
      drawPeers()
    }
    paintAgents()
  } catch {}
}
$('#agent').onclick = () => {
  modal(
    'Agents',
    '<section id="teamStatus"></section><details class="agentSetup"><summary>Connect an agent and load skills</summary><p>Run <code>node studio.cjs config</code> in the Forma directory. Use the printed command and arguments with an MCP client over stdio. Start one connection per agent.</p><p>Choose a built-in prompt or pass its topic to the guide tool.</p><pre>node studio.cjs guide team\nnode studio.cjs guide library\nnode studio.cjs guide references\nnode studio.cjs guide design\nnode studio.cjs guide review</pre><p><a href="/coach.md" target="_blank">Design playbook</a> · <a href="/schema.md" target="_blank">Layer schema</a></p></details>',
  )
  if (!teamState?.agents.length) $('.agentSetup').open = true
  paintAgents()
  pollAgents()
}
pollAgents()
setInterval(pollAgents, 2200)
window.onkeydown = (e) => {
  if (dlg.open || e.target.matches('input,select,textarea') || !doc) return
  const k = e.key.toLowerCase(),
    cmd = e.metaKey || e.ctrlKey
  if (!cmd && e.shiftKey && k === 'a') {
    e.preventDefault()
    return group('group', true)
  }
  if (cmd && k === 'v') return
  if (cmd) {
    const action = {
      z: () => $(e.shiftKey ? '#redo' : '#undo').click(),
      d: () => duplicate(),
      f: findLayer,
      c: () => (clipboard = copy()),

      g: () => group('group'),
      a: () => {
        ids = kids(page).map((n) => n.id)
        refresh()
      },
      s: () => $('#export').click(),
    }[k]
    if (action) {
      e.preventDefault()
      action()
    }
    return
  }
  if (e.code === 'Space') {
    space = true
    e.preventDefault()
  }
  if (k === 'escape') {
    pick('select')
    select()
  }
  if (k === 'tab') {
    e.preventDefault()
    const side = $('#library').hidden ? $('#tree') : $('#library')
    side.hidden = $('#properties').hidden = !side.hidden
    $('#refs').setAttribute('aria-expanded', String(!$('#library').hidden))
    fit()
  }
  if (k === 'backspace' || k === 'delete') {
    e.preventDefault()
    remove()
  }
  if (e.shiftKey && e.code === 'Digit1') fit()
  if (e.shiftKey && e.code === 'Digit2' && ids.length)
    fit(ids.map((i) => layout.map.get(i)))
  const toolKey = {
    c: 'comment',
    v: 'select',
    h: 'hand',
    r: 'rect',
    f: 'frame',
    o: 'ellipse',
    p: 'path',
    t: 'text',
  }[k]
  if (toolKey) pick(toolKey)
  if (k.startsWith('arrow') && ids.length) {
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    apply(
      roots().map((n) =>
        set(n.id, {
          x: n.x + (k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0),
          y: n.y + (k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0),
        }),
      ),
    )
  }
}
window.onkeyup = (e) => {
  if (e.code === 'Space') space = false
}
window.onresize = () => doc && fit()
setupLibrary()
async function syncCanvas() {
  let delay = 1000
  try {
    await load()
    if (
      doc &&
      !busy &&
      !drag &&
      !document.hidden &&
      !dlg.open &&
      !document.activeElement.matches('input,textarea,select')
    ) {
      const r = await studioFetch('/changes?since=' + doc.revision, {
        signal: AbortSignal.timeout(22000),
      })
      if (r.status === 204) delay = 0
    } else if (doc) delay = 300
  } catch {}
  setTimeout(syncCanvas, delay)
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load()
})
syncCanvas()
