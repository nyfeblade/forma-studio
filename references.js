// The library uses lightweight metadata. Image bytes travel only on import,
// explicit reads and local project saves.
function refImage(r, viewport = 'desktop') {
  return (
    '/reference?' +
    (boardId ? 'board=' + encodeURIComponent(boardId) + '&' : '') +
    'id=' +
    encodeURIComponent(r.id) +
    '&viewport=' +
    viewport +
    '&v=' +
    doc.revision
  )
}
function toggleLibrary(show) {
  if (!doc) return
  $('#library').hidden = !show
  $('#tree').hidden = show
  $('#refs').setAttribute('aria-expanded', String(show))
  if (show && innerWidth <= 900) $('#properties').hidden = true
  if (show) updateLibrary()
  fit()
}
function updateLibrary() {
  const count = $('#refs small'),
    refs = doc.references || []
  const active = refs.filter((r) => r.status !== 'superseded')
  count.textContent = active.length
  count.hidden = !active.length
  $('#refArchive').hidden = active.length === refs.length
  if ($('#library').hidden) return
  const list = $('#refList'),
    scope = $('#refScope'),
    current = scope.value
  scope.innerHTML =
    '<option value="">All references</option><option value="*">Project only</option>' +
    doc.nodes
      .filter((n) => n.type === 'frame')
      .map(
        (n) =>
          '<option value="' +
          esc(n.id) +
          '">' +
          esc(n.name || n.id) +
          ' + project</option>',
      )
      .join('')
  scope.value = current === '*' || get(current)?.type === 'frame' ? current : ''
  scope.hidden = $('#refSearch').hidden = !refs.length
  const matches = E.referenceList(
    doc,
    scope.value === '*' ? '' : scope.value,
    $('#refSearch').value,
  ).filter(
    (r) =>
      (r.status !== 'superseded' || $('#showPast').checked) &&
      (scope.value !== '*' || !E.scopes(r).length),
  )
  list.innerHTML = matches.length
    ? matches
        .map(
          (r) => `<button class="refCard" data-reference="${esc(r.id)}">
 ${r.analysis ? `<div class="pairedThumb"><img loading="lazy" src="${refImage(r)}" alt="Desktop"><img loading="lazy" src="${refImage(r, 'mobile')}" alt="Mobile"></div>` : r.image ? `<img loading="lazy" alt="" src="${refImage(r)}">` : ''}
 <b>${esc(r.name)}</b><small>${esc(
   [
     r.status === 'superseded' ? 'Superseded' : '',
     r.role === 'app' ? 'Real app' : '',
     r.analysis ? 'Desktop + mobile' : '',
     r.focus,
     E.scopes(r)
       .map((f) => get(f)?.name)
       .join(', ') || 'Project',
   ]
     .filter(Boolean)
     .join(' · '),
 )}</small>
 ${r.notes ? '<span>' + esc(r.notes) + '</span>' : ''}</button>`,
        )
        .join('')
    : refs.length
      ? '<p>No matching references. Try another search or frame.</p>'
      : '<p>Add examples for your agents to study. Choose a frame or the whole project, then describe what to borrow or avoid.</p>'
  all('[data-reference]').forEach(
    (b) =>
      (b.onclick = () =>
        editReference(refs.find((r) => r.id === b.dataset.reference))),
  )
}
async function readReference(file) {
  if (
    !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)
  )
    throw Error('Use PNG, JPEG, WebP or GIF.')
  if (file.size > 6 * 1024 * 1024)
    throw Error('Each image must be 6 MiB or smaller.')
  const src = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(Error('Could not read this image.'))
    reader.readAsDataURL(file)
  })
  const img = new Image()
  img.src = src
  await img.decode()
  return {
    id: 'ref_' + crypto.randomUUID(),
    origin: file.name.slice(0, 200),
    name: file.name.replace(/\.[^.]+$/, '').slice(0, 200) || 'Screenshot',
    src,
  }
}
async function addFiles(input) {
  const files = Array.from(input)
  if (!files.length || !doc || dlg.open) return
  $('#refSearch').value = ''
  $('#refScope').value = ''
  toggleLibrary(true)
  try {
    if (files.reduce((sum, f) => sum + f.size, 0) > 20000000)
      throw Error('Choose at most 20 MB of screenshots.')
    const refs = await Promise.all(files.map(readReference))
    const saved = await apply(
      refs.map((reference) => ({ op: 'addReference', reference })),
    )
    if (!saved) return
    if (refs.length === 1)
      editReference(doc.references.find((r) => r.id === refs[0].id))
    else notify(refs.length + ' references saved. Select one to add guidance.')
  } catch (e) {
    notify(e.message)
  }
}
function editReference(r) {
  const frames = doc.nodes.filter((n) => n.type === 'frame')
  const options = frames
    .map(
      (f) =>
        '<option value="' +
        esc(f.id) +
        '">' +
        esc(f.name || f.id) +
        '</option>',
    )
    .join('')
  const compare = !!r?.image && frames.length > 0
  const current = E.scopes(r)[0] || target()?.id
  const existing = !!r
  const preview = r?.image
    ? `<section id="referenceArt">
 <div class="row between refControls">
 ${r.analysis ? '<div class="row viewToggle"><button type="button" data-view="desktop" aria-pressed="true">Desktop</button><button type="button" data-view="mobile" aria-pressed="false">Mobile</button></div>' : ''}
 <div class="row"><button type="button" data-mode="original" aria-pressed="true">Original</button>
 ${compare ? '<button type="button" data-mode="pair">Compare</button><button type="button" data-mode="overlay">Overlay</button>' : ''}</div>
 <button type="button" id="actual" title="Toggle actual size">${ic('ZoomIn')}<span>100%</span></button></div>
 <div id="refStage" data-mode-active="original"><div class="refPane"><img alt="Design reference" src="${refImage(r)}"></div><div class="refPane" id="compareFrame" hidden></div></div>
 <div class="row between" id="refBelow"><small id="dimensions"></small>
 <select aria-label="Compare with frame" id="compareSelect" hidden>${options}</select>
 <label hidden id="blend">Reference opacity<input type="range" min="0" max="100" value="50" aria-label="Reference opacity"></label></div>${r.analysis ? '<div id="analysis"></div>' : ''}</section>`
    : ''
  dlg.classList.toggle('referenceView', !!r?.image)
  modal(
    existing ? 'Design reference' : 'Add link or note',
    `${preview}<form id="refForm">
 <label>Name<input name="name" required maxlength="200" placeholder="e.g. Checkout summary" value="${esc(r?.name)}"></label>
 <label>Use for · Ctrl/⌘ for several<select multiple name="frame"><option value="">Whole project</option>${options}</select></label>
 <label>Focus<input name="focus" list="aspects" maxlength="200" placeholder="Layout, color, navigation…" value="${esc(r?.focus)}"></label>
 <datalist id="aspects">${['Layout', 'Typography', 'Color', 'Navigation', 'Interaction', 'Imagery', 'Spacing'].map((x) => '<option>' + x + '</option>').join('')}</datalist>
 <label>Guidance for agents<textarea rows="5" name="notes" maxlength="8000" placeholder="Keep the clear hierarchy. Use our own type scale and colors.">${esc(r?.notes)}</textarea></label>
 ${
   existing
     ? `<div class="row"><label>Status<select name="status"><option value="active">Active</option><option value="superseded" ${r.status === 'superseded' ? 'selected' : ''}>Superseded</option></select></label>
 <label>Role<select name="role"><option value="inspiration">Inspiration</option><option value="app" ${r.role === 'app' ? 'selected' : ''}>Real app</option></select></label></div>`
     : ''
 }
 <label>Source<input name="source"  ${r?.analysis ? 'readonly' : ''} type="text" maxlength="2048" placeholder="URL, book or design system" value="${esc(r?.source)}"></label>
 ${r?.origin ? '<small class="refOrigin">' + esc(r.origin) + '</small>' : ''}
 ${
   existing && r.status !== 'superseded'
     ? `<div id="pinnedDetails">${E.preferencesFor(doc)
         .filter((p) => p.reference === r.id)
         .map(
           (p) =>
             `<p><b>${esc(p.stance)} · ${esc(p.aspect)}</b> ${esc(p.feedback)}</p>`,
         )
         .join(
           '',
         )}${document.body.dataset.role !== 'viewer' ? '<button id="pinReference" type="button">Pin a detail</button>' : ''}</div>`
     : ''
 }
 <div id="refError"  role="alert"></div>
 <div class="row between">${existing ? btn('Trash2', 'Remove reference', 'id="removeRef" type="button"') : '<span></span>'}<button class="primary" type="submit">${existing ? 'Save changes' : 'Add reference'}</button></div></form>`,
  )
  const form = $('#refForm')
  let dirty = false
  form.oninput = () => {
    dirty = true
  }
  if ($('#pinReference'))
    $('#pinReference').onclick = () => {
      if (dirty) {
        $('#refError').textContent = 'Save changes before pinning a detail.'
        return
      }
      recordPreference(
        r,
        undefined,
        $('[data-view][aria-pressed="true"]')?.dataset.view,
      )
    }
  for (const option of form.elements.frame.options)
    option.selected = E.scopes(r).length
      ? E.scopes(r).includes(option.value)
      : !option.value
  form.onsubmit = async (e) => {
    e.preventDefault()
    const props = Object.fromEntries(
      [...new FormData(form)].map(([k, v]) => [k, v.trim()]),
    )
    Object.assign(props, referenceScope(form))
    if (props.frames) delete props.frame
    const op = existing
      ? { op: 'editReference', id: r.id, props }
      : {
          op: 'addReference',
          reference: { id: 'ref_' + crypto.randomUUID(), ...props },
        }
    // Rebase on unrelated agent edits while protecting changes to this reference.
    let latest
    try {
      latest = await compactDoc('/doc?compact')
    } catch (err) {
      $('#refError').textContent = err.message
      return
    }
    if (latest.revision !== doc.revision) {
      const previous = latest.references.find((v) => v.id === r?.id)
      if (existing && JSON.stringify(previous) !== JSON.stringify(r)) {
        $('#refError').textContent =
          'This reference changed in another session. Copy your notes and reopen it to review the changes.'
        return
      }
      if (!existing) {
        $('#refError').textContent =
          'The design changed in another session. Reopen the library before adding this note.'
        return
      }
      doc = latest
    }
    if (await apply([op])) {
      $('#refScope').value = ''
      $('#refSearch').value = ''
      updateLibrary()
      dlg.close()
    }
  }
  if (existing)
    $('#removeRef').onclick = async () => {
      if (
        confirm('Remove this reference and its pins from the project?') &&
        (await apply([{ op: 'removeReference', id: r.id }]))
      )
        dlg.close()
    }
  if (!r?.image) return
  const stage = $('#refStage'),
    image = $('#refStage img'),
    frame = $('#compareFrame'),
    dest = $('#compareSelect')
  if (r.analysis) {
    $('#referenceArt').classList.add('webArt')
    const switchView = (view) => {
      for (const b of all('[data-view]'))
        b.setAttribute('aria-pressed', String(b.dataset.view === view))
      $('#dimensions').textContent =
        r.analysis[view].width + ' × ' + r.analysis[view].height
      image.src = refImage(r, view)
      image.alt = view + ' reference'
      image.parentElement.scrollTo(0, 0)
      $('#analysis').innerHTML = describeWebsite(r.analysis, view)
    }
    all('[data-view]').forEach(
      (b) => (b.onclick = () => switchView(b.dataset.view)),
    )
    switchView('desktop')
  }
  const dimensions = () =>
    ($('#dimensions').textContent =
      image.naturalWidth + ' × ' + image.naturalHeight)
  image.onload = dimensions
  if (image.complete) dimensions()
  if (frames.some((f) => f.id === current)) dest.value = current
  function show(mode) {
    const overlay = mode === 'overlay',
      original = mode === 'original'
    stage.dataset.modeActive = mode
    stage.classList.remove('actual')
    $('#actual').hidden = !original
    $('#actual span').textContent = '100%'
    dest.hidden = frame.hidden = original
    $('#blend').hidden = !overlay
    $('#dimensions').hidden = overlay
    all('[data-mode]').forEach((b) =>
      b.setAttribute('aria-pressed', String(mode === b.dataset.mode)),
    )
    frame.innerHTML = original
      ? ''
      : E.svg(doc, dest.value).replace(
          /<foreignObject[\s\S]*?<\/foreignObject>/g,
          '',
        )
    // Comparisons are static, including for frames that contain HTML.
    frame.querySelectorAll('foreignObject').forEach((el) => el.remove())
  }
  dest.onchange = () => show(stage.dataset.modeActive)
  form.elements.frame.onchange = () => {
    if (form.elements.frame.value) {
      dest.value = form.elements.frame.value
      show(stage.dataset.modeActive)
    }
  }
  all('[data-mode]').forEach((b) => (b.onclick = () => show(b.dataset.mode)))
  $('#blend input').oninput = (e) =>
    stage.style.setProperty('--blend', e.target.value / 100)
  $('#actual').onclick = () => {
    $('#actual span').textContent = stage.classList.toggle('actual')
      ? 'Fit'
      : '100%'
  }
}
function setupLibrary() {
  $('#refs').onclick = () => toggleLibrary($('#library').hidden)
  $('#hideRefs').onclick = () => toggleLibrary(false)
  $('#showPast').onchange = updateLibrary
  $('#compareViews').onclick = () => screenComparison()
  $('#refSearch').oninput = updateLibrary
  $('#refScope').onchange = updateLibrary
  $('#captureUrl').onclick = captureDialog
  $('#refNote').onclick = () => editReference()
  $('#refUpload').onclick = () => $('#refFiles').click()
  $('#refFiles').onchange = (e) => {
    addFiles(e.target.files)
    e.target.value = ''
  }
  document.addEventListener('paste', (e) => {
    if (dlg.open || e.target.matches?.('input,textarea,select')) return
    const images = [...e.clipboardData.files].filter((f) =>
      f.type.startsWith('image/'),
    )
    if (images.length) {
      e.preventDefault()
      addFiles(images)
    } else if (clipboard) {
      e.preventDefault()
      duplicate(clipboard)
    }
  })
  document.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    if (!dlg.open) document.body.classList.add('dropRefs')
  })
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) document.body.classList.remove('dropRefs')
  })
  document.addEventListener('drop', (e) => {
    document.body.classList.remove('dropRefs')
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    addFiles(e.dataTransfer.files)
  })
}

