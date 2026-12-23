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
    'Token bindings',
    '<details ' +
      (Object.keys(n.bindings || {}).length ? 'open' : '') +
      '><summary>Use library values</summary>' +
      Object.entries(FormaTokens.bindings)
        .filter(
          ([k]) =>
            n.type === 'text' ||
            ![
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
