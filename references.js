// The library uses lightweight metadata. Image bytes travel only on import,
// explicit image requests and full-document exports.
function refImage(r) {
  return '/reference?id=' + encodeURIComponent(r.id) + '&v=' + doc.revision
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
  ).filter((r) => scope.value !== '*' || !r.frame)
  list.innerHTML = matches.length
    ? matches
        .map(
          (r) => `<button class="refCard" data-reference="${esc(r.id)}">
 ${r.image ? `<img loading="lazy" alt="" src="${refImage(r)}">` : ''}
 <b>${esc(r.name)}</b><small>${esc([r.focus, get(r.frame)?.name || 'Project'].filter(Boolean).join(' · '))}</small>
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
  const current = r?.frame || target()?.id
  const existing = !!r
  const preview = r?.image
    ? `<section id="referenceArt">
 <div class="row between refControls"><div class="row"><button type="button" data-mode="original" aria-pressed="true">Original</button>
 ${compare ? '<button type="button" data-mode="pair">Compare</button><button type="button" data-mode="overlay">Overlay</button>' : ''}</div>
 <button type="button" id="actual" title="Toggle actual size">${ic('ZoomIn')}<span>100%</span></button></div>
 <div id="refStage" data-mode-active="original"><div class="refPane"><img alt="Design reference" src="${refImage(r)}"></div><div class="refPane" id="compareFrame" hidden></div></div>
 <div class="row between" id="refBelow"><small id="dimensions"></small>
 <select aria-label="Compare with frame" id="compareSelect" hidden>${options}</select>
 <label hidden id="blend">Reference opacity<input type="range" min="0" max="100" value="50" aria-label="Reference opacity"></label></div></section>`
    : ''
  dlg.classList.toggle('referenceView', !!r?.image)
  modal(
    existing ? 'Design reference' : 'Add link or note',
    `${preview}<form id="refForm">
 <label>Name<input name="name" required maxlength="200" placeholder="e.g. Checkout summary" value="${esc(r?.name)}"></label>
 <label>Use for<select name="frame"><option value="">Whole project</option>${options}</select></label>
 <label>Focus<input name="focus" list="aspects" maxlength="200" placeholder="Layout, color, navigation…" value="${esc(r?.focus)}"></label>
 <datalist id="aspects">${['Layout', 'Typography', 'Color', 'Navigation', 'Interaction', 'Imagery', 'Spacing'].map((x) => '<option>' + x + '</option>').join('')}</datalist>
 <label>Guidance for agents<textarea rows="5" name="notes" maxlength="8000" placeholder="Keep the clear hierarchy. Use our own type scale and colors.">${esc(r?.notes)}</textarea></label>
 <label>Source<input name="source" type="text" maxlength="2048" placeholder="URL, book or design system" value="${esc(r?.source)}"></label>
 ${r?.origin ? '<small class="refOrigin">' + esc(r.origin) + '</small>' : ''}
 <div id="refError"  role="alert"></div>
 <div class="row between">${existing ? btn('Trash2', 'Remove reference', 'id="removeRef" type="button"') : '<span></span>'}<button class="primary" type="submit">${existing ? 'Save changes' : 'Add reference'}</button></div></form>`,
  )
  const form = $('#refForm')
  form.elements.frame.value = r?.frame || ''
  form.onsubmit = async (e) => {
    e.preventDefault()
    const props = Object.fromEntries(
      [...new FormData(form)].map(([k, v]) => [k, v.trim()]),
    )
    const op = existing
      ? { op: 'editReference', id: r.id, props }
      : {
          op: 'addReference',
          reference: { id: 'ref_' + crypto.randomUUID(), ...props },
        }
    // Rebase on unrelated agent edits while protecting changes to this reference.
    const latest = await (await fetch('/doc?compact')).json()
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