function describeWebsite(a, view) {
  const v = a[view],
    type = (t) =>
      t
        ? esc(t.family) + ' · ' + esc(t.size) + 'px / ' + esc(t.weight)
        : 'No visible heading'
  const details = [
    ['Heading', type(v.heading)],
    ['Body sample', type(v.body)],
    ['Layout', esc(v.layouts.join(', ') || 'Normal flow')],
    ['Spacing', esc(v.spacing.map((x) => x + 'px').join(', ')) || '—'],
    [
      'Navigation',
      esc(v.navLinks) +
        (v.navLinks === 1 ? ' link' : ' links') +
        (v.menu ? ' + menu' : ''),
    ],
    [
      'Action sample',
      v.action
        ? esc(v.action.label) + ' · ' + esc(v.action.height) + 'px tall'
        : 'None detected',
    ],
  ]
  return `<div class="row between"><b>Design analysis</b><small>${esc(new Date(a.capturedAt).toLocaleDateString())}</small></div>
 <div class="swatchRow">${v.palette.map((c) => '<span><i style="background:' + esc(c) + '"></i>' + esc(c) + '</span>').join('')}</div>
 <div class="webMetrics">${details.map(([label, value]) => '<div><small>' + label + '</small>' + value + '</div>').join('')}</div>
 <details><summary>Responsive changes &amp; design suggestions</summary>
 ${a.changes.length ? a.changes.map((c) => '<p>' + esc(c) + '</p>').join('') : '<p>No major changes detected in the sampled layout.</p>'}
 <b>Ideas to test</b>${a.ideas.map((c) => '<p>' + esc(c) + '</p>').join('')}
 <small>Estimated from visible styles in the first viewport. Verify these patterns against the screenshots.</small></details>`
}
function referenceScope(f) {
  const selected = new FormData(f).getAll('frame').filter(Boolean)
  return selected.length > 1
    ? { frames: selected }
    : { frame: selected[0] || '' }
}
function captureDialog() {
  const options = doc.nodes
    .filter((n) => n.type === 'frame')
    .map(
      (f) =>
        '<option value="' +
        esc(f.id) +
        '">' +
        esc(f.name || f.id) +
        '</option>',
    )
    .join('')
  modal(
    'Capture website',
    `<form id="webCapture">
 <p>Save a desktop and mobile screenshot with typography, color and layout measurements.</p>
 <label>Role<select name="role"><option value="inspiration">Inspiration</option><option value="app">Real app</option></select></label>
 <label>Website URL<input type="url" name="url" required autocomplete="off" maxlength="2048" placeholder="https://example.com"></label>
 <div class="row"><label>Use for · Ctrl/⌘ for several<select multiple name="frame"><option value="">Whole project</option>${options}</select></label>
 <label>Focus<input name="focus" maxlength="200" placeholder="e.g. Navigation"></label></div>
 <label>Guidance for agents<textarea name="notes" maxlength="8000" rows="3" placeholder="What should carry over to your design?"></textarea></label>
 <small>Use a public URL without credentials. Both visits use fresh browser sessions.</small>
 <p id="webStatus" role="status"></p>
 <button class="primary">Capture both views</button></form>`,
  )
  const f = $('#webCapture'),
    button = f.querySelector('button'),
    status = $('#webStatus')
  f.elements.url.focus()
  f.onsubmit = async (e) => {
    e.preventDefault()
    if (button.disabled) return
    const payload = {
      ...Object.fromEntries(new FormData(f)),
      ...referenceScope(f),
      revision: doc.revision,
    }
    if (payload.frames) delete payload.frame
    button.disabled = true
    status.textContent = 'Loading both views and measuring visible styles…'
    button.textContent = 'Capturing…'
    const controller = new AbortController()
    const stop = () => controller.abort()
    dlg.addEventListener('close', stop, { once: true })
    try {
      const response = await studioFetch('/capture-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const result = await response.json()
      if (!response.ok) throw Error(result.error)
      const current = await compactDoc('/doc?compact')
      if (!f.isConnected || !dlg.open) return
      doc = current
      $('#refScope').value = ''
      $('#refSearch').value = ''
      refresh()
      const ref = doc.references.find((r) => r.id === result.reference.id)
      if (ref) editReference(ref)
      else dlg.close()
    } catch (err) {
      status.textContent = err.message
      button.disabled = false
      button.textContent = 'Try again'
    } finally {
      dlg.removeEventListener('close', stop)
    }
  }
}

function preferenceList() {
  const canEdit = document.body.dataset.role !== 'viewer'
  return (
    (E.preferenceConflicts(doc).length
      ? '<p>Review overlapping preferences before drawing. Check the latest direction and frame exceptions.</p>'
      : '') +
    E.preferencesFor(doc)
      .map(
        (
          p,
        ) => `<div class="tastePin"><small>${p.stance === 'keep' ? 'Keep' : 'Avoid'} · ${esc(p.aspect || 'Design')} · ${esc(get(p.frame)?.name || 'Project')}</small>
 <p>${esc(p.feedback)}</p>
 ${p.reference ? `<small>${esc(doc.references.find((r) => r.id === p.reference)?.name)}</small>` : ''}
 ${canEdit ? `<button data-forget="${esc(p.id)}">Forget</button>` : ''}</div>`,
      )
      .join('') +
    (canEdit ? '<button id="addPreference">Save preference</button>' : '')
  )
}
function recordPreference(reference, frame, viewport = 'desktop') {
  let region
  const older = (doc.references || []).filter(
    (r) => r.id !== reference?.id && r.status !== 'superseded',
  )
  dlg.classList.remove('comparisonView', 'referenceView')
  modal(
    reference ? 'Pin a detail' : 'Save design preference',
    `<form id="pinDetail">
 ${
   reference
     ? `<b>${esc(reference.name)}</b>${reference.image ? `<div><small>Drag to mark a region · ${viewport}</small><div id="pinArea"><img src="${refImage(reference, viewport)}" alt="Reference to mark" draggable="false"><i hidden></i></div><button type="button" id="clearRegion" hidden>Clear region</button></div>` : ''}
 ${older.length ? `<label>Replaces<select id="olderSource"><option value="">Keep other sources active</option>${older.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</select></label>` : ''}`
     : ''
 }
 <label>Apply to<select name="frame"><option value="">Whole project</option>${doc.nodes
   .filter((n) => n.type === 'frame')
   .map(
     (n) =>
       `<option value="${esc(n.id)}" ${frame === n.id ? 'selected' : ''}>${esc(n.name || n.id)}</option>`,
   )
   .join('')}</select></label>
 <div class="row"><label>Direction<select name="stance"><option value="keep">Keep</option><option value="avoid">Avoid</option></select></label>
 <label>Detail<select name="aspect">${['Type scale', 'Spacing', 'Hierarchy', 'Color', 'Motion', 'Interaction', 'Composition', 'Other'].map((s) => '<option>' + s + '</option>').join('')}</select></label></div>
 <label>What should carry over?<textarea name="feedback" required maxlength="1200" rows="4" placeholder="Keep how the menu opens in place. Use our existing colors."></textarea></label>
 <button class="primary">Save preference</button></form>`,
  )
  const form = $('#pinDetail')
  const area = $('#pinArea')
  if (area) {
    const box = area.querySelector('i')
    let start
    function point(e) {
      const rect = area.getBoundingClientRect()
      const clamp = (x) => Math.max(0, Math.min(1, x))
      return {
        x: clamp((e.clientX - rect.left) / rect.width),
        y: clamp((e.clientY - rect.top) / rect.height),
      }
    }
    area.onpointerdown = (e) => {
      start = point(e)
      area.setPointerCapture(e.pointerId)
    }
    area.onpointermove = (e) => {
      if (!start) return
      const end = point(e)
      const x = Math.min(start.x, end.x),
        y = Math.min(start.y, end.y),
        w = Math.abs(start.x - end.x),
        h = Math.abs(start.y - end.y)
      if (w < 0.01 || h < 0.01) return
      region = { x, y, w, h, viewport }
      box.hidden = $('#clearRegion').hidden = false
      Object.assign(box.style, {
        left: x * 100 + '%',
        top: y * 100 + '%',
        width: w * 100 + '%',
        height: h * 100 + '%',
      })
    }
    area.onpointerup = area.onpointercancel = () => {
      start = null
    }
    $('#clearRegion').onclick = () => {
      region = undefined
      box.hidden = $('#clearRegion').hidden = true
    }
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    const supersedes = $('#olderSource')?.value
    if (
      await apply([
        {
          op: 'preference',
          region,
          supersedes,
          id: 'pref_' + crypto.randomUUID(),
          ...Object.fromEntries(new FormData(form)),
          ...(reference ? { reference: reference.id } : {}),
        },
        ...(supersedes
          ? [
              {
                op: 'editReference',
                id: supersedes,
                props: { status: 'superseded' },
              },
            ]
          : []),
      ])
    )
      dlg.close()
  }
}
function screenComparison(blind = false) {
  const frames = doc.nodes.filter((n) => n.type === 'frame' && !n.hidden)
  const refs = (doc.references || []).filter(
    (r) => r.image && r.status !== 'superseded',
  )
  const current = frames.find((n) => n.id === target()?.id) || frames[0]
  if (!current || (blind && !refs.length && frames.length < 2))
    return notify(
      'Choose a visible frame and a second screen for a blind comparison.',
    )
  const options = (list) =>
    list
      .map(
        (n) => `<option value="${esc(n.id)}">${esc(n.name || n.id)}</option>`,
      )
      .join('')
  const inScope = (r, id) => !E.scopes(r).length || E.scopes(r).includes(id)
  const candidates = (id) =>
    refs
      .filter((r) => inScope(r, id))
      .sort(
        (a, b) => Number(!!E.scopes(b).length) - Number(!!E.scopes(a).length),
      )
  const reference = blind
    ? refs.find((r) => r.role !== 'app') || refs[0]
    : candidates(current.id).find((r) => r.role !== 'app')
  dlg.classList.add('comparisonView')
  modal(
    blind ? 'Blind comparison' : 'Compare screens',
    `<div id="compareTools">
 ${blind ? '' : `<label>Real app<select id="appSource"><option value="">No app</option><option value=":local">Local screenshot…</option></select></label><input type="file" id="localApp" aria-label="Local app screenshot" accept="image/png,image/jpeg,image/webp,image/gif" hidden>`}
 <label>Forma frame<select id="frameSource">${options(frames)}</select></label>
 <label>${blind ? 'Compare with' : 'Reference'}<select id="refSource">${blind ? options(refs) + options(frames) : ''}</select></label>
 <label>Width<input id="screenWidth" type="number" min="240" max="1920" value="390" step="1"></label>
 <div class="row"><button data-preset="390">Phone</button><button data-preset="1440">Desktop</button></div>
 ${blind ? '<button class="primary" id="startBlind">Compare both orders</button>' : ''}</div>
 <div id="compareStatus" class="row between"><span role="status"></span><button id="zoomCompare">100%</button></div>
 <div id="reviewWorkspace"><div id="screenStrip"></div>${blind ? '' : '<section id="reviewPanel" aria-label="Comparison findings" hidden></section>'}</div><div id="compareChoice"  class="row"></div>`,
  )
  const tools = $('#compareTools'),
    strip = $('#screenStrip'),
    status = $('#compareStatus span'),
    choice = $('#compareChoice')
  const width = $('#screenWidth'),
    source = $('#refSource'),
    dest = $('#frameSource'),
    file = $('#localApp'),
    real = $('#appSource')
  dest.value = current.id
  function selectSources() {
    const eligible = candidates(dest.value)
    const local = real.value === ':local'
    real.options.length = 2
    real.insertAdjacentHTML('beforeend', options(eligible))
    source.innerHTML =
      '<option value="">No reference</option>' + options(eligible)
    const pins = E.preferencesFor(doc, dest.value)
    real.value = local
      ? ':local'
      : ComparisonReview.pick(eligible, dest.value, pins, true)?.id || ''
    source.value =
      ComparisonReview.pick(eligible, dest.value, pins, false)?.id || ''
  }
  if (blind)
    source.value = reference?.id || frames.find((n) => n.id !== current.id).id
  else selectSources()
  let tick = 0
  async function draw() {
    const ticket = ++tick,
      w = Number(width.value),
      h = w <= 650 ? 844 : 900,
      view = w <= 650 ? 'mobile' : 'desktop'
    const frame = dest.value,
      ref = refs.find((r) => r.id === source.value)
    strip.replaceChildren()
    choice.replaceChildren()
    status.textContent = ''
    const panel = $('#reviewPanel')
    if (panel) {
      panel.hidden = true
      panel.replaceChildren()
    }
    $('#reviewModes')?.remove()
    if (file) file.hidden = real.value !== ':local'
    if (!Number.isInteger(w) || w < 240 || w > 1920) {
      status.textContent = 'Use a width from 240 to 1920 px.'
      return
    }
    if (
      !blind &&
      ((!real.value && !ref) || (real.value === ':local' && !file.files.length))
    ) {
      status.textContent =
        'Choose a reference, saved app capture or local screenshot. Local files stay in this dialog.'
      return
    }
    if (blind ? frame === source.value : real.value === source.value) {
      status.textContent = 'Choose different screens.'
      return
    }
    try {
      status.textContent = 'Rendering…'
      const revision = doc.revision
      const assets = await previewAssets()
      function screen(id) {
        const prepared = E.layout(doc, { frame: id, width: w, height: h })
        const svg = E.svg(doc, id, assets, false, prepared).replace(
          /<foreignObject[\s\S]*?<\/foreignObject>/g,
          '',
        )
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      }
      const from = (r) => refImage(r, r.analysis ? view : 'desktop')
      const urls = [screen(frame)]
      if (ref || blind) urls.push(ref ? from(ref) : screen(source.value))
      const flip = blind && !!(crypto.getRandomValues(new Uint8Array(1))[0] & 1)
      if (flip) urls.reverse()
      if (!blind && real.value)
        urls.unshift(
          real.value !== ':local'
            ? from(refs.find((r) => r.id === real.value))
            : (await readReference(file.files[0])).src,
        )
      const names = blind
        ? ['A', 'B']
        : [
            ...(real.value ? ['Real app'] : []),
            'Forma frame',
            ...(ref ? ['Reference'] : []),
          ]
      const images = await Promise.all(
        urls.map(async (src) => {
          const img = new Image()
          img.src = src
          await img.decode()
          return img
        }),
      )
      if (ticket !== tick || !strip.isConnected) return
      if (revision !== doc.revision)
        throw Error('The board changed. Select the frame again.')
      strip.style.setProperty('--columns', images.length)
      strip.style.setProperty('--width', w + 'px')
      strip.style.setProperty('--ratio', w + '/' + h)
      strip.style.setProperty('--fit', `calc((66dvh - 50px) * ${w / h})`)
      const mismatch = images.some((img) => img.naturalWidth !== w)
      status.textContent =
        w +
        ' × ' +
        h +
        ' px · ' +
        (mismatch && !blind
          ? 'Scaled sources marked below. Recapture at matching width for exact type.'
          : 'Move across the screens to align baselines.')
      images.forEach((img, i) => {
        const figure = document.createElement('figure')
        figure.innerHTML = `<figcaption>${names[i]}${blind ? '' : `<small>${img.naturalWidth} × ${img.naturalHeight}${img.naturalWidth !== w ? ' · scaled' : ''}</small>`}</figcaption><div><i></i></div>`
        img.alt = names[i]
        const area = figure.lastElementChild
        area.append(img)
        area.onpointermove = (e) => {
          const y =
            (e.clientY - area.getBoundingClientRect().top) / area.clientWidth
          strip.style.setProperty('--guide', (100 * y * w) / h + '%')
          strip.dataset.y = Math.round(y * w) + ' px'
          for (const guide of strip.querySelectorAll('i'))
            guide.textContent = strip.dataset.y
        }
        strip.append(figure)
      })
      if (!blind) {
        comparisonPanel({
          strip,
          panel,
          images,
          w,
          h,
          frame,
          ref,
          view,
          app: !!real.value,
          revision,
        })
      }
      if (blind) {
        tools.hidden = true
        const revision = doc.revision
        choice.setAttribute('aria-live', 'polite')
        function vote(first) {
          choice.innerHTML =
            '<span>Round ' +
            (first ? 2 : 1) +
            ' of 2 · Which is clearer?</span><button>A</button><button>B</button><button>Tie</button>'
          for (const [index, button] of [
            ...choice.querySelectorAll('button'),
          ].entries())
            button.onclick = () => {
              if (ticket !== tick) return
              if (revision !== doc.revision) {
                tools.hidden = false
                choice.textContent =
                  'The board changed. Start a fresh comparison.'
                return
              }
              const pick = index === 2 ? 'tie' : index + 1
              if (!first) {
                // Keep the same two rendered images and swap only their positions.
                const areas = strip.querySelectorAll('figure > div')
                areas[0].append(images[1])
                areas[1].append(images[0])
                images[0].alt = 'B'
                images[1].alt = 'A'
                strip.scrollLeft = 0
                vote(pick)
                return
              }
              const result = E.orderCheck(first, pick)
              tools.hidden = false
              const label = (x) => (x === 1 ? 'A' : x === 2 ? 'B' : 'Tie')
              const outcome = result.inconsistent
                ? 'Inconsistent votes · No winner'
                : result.winner
                  ? 'Your pick · ' + label(3 - result.winner)
                  : 'Tie'
              choice.textContent =
                outcome +
                '   /   Votes · ' +
                label(first) +
                ' then ' +
                label(pick) +
                '   /   Forma frame now · ' +
                (flip ? 'A' : 'B') +
                '   /   No preference saved.'
              if (result.winner && document.body.dataset.role !== 'viewer') {
                const pin = document.createElement('button')
                pin.textContent = 'Save a preference'
                pin.onclick = () => recordPreference(ref, frame)
                choice.append(pin)
              }
            }
        }
        vote()
      }
    } catch (err) {
      if (ticket === tick) status.textContent = err.message
    }
  }
  for (const b of tools.querySelectorAll('[data-preset]'))
    b.onclick = () => {
      width.value = b.dataset.preset
      if (!blind) draw()
    }
  $('#zoomCompare').onclick = (e) => {
    e.currentTarget.textContent = strip.classList.toggle('actual')
      ? 'Fit'
      : '100%'
  }
  if (blind) $('#startBlind').onclick = draw
  else {
    tools.onchange = (e) => {
      if (e.target === dest) selectSources()
      draw()
    }
    draw()
  }
}

function comparisonPanel({
  strip,
  panel,
  images,
  w,
  h,
  frame,
  ref,
  view,
  app,
  revision,
}) {
  const roles = [
    ...(app ? ['app'] : []),
    'frame',
    ...(ref ? ['reference'] : []),
  ]
  const frameIndex = roles.indexOf('frame')
  const figures = Array.from(strip.children)
  const sources = images.map((img) => ({
    width: img.naturalWidth,
    height: img.naturalHeight,
    offset: 0,
    cropped: (img.naturalHeight * w) / img.naturalWidth > h + 0.5,
  }))
  const normalized = images.map((img) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, (img.naturalHeight * w) / img.naturalWidth)
    return { ctx }
  })
  const pins = ref
    ? E.preferencesFor(doc, frame).filter((p) => p.reference === ref.id)
    : []
  const layers = ComparisonReview.layers(
    E,
    E.layout(doc, { frame, width: w, height: h }),
    frame,
  )
  const refView = ref?.analysis ? view : 'desktop'
  const { critique, proof } = ComparisonReview.read(normalized, sources, w, h, {
    roles,
    layers,
    view: refView,
    pins,
    capture: ref?.analysis?.[refView],
    proof: app,
  })
  const { implementation: diff, reference: study, frameFindings } = critique
  const modes = document.createElement('div')
  modes.id = 'reviewModes'
  modes.innerHTML =
    '<button data-view="side">Side by side</button><button data-view="overlay">Overlay</button>' +
    (app ? '<button data-view="changes">Changes</button>' : '') +
    '<label hidden>Opacity <input type="range" aria-label="Overlay opacity" min="0" max="100" value="50"></label>'
  $('#compareStatus').prepend(modes)
  const slider = modes.querySelector('input')
  const focus = figures[frameIndex].lastElementChild
  const caption = figures[frameIndex].firstElementChild
  const title = caption.firstChild.textContent
  const blend = normalized[app ? 0 : 1].ctx.canvas
  let mode, selected
  function mark() {
    for (const old of strip.querySelectorAll('.regionMark')) old.remove()
    if (!selected) return
    const { bounds: b, role } = selected
    for (const [i, f] of figures.entries()) {
      if (
        f.hidden ||
        (role === 'reference'
          ? roles[i] !== 'reference'
          : roles[i] === 'reference' ||
            (role === 'frame' && roles[i] !== 'frame'))
      )
        continue
      const mark = document.createElement('span')
      mark.className = 'regionMark'
      Object.assign(mark.style, {
        left: (b.x * 100) / w + '%',
        top: (b.y * 100) / h + '%',
        width: (b.w * 100) / w + '%',
        height: (b.h * 100) / h + '%',
      })
      f.lastElementChild.append(mark)
    }
  }
  function display(next) {
    mode = next
    const side = mode === 'side'
    strip.style.setProperty('--columns', side ? roles.length : 1)
    for (const [i, f] of figures.entries()) f.hidden = !side && frameIndex !== i
    slider.parentElement.hidden = mode !== 'overlay'
    blend.remove()
    proof?.remove()
    if (mode === 'overlay') focus.append(blend)
    if (mode === 'changes') focus.append(proof)
    caption.firstChild.textContent = side
      ? title
      : mode === 'overlay'
        ? app
          ? 'App over Forma'
          : 'Reference over Forma'
        : 'App changes · pink'
    for (const b of modes.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.view === mode))
    mark()
  }
  slider.oninput = () => (blend.style.opacity = slider.value / 100)
  slider.oninput()
  for (const b of modes.querySelectorAll('button'))
    b.onclick = () => display(b.dataset.view)
  display('side')
  panel.hidden = false
  const tabs = document.createElement('div'),
    body = document.createElement('div')
  tabs.className = 'reviewTabs'
  body.className = 'reviewDetails'
  panel.append(tabs, body)
  function line(text, tag = 'p') {
    const el = document.createElement(tag)
    el.textContent = text
    body.append(el)
    return el
  }
  function finding(f, role = 'app') {
    const b =
      f.bounds || layers.find((l) => l.id === f.id && l.instance === f.instance)
    const row = line('', b ? 'button' : 'article')
    const title = document.createElement('b')
    title.textContent = f.evidence
    const detail = document.createElement('span')
    detail.textContent = f.repair
    row.append(title, detail)
    if (!b) return
    row.setAttribute('aria-pressed', 'false')
    row.onclick = () => {
      const on = row.getAttribute('aria-pressed') === 'true'
      for (const r of body.querySelectorAll('button'))
        r.setAttribute('aria-pressed', 'false')
      row.setAttribute('aria-pressed', String(!on))
      selected = on ? null : { bounds: b, role }
      if (role === 'reference') display('side')
      mark()
      if (!on && strip.classList.contains('actual'))
        strip
          .querySelector('.regionMark')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  function tab(name, draw) {
    const button = document.createElement('button')
    button.textContent = name
    button.onclick = () => {
      selected = null
      mark()
      for (const b of tabs.children)
        b.setAttribute('aria-pressed', String(b === button))
      body.replaceChildren()
      body.scrollTop = 0
      draw()
      line('Revision ' + revision + ' · ' + w + ' × ' + h + ' px', 'small')
    }
    tabs.append(button)
  }
  if (diff)
    tab('App drift', () => {
      line(
        diff.comparedPixels
          ? (diff.changedPixels && diff.changedPct === 0
              ? '<0.01'
              : diff.changedPct) + '% changed'
          : 'No overlap',
        'h3',
      )
      line(diff.coveragePct + '% shared area · RGB threshold 24')
      for (const warning of critique.warnings)
        line(warning, 'div').className = 'comparisonWarning'
      if (diff.findings.length) {
        line(
          'Select a region to locate it. Check the state and scroll position before editing.',
        )
        for (const f of diff.findings) finding(f)
      } else if (diff.changedPixels)
        line('No clear layer correction. Inspect the changes at full size.')
      else if (diff.comparedPixels)
        line(
          'No changes above the threshold in the shared area. Test interactions separately.',
        )
    })
  if (study)
    tab('Reference', () => {
      line(ref.name, 'h3')
      if (ref.focus || ref.notes)
        line([ref.focus, ref.notes].filter(Boolean).join(' · '))
      for (const pin of pins) {
        const area = study.regions?.find((r) => r.id === pin.id)
        finding(
          {
            bounds: area?.bounds,
            evidence:
              (pin.stance === 'avoid' ? 'Avoid' : 'Keep') +
              ' · ' +
              (pin.aspect || 'Detail'),
            repair: [
              pin.feedback,
              area?.unavailable,
              area?.emphasis?.state === 'localized'
                ? 'Strongest contrast in this crop lies at the ' +
                  area.emphasis.location +
                  '.'
                : '',
              area?.clipped ? 'Partly cropped' : '',
            ]
              .filter(Boolean)
              .join(' '),
          },
          'reference',
        )
      }
      const swatches =
        study.regions?.find((p) => p.colors?.length)?.colors || study.colors
      if (swatches?.length) {
        line(
          study.regions?.some((p) => p.colors === swatches)
            ? 'First visible pin · similar frame fills'
            : 'Reference · similar frame fills',
          'b',
        )
        for (const s of swatches) {
          const row = line('', 'div')
          row.className = 'colorTrace'
          const chip = document.createElement('span')
          chip.style.backgroundColor = s.color
          const name = document.createElement('span')
          name.textContent =
            s.similarFills.map((l) => l.id).join(', ') || 'No close fill'
          row.append(chip, s.color, name)
        }
      }
      line(study.interpretation || 'No shared crop. Check the source image.')
      for (const f of study.observations) finding(f, 'reference')
    })
  tab('Frame', () => {
    line('Hierarchy & spacing', 'h3')
    if (!frameFindings.length)
      line(
        'No local flags for type contrast, alignment or repeated panels. Check what draws your eye first and whether it supports the task.',
      )
    for (const f of frameFindings) finding(f, 'frame')
    line(
      'Use Coach and Play to check other widths, interaction states and accessibility.',
    )
  })
  tabs.firstChild.click()
}
