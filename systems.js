// Shared editor actions use the same revision-checked endpoints as agents.
async function postStudio(route, body) {
  const r = await studioFetch('/' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await r.json()
  if (!r.ok) throw Error(result.error)
  return result
}
async function readUpdated() {
  doc = await compactDoc('/doc?compact')
  refresh()
}
async function exportHTML() {
  try {
    const id = (node() || target())?.id
    const { html } = await postStudio('export-html', { id })
    save(id + '.html', html, 'text/html')
  } catch (e) {
    notify(e.message)
  }
}
function importWeb() {
  modal(
    'Import website as layers',
    `<form id="importWebsite">
 <label>Public URL<input aria-label="URL" type="url" placeholder="https://example.com" name="url" required></label>
 <label>Viewport<select name="viewport"><option value="desktop">Desktop · 1440 × 900</option><option value="mobile">Mobile · 390 × 844</option></select></label>
 <p>Rebuild the first screen on the current page as editable text, shapes and image crops. Expect differences in fonts, effects and complex layouts. Only import content you can reuse.</p>
 <div role="status"></div><button class="primary">Import layers</button></form>`,
  )
  const f = $('#importWebsite')
  f.onsubmit = async (e) => {
    e.preventDefault()
    const status = f.querySelector('[role=status]'),
      button = f.querySelector('button')
    button.disabled = true
    status.textContent = 'Measuring the page…'
    try {
      const result = await postStudio('import-url', {
        ...Object.fromEntries(new FormData(f)),
        revision: doc.revision,
        parent: page,
      })
      await readUpdated()
      if (!f.isConnected) return
      dlg.close()
      jump(result.frame)
      notify(
        result.layers +
          ' layers imported' +
          (result.limited ? ' · some content exceeded the import limit' : ''),
      )
    } catch (err) {
      status.textContent = err.message
      button.disabled = false
    }
  }
}
function showComment(c) {
  modal(
    c.resolved ? 'Resolved comment' : 'Frame comment',
    `<b>${esc(get(c.frame)?.name)}</b><p class="noteText">${esc(c.text)}</p><div class="row between"><small>${esc(c.author)} · ${c.x}, ${c.y}</small><button id="resolve" class="primary">${c.resolved ? 'Reopen' : 'Resolve'}</button></div>`,
  )
  $('#dialogbody').insertAdjacentHTML(
    'beforeend',
    (c.replies || [])
      .map(
        (r) =>
          '<hr><small>' +
          esc(r.author) +
          '</small><p class="noteText">' +
          esc(r.text) +
          '</p>',
      )
      .join(''),
  )
  if (document.body.dataset.role === 'viewer') {
    $('#resolve').hidden = true
    return
  }
  $('#dialogbody').insertAdjacentHTML(
    'beforeend',
    '<form id="replyNote"><textarea aria-label="Reply" required maxlength="4000" rows="3" placeholder="Add a reply"></textarea><button class="primary">Reply</button></form>',
  )
  $('#replyNote').onsubmit = async (e) => {
    e.preventDefault()
    const text = e.target.querySelector('textarea').value.trim()
    if (text && (await apply([{ op: 'reply', id: c.id, text }]))) dlg.close()
  }
  $('#resolve').onclick = async () => {
    if (
      await apply([{ op: 'resolveComment', id: c.id, resolved: !c.resolved }])
    )
      dlg.close()
  }
}
function pinNote(p) {
  const frame = [...layout.d.nodes]
    .reverse()
    .find(
      (n) =>
        n.type === 'frame' &&
        onPage(n) &&
        n.ax != null &&
        p.x >= n.ax &&
        p.y >= n.ay &&
        p.x < n.ax + n.w &&
        p.y < n.ay + n.h,
    )
  if (!frame) return notify('Choose a point inside a frame.')
  pick('select')
  modal(
    'Comment on ' + frame.name,
    `<form id="addNote"><textarea aria-label="Comment" placeholder="What needs attention here?" rows="4" required maxlength="4000"></textarea><button class="primary">Post comment</button></form>`,
  )
  const f = $('#addNote')
  f.querySelector('textarea').focus()
  f.onsubmit = async (e) => {
    e.preventDefault()
    const text = f.querySelector('textarea').value.trim()
    if (
      text &&
      (await apply(
        [
          {
            op: 'comment',
            id: uid(),
            frame: frame.id,
            text,
            x: p.x - frame.ax,
            y: p.y - frame.ay,
          },
        ],
        [frame.id],
      ))
    )
      dlg.close()
  }
}
function renderPins() {
  all('.notePin').forEach((el) => el.remove())
  let num = 0
  for (const c of doc.comments || []) {
    const frame = layout.map.get(c.frame)
    if (c.resolved || frame?.ax == null || !onPage(frame)) continue
    const pin = document.createElement('button')
    pin.className = 'notePin'
    pin.title = c.text
    pin.textContent = ++num
    pin.setAttribute('aria-label', 'Read comment · ' + c.text)
    pin.style.cssText =
      'left:' +
      (frame.ax + c.x) +
      'px;top:' +
      (frame.ay + c.y) +
      'px;transform:translate(-2px,-95%) scale(' +
      1 / zoom +
      ')'
    pin.onclick = () => showComment(c)
    stage.append(pin)
  }
}
function effectsPanel(n, f, grid) {
  const g = n.gradient,
    s = n.shadow
  return panel(
    'Effects',
    `
 <div class="row between"><span>Gradient</span><select id="gradient" aria-label="Gradient">${['none', 'linear', 'radial'].map((t) => '<option ' + (g?.type === t ? 'selected' : '') + '>' + t + '</option>').join('')}</select></div>
 ${g ? `<div class="row">${g.stops.map((v, i) => '<input type="color" title="Stop ' + (i + 1) + '" data-stop="' + i + '" value="' + esc(v.color.slice(0, 7)) + '">').join('')}<span>°</span><input id="angle" aria-label="Gradient angle" type="number" value="${g.angle ?? 180}"></div>` : ''}
 <label class="row"><input type="checkbox" id="shadow" ${s ? 'checked' : ''}>Drop shadow</label>
 ${s ? `<div class="grid">${['x', 'y', 'blur', 'color'].map((key) => '<label class="field"><span>' + key + '</span><input aria-label="Shadow ' + key + '" data-shadow="' + key + '" type="' + (key === 'color' ? 'text' : 'number') + '" value="' + esc(s[key]) + '"></label>').join('')}</div>` : ''}
 ${grid(f('blur', 'Blur'), f('backdropBlur', 'Glass'))}`,
  )
}
function bindPanel(n) {
  const lib = Object.entries(doc.libraries || {})
  if (!lib.length) return ''
  const values = lib.flatMap(([ns, x]) =>
    [...FormaTokens.check(x)].map(([k, v]) => [ns + '.' + k, v.type]),
  )
  return panel(
    'Variables',
    lib
      .map(
        ([ns, x]) =>
          '<label class="binding">' +
          esc(ns) +
          '<select data-mode-ns="' +
          esc(ns) +
          '" aria-label="' +
          esc(ns) +
          ' mode"><option value="">Inherit</option>' +
          Object.keys(x.themes)
            .map(
              (t) =>
                '<option ' +
                (n.modes?.[ns] === t ? 'selected' : '') +
                '>' +
                esc(t) +
                '</option>',
            )
            .join('') +
          '</select></label>',
      )
      .join('') +
      '<details ' +
      (Object.keys(n.bindings || {}).length ? 'open' : '') +
      '><summary>Use library values</summary>' +
      Object.entries(FormaTokens.bindings)
        .filter(
          ([k]) =>
            n.type === 'text' ||
            ![
              'text',
              'typography',
              'size',
              'lineHeight',
              'letterSpacing',
              'weight',
            ].includes(k),
        )
        .map(([property, type]) => {
          const options = values.filter(([, t]) => t === type)
          return options.length
            ? '<label class="binding">' +
                property +
                '<select data-binding="' +
                property +
                '"><option value="">Local</option>' +
                options
                  .map(
                    ([k]) =>
                      '<option ' +
                      (n.bindings?.[property] === k ? 'selected' : '') +
                      '>' +
                      esc(k) +
                      '</option>',
                  )
                  .join('') +
                '</select></label>'
            : ''
        })
        .join('') +
      '</details>',
  )
}
function wireEffects(n) {
  const update = (props) => apply([set(n.id, props)])
  $('#gradient').onchange = (e) =>
    update({
      gradient:
        e.target.value === 'none'
          ? null
          : {
              ...n.gradient,
              type: e.target.value,
              angle: n.gradient?.angle ?? 135,
              stops: n.gradient?.stops || [
                {
                  offset: 0,
                  color: /^#[a-f0-9]{6}$/i.test(n.fill) ? n.fill : '#7463ec',
                },
                { offset: 1, color: '#eba6d6' },
              ],
            },
    })
  if ($('#angle'))
    $('#angle').onchange = (e) =>
      update({ gradient: { ...n.gradient, angle: +e.target.value } })
  for (const el of all('[data-stop]'))
    el.onchange = () =>
      update({
        gradient: {
          ...n.gradient,
          stops: n.gradient.stops.map((s, i) =>
            i === +el.dataset.stop
              ? { ...s, color: el.value + s.color.slice(7) }
              : s,
          ),
        },
      })
  $('#shadow').onchange = (e) =>
    update({
      shadow: e.target.checked
        ? { x: 0, y: 6, blur: 20, color: '#14112c33' }
        : null,
    })
  for (const el of all('[data-shadow]'))
    el.onchange = () =>
      update({
        shadow: {
          ...n.shadow,
          [el.dataset.shadow]: el.type === 'number' ? +el.value : el.value,
        },
      })
  for (const el of all('[data-mode-ns]'))
    el.onchange = () => {
      const modes = { ...n.modes }
      if (el.value) modes[el.dataset.modeNs] = el.value
      else delete modes[el.dataset.modeNs]
      update({ modes })
    }
  for (const el of all('[data-binding]'))
    el.onchange = () => {
      const bindings = { ...n.bindings },
        k = el.dataset.binding
      if (el.value) bindings[k] = el.value
      else delete bindings[k]
      update({ bindings })
    }
  if ($('#sharedAsset'))
    $('#sharedAsset').onchange = (e) => {
      if (e.target.value) update({ asset: e.target.value })
    }
  for (const el of all('[data-comment]'))
    el.onclick = () =>
      showComment(doc.comments.find((c) => c.id === el.dataset.comment))
}
async function systems(active = '', section = 'Components') {
  const call = (body) => postStudio('library', body)
  modal('Design libraries', '<div id="systems">Reading libraries…</div>')
  const box = $('#systems')
  const message = (msg) => {
    const s = $('#systemStatus')
    if (s) s.textContent = msg
    else box.textContent = msg
  }
  try {
    const { installed, available } = await call({ action: 'list' })
    const list = [...installed, ...available]
    const chosen =
      list.find(
        (x) => (x.namespace || '@' + x.name + '@' + x.version) === active,
      ) || list[0]
    const ns = chosen.namespace
    const source = ns
      ? { namespace: ns }
      : { name: chosen.name, version: chosen.version }
    const result = await call({ ...source, action: 'inspect' })
    if (!box.isConnected) return
    let preview = doc
    if (!ns) {
      const { data } = await call({ ...source, action: 'export' })
      preview = {
        libraries: { kit: data },
        nodes: [
          { type: 'page', id: 'page' },
          ...data.nodes.map((n) => ({
            ...n,
            parent: n.parent || 'page',
            modes: n.modes?.self ? { kit: n.modes.self } : undefined,
            bindings: Object.fromEntries(
              Object.entries(n.bindings || {}).map(([k, v]) => [k, 'kit.' + v]),
            ),
          })),
        ],
      }
    }
    const comps = result.components
    box.innerHTML = `<div class="systemGrid"><div class="shelf">
 <b>In this project</b>${installed.length ? '' : '<small>Install a library to insert components.</small>'}
 ${list.map((l, i) => (i === installed.length ? '<b>Available locally</b>' : '') + `<button data-system="${i}" class="${chosen === l ? 'chosen' : ''}">${ic('Component')}<span>${esc(l.namespace || l.name)}<small>${l.namespace ? esc(l.name) + ' · ' : ''}v${esc(l.version)}</small></span></button>`).join('')}
 <button id="readBundle">${ic('Upload')}Import JSON</button><input id="bundleFile" type="file" accept=".json" hidden>
 <button id="shareLocal">${ic('ArrowUpRight')}Publish local masters</button>
 </div><section class="collection">
 <div class="row between"><div><h2>${esc(chosen.name)}</h2><small>Version ${esc(chosen.version)} · ${result.tokens} tokens · ${comps.length} components</small></div>
 ${ns ? '<select aria-label="Active theme" id="activeTheme">' + chosen.themes.map((t) => '<option ' + (chosen.theme === t ? 'selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' : '<button id="installKit" class="primary">Install in project</button>'}</div>
 <div class="row systemTabs">${['Components', 'Tokens'].map((k) => '<button data-section="' + k + '" class="' + (section === k ? 'chosen' : '') + '">' + k + '</button>').join('')}</div>
 <div id="systemContent">${
   section === 'Components'
     ? comps
         .map(
           (c) => `<article class="sample">
 <div class="demo">${E.svg(preview, ns ? ns + '_' + c.id : c.id)}</div><div><div class="row between"><b>${esc(c.name)}</b>${ns ? '<button data-insert="' + esc(ns + '_' + c.id) + '">+ Insert</button>' : ''}</div><p>${esc(c.guide?.use || c.id)}</p><small>${esc(c.guide?.keys)}</small></div></article>`,
         )
         .join('') || '<p>This library contains tokens only.</p>'
     : Object.entries(result.values)
         .map(
           ([k, t]) =>
             `<button class="sampleToken" data-name="${esc(k)}"><i style="background:${t.type === 'color' ? FormaTokens.colour(t.value) : 'transparent'}">${t.type === 'typography' ? 'Aa' : ''}</i><span>${esc(k)}</span><small>${esc(t.type)}</small><code>${esc(typeof t.raw === 'string' ? t.raw : t.type === 'color' ? FormaTokens.colour(t.value) : JSON.stringify(t.raw))}</code></button>`,
         )
         .join('')
 }</div>
 <div id="systemStatus" role="status"></div>
 <div class="row downloads">${['library', 'tokens', 'css', ...(result.values['button.background'] ? ['html'] : [])].map((fmt, i) => '<button data-format="' + fmt + '">' + ['Library JSON', 'Theme JSON', 'CSS', 'HTML demo'][i] + '</button>').join('')}${ns ? '<button id="publishSet">Publish version</button>' : ''}</div>
 </section></div>`
    const handle = (fn) => async (e) => {
      try {
        await fn(e)
      } catch (error) {
        message(error.message)
      }
    }
    all('[data-system]').forEach(
      (el) =>
        (el.onclick = () => {
          const l = list[el.dataset.system]
          systems(l.namespace || '@' + l.name + '@' + l.version)
        }),
    )
    all('[data-section]').forEach(
      (el) =>
        (el.onclick = () =>
          systems(
            ns || '@' + chosen.name + '@' + chosen.version,
            el.dataset.section,
          )),
    )
    if (ns) {
      const updates = (await call({ action: 'updates' })).updates.filter(
        (u) => u.namespace === ns,
      )
      if (!box.isConnected) return
      for (const item of updates) {
        const review = document.createElement('button')
        review.className = 'primary'
        review.textContent = 'Review v' + item.to
        $('#systemStatus').before(review)
        review.onclick = handle(async () => {
          const request = { namespace: ns, version: item.to }
          const plan = await call({
            ...request,
            action: 'planUpdate',
            preview: true,
          })
          if (!box.isConnected) return
          const content = $('#systemContent')
          content.innerHTML =
            '<h3>Review v' +
            esc(plan.to) +
            '</h3><p>' +
            plan.changes.length +
            ' changes · ' +
            (plan.impact?.instances.length || 0) +
            ' affected instances</p><pre>' +
            esc(
              (plan.conflicts.length ? plan.conflicts : plan.changes).join(
                '\n',
              ),
            ) +
            '</pre>'
          if (plan.conflicts.length)
            return message(
              'Conflicting edits. The current library is unchanged.',
            )
          const before = E.layout(doc),
            after = E.layout(plan.preview)
          for (const id of new Set([
            ...plan.impact.instances,
            ...result.components.map((c) => ns + '_' + c.id),
            ...plan.preview.nodes
              .filter(
                (n) => n.type === 'component' && n.parent === ns + '_page',
              )
              .map((n) => n.id),
          ])) {
            const pair = document.createElement('div')
            pair.className = 'comparePair'
            content.append(pair)
            for (const [label, d] of [
              ['Current', doc],
              ['New', plan.preview],
            ]) {
              const figure = document.createElement('figure')
              figure.textContent = label + ' · ' + id
              if (d.nodes.some((n) => n.id === id)) {
                const img = new Image()
                img.src =
                  'data:image/svg+xml;charset=utf-8,' +
                  encodeURIComponent(
                    E.svg(d, id, {}, false, d === doc ? before : after),
                  )
                figure.append(img)
              }
              pair.append(figure)
            }
          }
          const accept = document.createElement('button')
          accept.className = 'primary'
          accept.textContent = 'Update this board'
          accept.onclick = handle(async () => {
            await call({
              ...request,
              action: 'update',
              revision: plan.revision,
            })
            await readUpdated()
            systems(ns)
          })
          if (document.body.dataset.role !== 'viewer') content.prepend(accept)
        })
      }
    }
    const install = async (args) => {
      const namespace = prompt(
        'Library namespace in this project',
        args.name || args.bundle?.name || 'kit',
      )
      if (!namespace) return
      await call({
        action: 'install',
        ...args,
        namespace,
        revision: doc.revision,
      })
      await readUpdated()
      systems(namespace)
    }
    if ($('#installKit'))
      $('#installKit').onclick = handle(() => install(source))
    if ($('#activeTheme'))
      $('#activeTheme').onchange = handle(async (e) => {
        if (
          await apply([{ op: 'theme', namespace: ns, theme: e.target.value }])
        )
          systems(ns, section)
      })
    for (const el of all('[data-insert]'))
      el.onclick = () => {
        dlg.close()
        instance(el.dataset.insert)
      }
    for (const el of all('[data-name]'))
      el.onclick = handle(async () => {
        if (!ns) return message('Install a copy to edit values.')
        const path = el.dataset.name,
          old = result.values[path]
        const value = prompt(
          'Token ' +
            path +
            ' · ' +
            chosen.theme +
            ' · use JSON or a {token.path} alias',
          JSON.stringify(old.raw),
        )
        if (!value) return
        if (
          await apply([
            {
              op: 'setToken',
              namespace: ns,
              path,
              value: value.match(/^\{[\w.-]+\}$/) ? value : JSON.parse(value),
            },
          ])
        )
          systems(ns, 'Tokens')
      })
    for (const el of all('[data-format]'))
      el.onclick = handle(async () => {
        const format = el.dataset.format
        const { data } = await call({ ...source, action: 'export', format })
        const suffix = {
          library: '.forma-library.json',
          tokens: '.tokens.json',
          css: '.css',
          html: '.html',
        }[format]
        save(
          chosen.name + suffix,
          typeof data === 'string' ? data : JSON.stringify(data, null, 2),
          format === 'html'
            ? 'text/html'
            : format === 'css'
              ? 'text/css'
              : 'application/json',
        )
      })
    $('#readBundle').onclick = () => $('#bundleFile').click()
    $('#bundleFile').onchange = handle(async (e) => {
      const file = e.target.files[0]
      if (!file) return
      const b = JSON.parse(await file.text())
      await install(
        b.format === 'forma-library' ? { bundle: b } : { tokens: b },
      )
    })
    const share = async (local) => {
      const masters = doc.nodes.filter(
        (n) =>
          n.type === 'component' &&
          !Object.keys(doc.libraries || {}).some(
            (k) => n.parent === k + '_page',
          ),
      )
      const input = local
        ? prompt(
            'Master IDs separated by commas. Leave blank to share local colors only.',
            masters.map((n) => n.id).join(', '),
          )
        : ''
      if (input === null) return
      const name = prompt(
        'Name for the local catalog. Check component text for private content.',
        'my-kit',
      )
      if (!name) return
      const version = prompt('New version', '1.0.0')
      if (!version) return
      await call({
        action: 'publish',
        revision: doc.revision,
        name,
        version,
        ...(local
          ? {
              componentIds: input
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : { namespace: ns }),
      })
      systems('@' + name + '@' + version)
    }
    $('#shareLocal').onclick = handle(() => share(true))
    if ($('#publishSet')) $('#publishSet').onclick = handle(() => share(false))
  } catch (e) {
    message(e.message)
  }
}

function reviewDrafts() {
  const items = [...(doc.proposals || [])].reverse()
  const canEdit = document.body.dataset.role !== 'viewer'
  const action = (k, label) =>
    '<button data-review="' + k + '">' + label + '</button>'
  const revision = doc.revision
  modal(
    'Proposals & decisions',
    '<input type="search" id="proposalSearch" placeholder="Search goals, decisions and evidence" aria-label="Search decisions">' +
      (canEdit
        ? '<details><summary>New proposal</summary><form id="draftForm"><input required name="goal" placeholder="Goal"><input required name="owner" placeholder="Owner"><input name="frames" placeholder="Frame IDs, comma separated" required value="' +
          esc(target()?.id || '') +
          '"><textarea required name="criteria" placeholder="Acceptance criteria, one per line"></textarea><textarea required name="reason" placeholder="Why this approach?"></textarea><input name="references" placeholder="Reference IDs, comma separated"><textarea required name="ops" rows="5" placeholder="JSON array of apply operations"></textarea><button class="primary">Save draft</button></form></details>'
        : '') +
      '<section id="proposalCards">' +
      (items.length
        ? items
            .map(
              (p, i) =>
                '<article data-proposal="' +
                i +
                '"><small>' +
                esc(
                  (p.retired ? 'Retired' : p.status) +
                    ' · ' +
                    p.owner +
                    ' · v' +
                    p.base,
                ) +
                '</small><h3>' +
                esc(p.goal) +
                '</h3><p>' +
                esc(p.reason) +
                '</p><ul>' +
                p.criteria.map((k) => '<li>' + esc(k) + '</li>').join('') +
                '</ul>' +
                [
                  p.evidence,
                  p.exceptions,
                  ...(p.counterexamples || []),
                  p.retired?.reason,
                ]
                  .filter(Boolean)
                  .map((k) => '<p>' + esc(k) + '</p>')
                  .join('') +
                '<small>' +
                esc(
                  [
                    'Frames ' + p.frames.join(', '),
                    'References ' + (p.references.join(', ') || '—'),
                    'Tokens ' + (p.impact.tokens.join(', ') || '—'),
                    'Instances ' + (p.impact.instances.join(', ') || '—'),
                  ].join(' · '),
                ) +
                '</small><div class="row">' +
                (p.status === 'draft'
                  ? action('preview', 'Compare') +
                    (canEdit ? action('accept', 'Accept') : '')
                  : p.status === 'accepted' && canEdit
                    ? action('revert', 'Revert') +
                      (p.retired
                        ? ''
                        : action('counterexample', 'Add exception') +
                          action('retire', 'Retire'))
                    : '') +
                '</div><section></section></article>',
            )
            .join('')
        : '<p>No proposals on this board yet.</p>') +
      '</section><p id="proposalError" role="alert"></p>',
  )
  const error = (e) => ($('#proposalError').textContent = e.message)
  $('#proposalSearch').oninput = (e) => {
    const query = e.target.value.toLowerCase()
    for (const el of all('[data-proposal]'))
      el.hidden = !el.textContent.toLowerCase().includes(query)
  }
  const save = async (fields) => {
    await postStudio('proposals', { ...fields, revision })
    await readUpdated()
    reviewDrafts()
  }
  if ($('#draftForm'))
    $('#draftForm').onsubmit = async (e) => {
      e.preventDefault()
      try {
        const data = Object.fromEntries(new FormData(e.target))
        for (const k of ['frames', 'references', 'criteria'])
          data[k] = data[k]
            .split(k === 'criteria' ? '\n' : ',')
            .map((t) => t.trim())
            .filter(Boolean)
        await save({ ...data, action: 'create', ops: JSON.parse(data.ops) })
      } catch (err) {
        error(err)
      }
    }
  for (const b of all('[data-review]'))
    b.onclick = async () => {
      const article = b.closest('article'),
        p = items[+article.dataset.proposal],
        action = b.dataset.review
      try {
        const data = { id: p.id, action }
        if (action === 'preview') {
          const result = await postStudio('proposals', data)
          if (result.revision !== revision)
            throw Error('The board changed. Reopen review to compare.')
          const assets = await previewAssets()
          const out = article.querySelector('section')
          out.replaceChildren()
          const frames = new Set([
            ...p.frames,
            ...result.proposal.impact.frames,
            ...result.proposal.impact.instances,
          ])
          const layouts = new Map([
            [doc, E.layout(doc)],
            [result.preview, E.layout(result.preview)],
          ])
          for (const id of frames) {
            const screen = [doc, result.preview].some(
              (d) => d.nodes.find((n) => n.id === id)?.type === 'frame',
            )
            for (const width of screen ? [390, 1440] : [null]) {
              const heading = document.createElement('h4')
              heading.textContent = id + (width ? ' · ' + width + ' px' : '')
              const pair = document.createElement('div')
              pair.className = 'comparePair'
              out.append(heading, pair)
              for (const [label, design] of [
                ['Current', doc],
                ['Draft', result.preview],
              ]) {
                const figure = document.createElement('figure')
                figure.textContent = label
                pair.append(figure)
                if (!design.nodes.some((n) => n.id === id)) continue
                const prepared = width
                  ? E.layout(design, { frame: id, width })
                  : layouts.get(design)
                const image = new Image()
                image.alt = label + ' ' + id
                const url = URL.createObjectURL(
                  new Blob([E.svg(design, id, assets, false, prepared)], {
                    type: 'image/svg+xml',
                  }),
                )
                image.onload = image.onerror = () => URL.revokeObjectURL(url)
                image.src = url
                figure.append(image)
              }
            }
          }
          article.dataset.preview = 'true'
          return
        }
        if (action === 'accept' || action === 'revert') {
          if (
            !confirm(
              (action === 'accept' ? 'Apply' : 'Revert') +
                ' this proposal on the shared board?',
            )
          )
            return
          data.confirmImpact = article.dataset.preview === 'true'
        } else {
          const v = prompt(
            action === 'retire'
              ? 'Why retire this guidance?'
              : 'What contradicts this decision?',
          )
          if (!v) return
          data[action === 'retire' ? 'reason' : 'evidence'] = v
        }
        await save(data)
      } catch (err) {
        error(err)
      }
    }
}

let devRequest = 0
async function devPanel(n) {
  const ticket = ++devRequest,
    revision = doc.revision,
    viewer = document.body.dataset.role === 'viewer'
  const valid = () =>
    ticket === devRequest && tab === 3 && revision === doc.revision
  const compareTo = ids.length === 2 ? ids[0] : undefined
  ins.innerHTML = panel('Handoff', '<p class="muted">Reading the design…</p>')
  try {
    const [{ items }, layer] = await Promise.all([
      postStudio('handoff', { action: 'list' }),
      n && postStudio('handoff', { action: 'inspect', id: n.id, compareTo }),
    ])
    if (!valid()) return
    const list = panel(
      'On this board',
      items
        .map(
          (v) =>
            '<button class="devItem" data-dev="' +
            esc(v.id) +
            '"><span>' +
            esc(v.name) +
            '</span><small data-status="' +
            esc(v.status) +
            '">' +
            esc(v.status) +
            '</small></button>',
        )
        .join('') || '<p>Create a frame to start a handoff.</p>',
    )
    if (!layer) {
      ins.innerHTML = list
    } else {
      const {
        geometry: g,
        distance,
        master,
        record: r,
        bindings,
        modes,
      } = layer
      const round = (v) => Math.round(v * 100) / 100
      const stat = (k, v) =>
        '<div class="row between"><span class="muted">' +
        esc(k) +
        '</span><code>' +
        esc(String(v)) +
        '</code></div>'
      const field = (k, label, placeholder, rows) =>
        '<label>' +
        label +
        (rows
          ? '<textarea name="' +
            k +
            '" rows="' +
            rows +
            '" placeholder="' +
            placeholder +
            '">' +
            esc(r[k] || '') +
            '</textarea>'
          : '<input name="' +
            k +
            '" value="' +
            esc(r[k] || '') +
            '" placeholder="' +
            placeholder +
            '">') +
        '</label>'
      ins.innerHTML =
        '<div class="devPanel">' +
        panel(
          esc(layer.name),
          stat('Handoff', r.status) +
            (r.changes && r.status === 'changed'
              ? '<p>Changes since review · ' +
                Object.entries(r.changes)
                  .map(([k, v]) => v.length + ' ' + k)
                  .join(', ') +
                '</p>'
              : '') +
            (g
              ? stat('W × H', round(g.w) + ' × ' + round(g.h)) +
                stat('X / Y', round(g.x) + ' / ' + round(g.y))
              : '') +
            (distance
              ? stat('Gap X / Y', round(distance.x) + ' / ' + round(distance.y))
              : '<p class="muted">Shift-select a second layer to measure the gap.</p>') +
            (master
              ? '<button class="devItem" data-dev="' +
                esc(master.id) +
                '">↗ ' +
                esc(master.record.component || master.name) +
                '</button><p>' +
                esc(master.record.source || '') +
                '</p>' +
                (master.record.snippet
                  ? '<pre>' + esc(master.record.snippet) + '</pre>'
                  : '')
              : ''),
        ) +
        (Object.keys({ ...bindings, ...modes }).length
          ? panel(
              'Variables',
              Object.entries({ ...modes, ...bindings })
                .map(([k, v]) => stat(k, v))
                .join(''),
            )
          : '') +
        panel(
          'CSS',
          '<pre>' +
            esc(layer.css) +
            '</pre><button id="copyCSS">Copy CSS</button>',
        ) +
        panel(
          'Implementation',
          '<form id="devEdit"><fieldset ' +
            (viewer ? 'disabled' : '') +
            '>' +
            field('note', 'Annotation', 'Behavior and edge cases', 3) +
            field('component', 'Component', 'Button') +
            field('source', 'Source', 'src/Button.tsx') +
            field('snippet', 'Usage', '<Button />', 3) +
            '</fieldset>' +
            (viewer
              ? ''
              : '<div class="row"><button value="annotate">Save</button><button class="primary" value="' +
                (r.status === 'ready' ? 'done' : 'ready') +
                '">' +
                (r.status === 'ready' ? 'Mark done' : 'Mark ready') +
                '</button></div>' +
                (r.status !== 'draft'
                  ? '<button value="draft">Return to draft</button>'
                  : '')) +
            '</form>',
        ) +
        list +
        '</div>'
      $('#copyCSS').onclick = async () => {
        try {
          await navigator.clipboard.writeText(layer.css)
          notify('CSS copied')
        } catch {
          notify('Select and copy the CSS above.')
        }
      }
      $('#devEdit').onsubmit = async (e) => {
        e.preventDefault()
        if (!valid() || viewer) return
        try {
          await postStudio('handoff', {
            ...Object.fromEntries(new FormData(e.target)),
            action: e.submitter?.value || 'annotate',
            id: n.id,
            revision,
          })
          await readUpdated()
          notify('Handoff saved')
        } catch (err) {
          notify(err.message)
        }
      }
    }
    all('[data-dev]').forEach((el) => (el.onclick = () => jump(el.dataset.dev)))
  } catch (err) {
    if (valid())
      ins.innerHTML = panel('Handoff', '<p>' + esc(err.message) + '</p>')
  }
}
