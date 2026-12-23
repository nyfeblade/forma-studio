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
  count.textContent = refs.length
  count.hidden = !refs.length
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
  ).filter((r) => scope.value !== '*' || !E.scopes(r).length)
  list.innerHTML = matches.length
    ? matches
        .map(
          (r) => `<button class="refCard" data-reference="${esc(r.id)}">
 ${r.analysis ? `<div class="pairedThumb"><img loading="lazy" src="${refImage(r)}" alt="Desktop"><img loading="lazy" src="${refImage(r, 'mobile')}" alt="Mobile"></div>` : r.image ? `<img loading="lazy" alt="" src="${refImage(r)}">` : ''}
 <b>${esc(r.name)}</b><small>${esc(
   [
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
 <label>Source<input name="source" ${r?.analysis ? 'readonly' : ''} type="text" maxlength="2048" placeholder="URL, book or design system" value="${esc(r?.source)}"></label>
 ${r?.origin ? '<small class="refOrigin">' + esc(r.origin) + '</small>' : ''}
 <div id="refError"  role="alert"></div>
 <div class="row between">${existing ? btn('Trash2', 'Remove reference', 'id="removeRef" type="button"') : '<span></span>'}<button class="primary" type="submit">${existing ? 'Save changes' : 'Add reference'}</button></div></form>`,
  )
  const form = $('#refForm')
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
        confirm('Remove this reference from the project?') &&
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
