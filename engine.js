;(function (root) {
  const L =
    typeof module !== 'undefined' ? require('./layout') : root.FormaLayout
  const T =
    typeof module !== 'undefined' ? require('./tokens') : root.FormaTokens
  const clone = structuredClone,
    escape = (s) =>
      String(s ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
  const types =
    'page frame group rect ellipse text path image component instance html'.split(
      ' ',
    )
  // Only index immutable reads and materialized layouts. Mutable edit batches
  // build their own fresh index once validation starts.
  const indices = new WeakMap()
  const children = (d, id) =>
    indices.has(d)
      ? indices.get(d).get(id) || []
      : d.nodes.filter((n) => n.parent === id)
  function index(d) {
    const groups = new Map()
    for (const n of d.nodes) {
      if (!groups.has(n.parent)) groups.set(n.parent, [])
      groups.get(n.parent).push(n)
    }
    indices.set(d, groups)
    return d
  }
  // Reference images belong to the design brief. They never become canvas nodes.
  const referenceKeys = new Set([
    'id',
    'name',
    'src',
    'source',
    'notes',
    'frame',
    'frames',
    'focus',
    'origin',
    'analysis',
    'mobileSrc',
    'status',
    'role',
  ])
  function validateReferences(d, ids) {
    if (d.references === undefined) return
    if (!Array.isArray(d.references)) throw Error('Expected a reference list')
    const keys = new Set()
    let total = 0
    for (const r of d.references) {
      if (
        !r ||
        typeof r.id !== 'string' ||
        !/^[a-zA-Z][\w-]{0,99}$/.test(r.id) ||
        keys.has(r.id) ||
        ids.has(r.id)
      )
        throw Error(
          ids.has(r?.id)
            ? 'Layer ID ' +
                r.id +
                ' is already used by a reference. Rename the new layer and its links.'
            : 'Invalid or duplicate reference ID',
        )
      keys.add(r.id)
      if (r.role !== undefined && !['app', 'inspiration'].includes(r.role))
        throw Error('Choose app or inspiration.')
      if (
        r.status !== undefined &&
        !['active', 'superseded'].includes(r.status)
      )
        throw Error('Choose active or superseded for reference status.')
      for (const [k, v] of Object.entries(r)) {
        if (k === 'analysis') continue
        if (k === 'frames') {
          if (
            !Array.isArray(v) ||
            v.some((f) => ids.get(f)?.type !== 'frame') ||
            new Set(v).size !== v.length ||
            (r.frame && v.length)
          )
            throw Error('Provide unique frame IDs or one frame.')
          continue
        }
        if (
          !referenceKeys.has(k) ||
          typeof v !== 'string' ||
          (k !== 'src' &&
            k !== 'mobileSrc' &&
            v.length > (k === 'notes' ? 8000 : k === 'source' ? 2048 : 200))
        )
          throw Error('Invalid reference field ' + k)
      }
      if (!r.name?.trim() || !(r.src || r.notes?.trim() || r.source))
        throw Error('Include a reference name and an image, source or note.')
      if (r.frame && ids.get(r.frame)?.type !== 'frame')
        throw Error('Unknown reference frame ' + r.frame)
      if (
        r.source &&
        /^[a-z]+:/i.test(r.source) &&
        !/^https?:\/\//i.test(r.source)
      )
        throw Error('Use HTTP or HTTPS for a source link.')
      if (r.source && /^https?:\/\//i.test(r.source)) {
        const u = new URL(r.source)
        if (u.username || u.password)
          throw Error('Remove credentials from the reference URL.')
      }
      if ('analysis' in r || 'mobileSrc' in r) {
        const info = r.analysis
        if (
          !r.src ||
          !r.mobileSrc ||
          !r.source ||
          !info?.desktop ||
          !info?.mobile ||
          typeof info.capturedAt !== 'string' ||
          !Array.isArray(info.ideas) ||
          !Array.isArray(info.changes) ||
          JSON.stringify(info).length > 18000
        )
          throw Error('Incomplete URL capture.')
        for (const v of [info.desktop, info.mobile]) {
          if (
            !Array.isArray(v.spacing) ||
            !Array.isArray(v.layouts) ||
            !Array.isArray(v.radii) ||
            !Array.isArray(v.palette) ||
            !v.palette.every(
              (c) => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c),
            ) ||
            !Number.isFinite(v.width) ||
            !Number.isFinite(v.height) ||
            !v.body
          )
            throw Error('Malformed capture measurements.')
        }
      }
      for (const imageData of [r.src, r.mobileSrc].filter(Boolean)) {
        if (imageData.length > 8388650)
          throw Error('Each reference must be at most 6 MiB.')
        if (
          !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(
            imageData,
          )
        )
          throw Error('Use PNG, JPEG, WebP or GIF for references.')
        const [prefix, data] = imageData.split(',')
        const header = atob(data.slice(0, 24))
        if (
          data.length % 4 !== 0 ||
          !{
            'data:image/png;base64': header.startsWith('\x89PNG\r\n\x1a\n'),
            'data:image/jpeg;base64': header.startsWith('\xff\xd8\xff'),
            'data:image/webp;base64':
              header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP',
            'data:image/gif;base64': /^GIF8[79]a/.test(header),
          }[prefix]
        )
          throw Error('Invalid reference image header.')
        total += imageData.length
      }
    }
    if (total > 26_700_000)
      throw Error('Reference library exceeds 20 MB. Remove or resize an image.')
  }
  // Search observed values. JSON keys would match absent features like menu:false.
  function analysisText(a) {
    if (!a) return ''
    const words = [
      'website desktop mobile',
      a.capturedAt,
      ...a.changes,
      ...a.ideas,
    ]
    for (const v of [a.desktop, a.mobile]) {
      words.push(
        v.title,
        v.url,
        v.theme,
        v.background,
        ...v.palette,
        ...v.layouts,
        v.width + 'px',
        v.height + 'px',
        v.navLinks ? 'navigation links' : '',
        v.menu ? 'menu' : '',
        v.mediaPercent ? 'media ' + v.mediaPercent + '%' : '',
        v.overflow ? 'overflow' : '',
      )
      for (const t of [v.heading, v.body].filter(Boolean)) {
        words.push(
          t === v.heading ? 'heading' : 'body',
          t.family,
          t.size + 'px',
          t.weight,
          t.align,
          t.lineHeight,
          t.color,
          t.text,
        )
      }
      if (v.action)
        words.push(
          'action',
          v.action.kind,
          v.action.label,
          v.action.background,
          v.action.height + 'px',
          v.action.radius,
        )
      if (v.spacing.length)
        words.push('spacing', ...v.spacing.map((x) => x + 'px'))
      if (v.radii.length) words.push('radius', ...v.radii.map((x) => x + 'px'))
    }
    return words.join(' ')
  }
  const scopes = (r) =>
    r?.frames?.length ? r.frames : r?.frame ? [r.frame] : []
  function referenceList(d, frame, query = '') {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (d.references || [])
      .filter((r) => {
        if (frame && scopes(r).length && !scopes(r).includes(frame))
          return false
        if (!terms.length) return true
        const scope = scopes(r).length
          ? scopes(r)
              .map((id) => id + ' ' + d.nodes.find((n) => n.id === id)?.name)
              .join(' ')
          : 'Project'
        const text = [
          r.id,
          r.name,
          r.source,
          r.origin,
          r.focus,
          r.notes,
          analysisText(r.analysis),
          r.frame,
          scope,
        ]
          .join(' ')
          .toLowerCase()
        return terms.every((term) => text.includes(term))
      })
      .map(({ src, mobileSrc, ...meta }) => ({
        ...meta,
        image: !!(src || meta.image),
      }))
  }
  function preferencesFor(d, frame) {
    const active = new Set(
      (d.references || [])
        .filter((r) => r.status !== 'superseded')
        .map((r) => r.id),
    )
    return (d.preferences || [])
      .slice()
      .reverse()
      .filter(
        (p) =>
          (!p.reference || active.has(p.reference)) &&
          (!frame || !p.frame || p.frame === frame),
      )
  }
  function preferenceConflicts(d, frame) {
    const newest = preferencesFor(d, frame)
    const conflicts = []
    for (const [i, a] of newest.entries()) {
      if (!a.aspect) continue
      for (const b of newest.slice(i + 1)) {
        if (
          (a.frame && b.frame && a.frame !== b.frame) ||
          a.aspect.toLowerCase() !== b.aspect?.toLowerCase() ||
          (a.feedback === b.feedback && a.stance === b.stance)
        )
          continue
        conflicts.push({
          aspect: a.aspect,
          newer: a.id,
          older: b.id,
          scope: a.frame || b.frame || 'project',
          check:
            'Compare the intended details before drawing. A frame exception takes priority within its scope.',
        })
        if (conflicts.length === 8) return conflicts
      }
    }
    return conflicts
  }
  function validRegion(region, reference) {
    return !!(
      region &&
      reference?.src &&
      ['desktop', 'mobile'].includes(region.viewport) &&
      (region.viewport !== 'mobile' || reference.mobileSrc) &&
      ['x', 'y', 'w', 'h'].every(
        (k) => Number.isFinite(region[k]) && region[k] >= 0 && region[k] <= 1,
      ) &&
      region.w > 0 &&
      region.h > 0 &&
      region.x + region.w <= 1.000001 &&
      region.y + region.h <= 1.000001
    )
  }
  function exportDesign(doc) {
    const {
      references,
      preferences,
      flowTests,
      budget,
      supersededReferenceCount,
      preferenceConflicts: ignoredConflicts,
      comments,
      proposals,
      handoffs,
      workflow,
      ...design
    } = doc
    if (design.libraries)
      design.libraries = Object.fromEntries(
        Object.entries(design.libraries).map(([k, { baseline, ...rest }]) => [
          k,
          rest,
        ]),
      )
    if (design.assets) {
      const used = new Set(
        design.nodes.filter((n) => n.type === 'image').map((n) => n.asset),
      )
      design.assets = Object.fromEntries(
        Object.entries(design.assets).filter(([id]) => used.has(id)),
      )
    }
    return design
  }
  const fieldTypes = [
    'text',
    'email',
    'search',
    'password',
    'number',
    'tel',
    'url',
    'textarea',
    'select',
    'checkbox',
  ]
  const playTargets = ['link', 'afterLink', 'elseLink']
  function validateInteraction(n, ids) {
    const fail = (msg) => {
      throw Error(msg + ' on ' + n.id)
    }
    const key = (v) =>
      typeof v === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(v)
    if (
      n.inputType != null &&
      (n.type !== 'text' ||
        (n.inputType !== '' && !fieldTypes.includes(n.inputType)))
    )
      fail('Invalid text input')
    if (
      n.scroll != null &&
      (!['frame', 'group', 'component'].includes(n.type) ||
        !['', 'vertical', 'horizontal', 'both'].includes(n.scroll))
    )
      fail('Invalid scroll region')
    if (
      n.afterMs != null &&
      (n.type !== 'frame' ||
        !Number.isSafeInteger(n.afterMs) ||
        n.afterMs < 1 ||
        n.afterMs > 2147483647)
    )
      fail('Use a positive timer in milliseconds')
    if (n.afterLink && n.type !== 'frame') fail('Timers belong to a frame')
    for (const prop of playTargets)
      if (n[prop] && ids.get(n[prop])?.type !== 'frame')
        fail('Missing frame for ' + (prop === 'afterLink' ? 'timer' : prop))
    for (const prop of ['stateKey', 'setKey', 'matchKey'])
      if (n[prop] != null && n[prop] !== '' && !key(n[prop]))
        fail('Invalid variable name for ' + prop)
    for (const prop of ['setValue', 'errorText'])
      if (
        n[prop] != null &&
        (typeof n[prop] !== 'string' || n[prop].length > 2000)
      )
        fail('Invalid ' + prop)
    if (
      n.playTemplate != null &&
      (n.type !== 'text' ||
        typeof n.playTemplate !== 'string' ||
        n.playTemplate.length > 4096)
    )
      fail('Invalid Play template')
    if (n.required != null && typeof n.required !== 'boolean')
      fail('Invalid required flag')
    if (
      n.minLength != null &&
      (!Number.isInteger(n.minLength) || n.minLength < 0 || n.minLength > 10000)
    )
      fail('Invalid minimum length')
    if (
      n.choices != null &&
      (!Array.isArray(n.choices) ||
        n.choices.length > 200 ||
        n.choices.some(
          (v) => typeof v !== 'string' || !v.trim() || v.length > 500,
        ))
    )
      fail('Use a list of choice labels')
    if (
      n.playAction != null &&
      !['', 'submit', 'back', 'overlay', 'close', 'toggle'].includes(
        n.playAction,
      )
    )
      fail('Invalid Play action')
    const transition = (v) => ['', 'fade', 'slide', 'smart'].includes(v)
    const scalar = (v) =>
      typeof v === 'boolean' ||
      Number.isFinite(v) ||
      (typeof v === 'string' && v.length <= 4096)
    if (
      n.initialValues != null &&
      (n.type !== 'frame' ||
        typeof n.initialValues !== 'object' ||
        Array.isArray(n.initialValues) ||
        Object.keys(n.initialValues).length > 100 ||
        Object.entries(n.initialValues).some(([k, v]) => !key(k) || !scalar(v)))
    )
      fail('Use up to 100 initial frame values')
    if (n.motionKey != null && typeof n.motionKey !== 'string')
      fail('Expected a motion key')
    if (n.interactions != null) {
      let remaining = 500
      function expression(v, depth = 0) {
        if (depth > 12 || --remaining < 0) fail('Expression too complex')
        if (scalar(v)) return
        if (!v || typeof v !== 'object') fail('Invalid expression')
        if (key(v.var)) return
        const unary = ['not', 'length', 'number'].includes(v.op)
        if (
          (!unary &&
            ![
              'add',
              'subtract',
              'multiply',
              'divide',
              'min',
              'max',
              'concat',
              'eq',
              'ne',
              'lt',
              'lte',
              'gt',
              'gte',
              'and',
              'or',
            ].includes(v.op)) ||
          !Array.isArray(v.args) ||
          v.args.length !== (unary ? 1 : 2)
        )
          fail('Invalid expression operator or arguments')
        v.args.forEach((a) => expression(a, depth + 1))
      }
      if (!Array.isArray(n.interactions) || n.interactions.length > 24)
        fail('Expected up to 24 interactions')
      for (const rule of n.interactions) {
        if (
          !rule ||
          ![
            'click',
            'doubleClick',
            'hover',
            'leave',
            'press',
            'release',
            'drag',
            'key',
            'change',
          ].includes(rule.on)
        )
          fail('Unknown trigger')
        if (rule.on === 'key' && (!rule.key || typeof rule.key !== 'string'))
          fail('Choose a keyboard key')
        if (
          rule.direction &&
          !['up', 'down', 'left', 'right'].includes(rule.direction)
        )
          fail('Invalid drag direction')
        if (rule.when != null) expression(rule.when)
        for (const actions of [rule.actions, rule.else ?? []]) {
          if (!Array.isArray(actions) || actions.length > 24)
            fail('Use up to 24 actions')
          for (const a of actions) {
            if (
              !a ||
              ![
                'set',
                'navigate',
                'overlay',
                'close',
                'back',
                'scrollTo',
                'validate',
              ].includes(a.type)
            )
              fail('Unknown action')
            if (a.type === 'set') {
              if (!key(a.key)) fail('Invalid state variable')
              expression(a.value)
            }
            if (
              ['navigate', 'overlay'].includes(a.type) &&
              ids.get(a.target)?.type !== 'frame'
            )
              fail('Missing target frame')
            if (a.type === 'scrollTo' && !ids.has(a.target))
              fail('Missing scroll target')
            if (a.transition != null && !transition(a.transition))
              fail('Invalid transition')
          }
        }
      }
    }
    if (n.transition != null && !transition(n.transition))
      fail('Invalid transition')
    for (const rule of [n.branch, n.visibleWhen]) {
      if (
        rule != null &&
        (!key(rule.key) ||
          !['equals', 'notEquals', 'empty', 'filled'].includes(rule.op) ||
          (rule.value != null && typeof rule.value !== 'string'))
      )
        fail('Invalid Play condition')
    }
  }
  const blendModes = [
    'normal',
    'multiply',
    'screen',
    'overlay',
    'darken',
    'lighten',
    'color-dodge',
    'color-burn',
    'hard-light',
    'soft-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ]
  function validatePaint(n, ids) {
    const fail = (key) => {
      throw Error('Invalid ' + key + ' on ' + n.id)
    }
    if (n.blendMode != null && !blendModes.includes(n.blendMode))
      fail('blend mode')
    const lengths = (v) =>
      Array.isArray(v) &&
      v.every((x) => Number.isFinite(x) && x >= 0 && x <= 100000)
    if (n.corners != null && (!lengths(n.corners) || n.corners.length !== 4))
      fail('corner radii')
    if (
      n.strokeDash != null &&
      (!lengths(n.strokeDash) || n.strokeDash.length > 32)
    )
      fail('dash pattern')
    if (
      n.fills != null &&
      (!['rect', 'frame', 'group', 'component', 'ellipse'].includes(n.type) ||
        !Array.isArray(n.fills) ||
        n.fills.length > 16 ||
        n.fills.some(
          (v) =>
            typeof v !== 'string' ||
            !/^([#][a-fA-F0-9]{6}([a-fA-F0-9]{2})?|[$][\w-]+)$/.test(v),
        ))
    )
      fail('fill layers')
    if (n.maskId != null) {
      const m = ids.get(n.maskId)
      if (
        !m ||
        m === n ||
        m.parent !== n.parent ||
        !['rect', 'ellipse', 'path'].includes(m.type) ||
        m.maskId
      )
        fail('sibling mask')
      if (m.type === 'path') {
        const a = (m.viewBox || '0 0 24 24').trim().split(/[ ,]+/).map(Number)
        if (
          a.length !== 4 ||
          !a.every(Number.isFinite) ||
          a[2] <= 0 ||
          a[3] <= 0
        )
          fail('mask viewBox')
      }
    }
  }
  function boxShape(n) {
    const { w, h } = n
    if (!n.corners)
      return (
        '<rect width="' +
        w +
        '" height="' +
        h +
        '" rx="' +
        (n.radius || 0) +
        '"'
      )
    const [a, b, c, d] = n.corners.map((r) => Math.min(r, w / 2, h / 2))
    return (
      '<path d="M' +
      a +
      ' 0H' +
      (w - b) +
      'A' +
      b +
      ' ' +
      b +
      ' 0 0 1 ' +
      w +
      ' ' +
      b +
      'V' +
      (h - c) +
      'A' +
      c +
      ' ' +
      c +
      ' 0 0 1 ' +
      (w - c) +
      ' ' +
      h +
      'H' +
      d +
      'A' +
      d +
      ' ' +
      d +
      ' 0 0 1 0 ' +
      (h - d) +
      'V' +
      a +
      'A' +
      a +
      ' ' +
      a +
      ' 0 0 1 ' +
      a +
      ' 0Z"'
    )
  }
  // A vector clip stays in the common parent's coordinate system. It is
  // independent of the mask source's fill, stroke and layer visibility.
  function clipGeometry(n, m) {
    let t =
      'rotate(' +
      -(n.rotation || 0) +
      ' ' +
      n.w / 2 +
      ' ' +
      n.h / 2 +
      ') translate(' +
      (m.x - n.x) +
      ' ' +
      (m.y - n.y) +
      ') rotate(' +
      (m.rotation || 0) +
      ' ' +
      m.w / 2 +
      ' ' +
      m.h / 2 +
      ')'
    let el = boxShape(m)
    if (m.type === 'ellipse')
      el =
        '<ellipse cx="' +
        m.w / 2 +
        '" cy="' +
        m.h / 2 +
        '" rx="' +
        m.w / 2 +
        '" ry="' +
        m.h / 2 +
        '"'
    if (m.type === 'path') {
      const [x, y, w, h] = (m.viewBox || '0 0 24 24')
        .trim()
        .split(/[ ,]+/)
        .map(Number)
      t +=
        ' scale(' +
        m.w / w +
        ' ' +
        m.h / h +
        ') translate(' +
        -x +
        ' ' +
        -y +
        ')'
      el = '<path d="' + escape(m.path) + '"'
    }
    return el + ' transform="' + t + '"/>'
  }
  function validate(d, metrics) {
    if (d.formatVersion !== undefined && d.formatVersion !== 1)
      throw Error(
        'Unsupported project format. Update Forma to open this file. No changes saved.',
      )
    if (!Array.isArray(d.nodes) || !d.nodes.some((n) => n.type === 'page'))
      throw Error('A document needs a page')
    const ids = new Map()
    for (const n of d.nodes) {
      if (
        !/^[a-zA-Z][\w-]{0,99}$/.test(n.id) ||
        typeof n.id !== 'string' ||
        ids.has(n.id) ||
        !types.includes(n.type)
      )
        throw Error('Invalid or duplicate layer ' + n.id)
      ids.set(n.id, n)
      if (
        n.type !== 'page' &&
        (![n.x, n.y, n.w, n.h].every(Number.isFinite) || n.w <= 0 || n.h <= 0)
      )
        throw Error('Invalid bounds on ' + n.id)
      for (const k of [
        'size',
        'weight',
        'letterSpacing',
        'radius',
        'gap',
        'pad',
        'strokeWidth',
        'rotation',
        'opacity',
        'lineHeight',
      ])
        if (n[k] != null && !Number.isFinite(n[k]))
          throw Error('Invalid ' + k + ' on ' + n.id)
      if (n.gradient != null) {
        const g = n.gradient
        if (
          !['linear', 'radial'].includes(g.type) ||
          !Number.isFinite(g.angle ?? 0) ||
          !Array.isArray(g.stops) ||
          g.stops.length < 2 ||
          g.stops.some(
            (s) =>
              !Number.isFinite(s.offset) ||
              s.offset < 0 ||
              s.offset > 1 ||
              !/^([#][a-fA-F0-9]{6}([a-fA-F0-9]{2})?|[$][\w-]+)$/.test(s.color),
          )
        )
          throw Error('Invalid gradient on ' + n.id)
      }
      if (
        n.shadow != null &&
        (![n.shadow.x, n.shadow.y, n.shadow.blur].every(Number.isFinite) ||
          n.shadow.blur < 0 ||
          n.shadow.blur > 256 ||
          !/^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$/.test(n.shadow.color))
      )
        throw Error('Invalid shadow on ' + n.id)
      for (const k of ['blur', 'backdropBlur', 'focalX', 'focalY', 'cropZoom'])
        if (
          n[k] != null &&
          (!Number.isFinite(n[k]) ||
            n[k] < (k === 'cropZoom' ? 1 : 0) ||
            n[k] > (k.startsWith('focal') ? 1 : k === 'cropZoom' ? 32 : 256))
        )
          throw Error('Invalid ' + k + ' on ' + n.id)
      if (
        n.type === 'image' &&
        (n.asset != null
          ? !T.valid(n.asset) ||
            !Object.hasOwn(d.assets || {}, n.asset) ||
            n.src != null
          : !/^((?:mountains|hiker|peaks)\.webp|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/.test(
              n.src,
            ))
      )
        throw Error('Use an embedded raster image')
    }
    for (const n of d.nodes) {
      if (
        n.type === 'page'
          ? n.parent != null
          : !['frame', 'group', 'component', 'page'].includes(
              ids.get(n.parent)?.type,
            )
      )
        throw Error('Invalid parent for ' + n.id)
      if (n.type === 'instance' && ids.get(n.ref)?.type !== 'component')
        throw Error('Missing component for ' + n.id)
      validatePaint(n, ids)
      validateInteraction(n, ids)
      L.validate(n)
      if (n.runs != null) {
        if (n.type !== 'text' || !Array.isArray(n.runs) || n.runs.length > 256)
          throw Error('Invalid text runs')
        for (const r of n.runs)
          if (
            !r ||
            !Number.isInteger(r.from) ||
            !Number.isInteger(r.to) ||
            r.from < 0 ||
            r.from >= r.to ||
            ['size', 'weight', 'letterSpacing'].some(
              (k) => r[k] != null && !Number.isFinite(r[k]),
            ) ||
            r.size <= 0 ||
            r.weight < 1 ||
            r.weight > 1000 ||
            (r.fill != null && !/^#[a-f0-9]{6}$/i.test(r.fill)) ||
            ['italic', 'underline'].some(
              (k) => r[k] != null && typeof r[k] !== 'boolean',
            ) ||
            Object.keys(r).some(
              (k) =>
                ![
                  'from',
                  'to',
                  'size',
                  'weight',
                  'fill',
                  'letterSpacing',
                  'italic',
                  'underline',
                ].includes(k),
            )
          )
            throw Error('Invalid style range on ' + n.id)
      }
      if (n.type === 'instance') {
        for (const k of ['variants', 'swaps'])
          if (n[k] != null) {
            if (
              typeof n[k] !== 'object' ||
              Array.isArray(n[k]) ||
              Object.entries(n[k]).some(
                ([key, id]) =>
                  !T.valid(key) ||
                  ids.get(id)?.type !== 'component' ||
                  (k === 'swaps' && ids.get(key)?.type !== 'instance'),
              )
            )
              throw Error('Invalid ' + k + ' on ' + n.id)
          }
        if (n.variant && !Object.hasOwn(n.variants || {}, n.variant))
          throw Error('Missing variant on ' + n.id)
        if (n.variantKey && !T.valid(n.variantKey))
          throw Error('Invalid variant variable on ' + n.id)
      }
    }
    validateReferences(d, ids)
    T.resolve(d)
    for (const c of d.comments || []) {
      if (
        !c ||
        !T.valid(c.id) ||
        ids.get(c.frame)?.type !== 'frame' ||
        typeof c.text !== 'string' ||
        !c.text.trim() ||
        c.text.length > 4000 ||
        ![c.x, c.y].every(Number.isFinite)
      )
        throw Error('Invalid frame comment')
      if (
        c.replies != null &&
        (!Array.isArray(c.replies) ||
          c.replies.some(
            (r) =>
              !r ||
              typeof r.author !== 'string' ||
              typeof r.text !== 'string' ||
              !r.text.trim() ||
              r.text.length > 4000,
          ))
      )
        throw Error('Invalid comment reply')
    }
    if (
      new Set((d.comments || []).map((c) => c.id)).size !==
      (d.comments || []).length
    )
      throw Error('Duplicate comment id')
    for (const [id, src] of Object.entries(d.assets || {}))
      if (
        !T.valid(id) ||
        typeof src !== 'string' ||
        !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src)
      )
        throw Error('Invalid shared image ' + id)
    if (d.flowTests !== undefined) {
      const seen = new Set()
      let bytes = 0
      if (
        !Array.isArray(d.flowTests) ||
        d.flowTests.length > 20 ||
        d.flowTests.filter((t) => t?.auto).length > 3
      )
        throw Error('Save up to 20 tests, with up to 3 automatic replays.')
      for (const t of d.flowTests) {
        if (
          !t ||
          typeof t.id !== 'string' ||
          !/^test_[a-zA-Z0-9_-]{1,90}$/.test(t.id) ||
          seen.has(t.id) ||
          typeof t.decision !== 'string' ||
          !t.decision.trim() ||
          t.decision.length > 600 ||
          typeof t.auto !== 'boolean' ||
          !Number.isSafeInteger(t.baseline) ||
          typeof t.frame !== 'string' ||
          !Array.isArray(t.steps) ||
          t.steps.length < 1 ||
          t.steps.length > 30 ||
          !Array.isArray(t.shots) ||
          t.shots.length !== t.steps.length ||
          !Array.isArray(t.images) ||
          t.images.length > t.steps.length ||
          t.shots.some(
            (i) => !Number.isInteger(i) || i < 0 || i >= t.images.length,
          ) ||
          t.images.some(
            (img) =>
              typeof img !== 'string' ||
              !/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(img),
          )
        )
          throw Error('Invalid decision test.')
        bytes += JSON.stringify(t).length
        seen.add(t.id)
      }
      if (bytes > 8000000)
        throw Error(
          'Decision previews exceed 8 MB. Shorten the flow or remove an obsolete test.',
        )
    }
    if (d.preferences !== undefined) {
      const seen = new Set()
      if (!Array.isArray(d.preferences) || d.preferences.length > 80)
        throw Error('Keep up to 80 board preferences.')
      for (const p of d.preferences) {
        if (
          !p ||
          typeof p.id !== 'string' ||
          !/^[a-zA-Z][\w-]{0,99}$/.test(p.id) ||
          seen.has(p.id) ||
          !['keep', 'avoid'].includes(p.stance) ||
          typeof p.feedback !== 'string' ||
          !p.feedback.trim() ||
          p.feedback.length > 1200 ||
          (p.reference !== undefined &&
            !(d.references || []).some((r) => r.id === p.reference)) ||
          (p.region !== undefined &&
            !validRegion(
              p.region,
              d.references?.find((r) => r.id === p.reference),
            )) ||
          (p.supersedes !== undefined &&
            (typeof p.supersedes !== 'string' ||
              p.supersedes === p.reference)) ||
          (p.aspect !== undefined &&
            (typeof p.aspect !== 'string' ||
              !p.aspect.trim() ||
              p.aspect.length > 80)) ||
          (p.frame !== undefined && ids.get(p.frame)?.type !== 'frame')
        )
          throw Error('Invalid design preference.')
        seen.add(p.id)
      }
    }
    const done = new Set(),
      path = new Set()
    function visit(n) {
      if (path.has(n)) throw Error('Circular hierarchy or instance ' + n.id)
      if (done.has(n)) return
      path.add(n)
      if (n.parent) visit(ids.get(n.parent))
      path.delete(n)
      done.add(n)
    }
    d.nodes.forEach(visit)
    const budget = layerBudget(d, metrics?.ops, ids)
    if (metrics) metrics.budget = budget
    if (!budget.fits) {
      const b = budget.crossing
      const detail =
        (b.component ? ' in component ' + b.component : '') +
        (b.instance ? ' via instance ' + b.instance : '') +
        (b.operation ? ' at batch op ' + b.operation : '')
      const contributor = budget.contributors[0]
      const err = Error(
        'Expanded layer limit exceeded. ' +
          (budget.truncated ? 'At least ' : '') +
          budget.expanded +
          ' of ' +
          budget.limit +
          ' layers (' +
          budget.over +
          ' over' +
          (budget.truncated ? ' or more' : '') +
          '). First excess layer ' +
          b.layer +
          detail +
          '. Path ' +
          b.path.join(' > ') +
          '.' +
          (contributor
            ? ' Largest affected branch in batch: op ' +
              contributor.operation +
              ' ' +
              contributor.id +
              ' (' +
              contributor.expanded +
              ' expanded layers).'
            : ''),
      )
      err.budget = budget
      throw err
    }
    return d
  }
  // This is the validator's actual expansion walk, including inactive variants
  // and inherited swaps. Stop pathological fan-out even during a dry run.
  function layerBudget(
    d,
    ops = [],
    ids = new Map(d.nodes.map((n) => [n.id, n])),
  ) {
    const limit = 20000,
      cap = 100000,
      path = new Set(),
      affected = new Map()
    ops.forEach((op, i) => {
      if (
        op.op === 'add' ||
        (op.op === 'set' &&
          ['parent', 'variants', 'swaps', 'ref'].some((k) =>
            Object.hasOwn(op.props, k),
          ))
      ) {
        const id = op.node?.id || op.id
        affected.set(id, { id, operation: i + 1, expanded: 0 })
      }
    })
    const components = new Map()
    let expanded = 0,
      crossing,
      truncated = false
    function walk(n, inherited, owner) {
      if (path.has(n))
        throw Error(
          'Circular component: ' + [...path, n].map((v) => v.id).join(' > '),
        )
      if (expanded >= cap) {
        truncated = true
        return
      }
      path.add(n)
      const entered = expanded
      owner = owner || affected.get(n.id)
      if (owner) owner.expanded++
      if (++expanded === limit + 1) {
        const branch = [...path]
        const component = branch.findLast((v) => v.type === 'component')
        const instance = branch.findLast((v) => v.type === 'instance')
        crossing = {
          layer: n.id,
          component: component?.id,
          componentName: component?.name,
          instance: instance?.id,
          operation: owner?.operation,
          path: branch.map((v) => v.id),
        }
      }
      if (n.type === 'instance') {
        const swaps = n.swaps ? { ...n.swaps, ...inherited } : inherited
        const refs =
          inherited && Object.hasOwn(inherited, n.id)
            ? [inherited[n.id]]
            : [n.ref, ...Object.values(n.variants || {})]
        for (const ref of new Set(refs)) {
          walk(ids.get(ref), swaps, owner)
          if (truncated) break
        }
      }
      for (const child of children(d, n.id)) {
        if (truncated) break
        walk(child, inherited, owner)
      }
      if (n.type === 'component') {
        const total = components.get(n.id) || { id: n.id, uses: 0, expanded: 0 }
        total.uses++
        total.expanded += expanded - entered
        components.set(n.id, total)
      }
      path.delete(n)
    }
    const indexed = indices.has(d)
    if (!indexed) index(d)
    try {
      for (const n of d.nodes) if (n.type === 'page' && !truncated) walk(n)
    } finally {
      if (!indexed) indices.delete(d)
    }
    return {
      limit,
      expanded,
      remaining: Math.max(0, limit - expanded),
      over: Math.max(0, expanded - limit),
      fits: expanded <= limit,
      ...(truncated ? { truncated } : {}),
      crossing,
      components: [...components.values()].sort(
        (a, b) => b.expanded - a.expanded,
      ),
      contributors: [...affected.values()]
        .sort((a, b) => b.expanded - a.expanded)
        .slice(0, 5),
    }
  }
  function remapActions(rules, keys) {
    return rules?.map((rule) => {
      const r = { ...rule }
      for (const k of ['actions', 'else'])
        if (r[k])
          r[k] = r[k].map((a) =>
            keys.has(a.target) ? { ...a, target: keys.get(a.target) } : a,
          )
      return r
    })
  }
  function detach(d, n) {
    if (n?.type !== 'instance') throw Error('Choose an instance to detach.')
    const { d: tree, map } = layout(d),
      instance = map.get(n.id)
    const {
      tree: branch,
      master,
      swaps,
      overrides,
    } = expand(tree, map, instance)
    const sx = instance.w / master.w,
      sy = instance.h / master.h
    const ids = new Set(map.keys()),
      keys = new Map()
    let serial = 0
    const parts = branch.nodes.filter((x) => x.type !== 'page')
    for (const item of parts) {
      let key
      do {
        key = n.id.slice(0, 78) + '_part' + ++serial
      } while (ids.has(key))
      ids.add(key)
      keys.set(item.id, key)
    }
    const scaled = Math.abs(sx - 1) > 0.0001 || Math.abs(sy - 1) > 0.0001
    for (const item of parts) {
      const root = item.id === master.id
      const { ax, ay, effectiveModes, ...props } = item
      const copy = clone(props)
      copy.id = keys.get(item.id)
      copy.parent = root ? n.id : keys.get(item.parent)
      if (root) {
        copy.type = 'group'
        copy.x = 0
        copy.y = 0
        delete copy.responsive
      }
      for (const k of playTargets)
        if (keys.has(copy[k])) copy[k] = keys.get(copy[k])
      if (copy.maskId) copy.maskId = keys.get(copy.maskId)
      if (copy.interactions)
        copy.interactions = remapActions(copy.interactions, keys)
      if (copy.type === 'instance') {
        copy.ref = swaps[item.id] || copy.ref
        if (swaps[item.id]) {
          delete copy.variants
          delete copy.variant
          delete copy.variantKey
        }
        copy.swaps = { ...copy.swaps, ...swaps }
        copy.overrides = { ...copy.overrides, ...overrides }
      }
      if (
        copy.bindings?.text &&
        (Object.hasOwn(overrides, item.id) ||
          (item.slot && Object.hasOwn(overrides, item.slot)))
      )
        delete copy.bindings.text
      if (scaled) {
        for (const k of [
          'x',
          'w',
          'padLeft',
          'padRight',
          'columnGap',
          'minW',
          'maxW',
        ])
          if (copy[k] != null) copy[k] *= sx
        for (const k of [
          'y',
          'h',
          'padTop',
          'padBottom',
          'rowGap',
          'size',
          'lineHeight',
          'minH',
          'maxH',
          'letterSpacing',
          'pad',
          'radius',
          'gap',
          'strokeWidth',
        ])
          if (copy[k] != null) copy[k] *= sy
        if (copy.type === 'text' && !copy.size) copy.size = 16 * sy
        if (copy.bindings)
          for (const k of Object.keys(copy.bindings))
            if (
              ![
                'text',
                'fill',
                'stroke',
                'hidden',
                'opacity',
                'gradient',
                'shadow',
              ].includes(k)
            )
              delete copy.bindings[k]
      }
      d.nodes.push(copy)
    }
    for (const k of [
      'ref',
      'variant',
      'variants',
      'variantKey',
      'overrides',
      'swaps',
    ])
      delete n[k]
    n.type = 'group'
  }
  function apply(doc, ops, metrics) {
    const d = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.bindings ? { ...n, bindings: { ...n.bindings } } : { ...n },
      ),
    }
    if (doc.assets) d.assets = { ...doc.assets }
    if (doc.libraries)
      d.libraries = ops.some((o) => o.op === 'setToken' || o.op === 'theme')
        ? clone(doc.libraries)
        : { ...doc.libraries }
    if (doc.handoffs) d.handoffs = { ...doc.handoffs }
    if (doc.comments) d.comments = doc.comments.map((c) => ({ ...c }))
    if (doc.preferences) d.preferences = [...doc.preferences]
    if (doc.references) d.references = doc.references.map((r) => ({ ...r }))
    for (const o of ops) {
      const n = o.id ? d.nodes.find((n) => n.id === o.id) : null
      if (o.op === 'add') d.nodes.push(clone(o.node))
      else if (o.op === 'boolean') require('./vector').combine(d, o, layout(d))
      else if (o.op === 'detach') detach(d, n)
      else if (o.op === 'point' && n) require('./vector').point(n, o)
      else if (['theme', 'setToken'].includes(o.op)) T.edit(d, o)
      else if (o.op === 'installLibrary') {
        if (
          !T.valid(o.namespace) ||
          Object.hasOwn(d.libraries || {}, o.namespace)
        )
          throw Error('Choose an unused library namespace.')
        ;(d.libraries ??= {})[o.namespace] = clone(o.library)
      } else if (o.op === 'comment') {
        ;(d.comments ??= []).push({
          id: o.id,
          frame: o.frame,
          x: o.x,
          y: o.y,
          text: o.text,
          author: o.author || 'Editor',
          resolved: false,
        })
      } else if (o.op === 'reply') {
        const comment = d.comments?.find((c) => c.id === o.id)
        if (!comment) throw Error('Unknown comment')
        comment.replies = [
          ...(comment.replies || []),
          { author: o.author || 'Editor', text: o.text },
        ]
      } else if (o.op === 'resolveComment') {
        const comment = d.comments?.find((c) => c.id === o.id)
        if (!comment) throw Error('Unknown comment')
        comment.resolved = o.resolved !== false
      } else if (o.op === 'asset') {
        if (!T.valid(o.id) || Object.hasOwn(d.assets || {}, o.id))
          throw Error('Choose an unused asset ID.')
        ;(d.assets ??= {})[o.id] = o.src
      } else if (o.op === 'tokens') d.tokens = { ...d.tokens, ...o.values }
      else if (o.op === 'brief') d.brief = o.value
      else if (o.op === 'saveFlowTest')
        d.flowTests = [...(d.flowTests || []), o.test]
      else if (o.op === 'removeFlowTest') {
        if (!d.flowTests?.some((t) => t.id === o.id))
          throw Error('Unknown saved test.')
        d.flowTests = d.flowTests.filter((t) => t.id !== o.id)
      } else if (o.op === 'preference') {
        ;(d.preferences ??= []).push({
          id: o.id,
          stance: o.stance,
          feedback: o.feedback,
          ...(o.aspect ? { aspect: o.aspect } : {}),
          ...(o.region ? { region: o.region } : {}),
          ...(o.supersedes ? { supersedes: o.supersedes } : {}),
          ...(o.reference ? { reference: o.reference } : {}),
          ...(o.frame ? { frame: o.frame } : {}),
        })
      } else if (o.op === 'forgetPreference') {
        if (!d.preferences?.some((p) => p.id === o.id))
          throw Error('Unknown design preference.')
        d.preferences = d.preferences.filter((p) => p.id !== o.id)
      } else if (o.op === 'addReference') {
        ;(d.references ??= []).push({ ...o.reference })
      } else if (o.op === 'editReference' || o.op === 'removeReference') {
        const r = d.references?.find((r) => r.id === o.id)
        if (!r) throw Error('Unknown reference ' + o.id)
        if (o.op === 'removeReference') {
          d.references = d.references.filter((v) => v !== r)
          if (d.preferences)
            d.preferences = d.preferences.filter((p) => p.reference !== o.id)
        } else {
          if (
            !o.props ||
            ['id', 'src', 'mobileSrc', 'analysis', 'origin'].some(
              (k) => k in o.props,
            ) ||
            (r.analysis && 'source' in o.props && o.props.source !== r.source)
          )
            throw Error('Edit reference metadata only.')
          if ('frames' in o.props) delete r.frame
          if ('frame' in o.props) delete r.frames
          for (const [k, v] of Object.entries(o.props)) {
            if (!referenceKeys.has(k))
              throw Error('Invalid reference field ' + k)
            r[k] = v
          }
        }
      } else if (!n) throw Error('Unknown layer ' + o.id)
      else if (o.op === 'set') {
        if (o.props.id || o.props.type)
          throw Error('IDs and types are immutable')
        if (n.bindings && !Object.hasOwn(o.props, 'bindings')) {
          for (const k of Object.keys(o.props)) delete n.bindings[k]
          if (
            n.bindings.typography &&
            ['size', 'font', 'weight', 'letterSpacing', 'lineHeight'].some(
              (k) => Object.hasOwn(o.props, k),
            )
          ) {
            const active = T.resolve(d).find((v) => v.id === n.id)
            for (const k of [
              'size',
              'weight',
              'letterSpacing',
              'lineHeight',
              'fontFamily',
            ])
              n[k] = active[k]
            delete n.bindings.typography
          }
        }
        if ('font' in o.props) delete n.fontFamily
        if ('src' in o.props) delete n.asset
        if ('asset' in o.props) delete n.src
        if (
          ('w' in o.props || 'h' in o.props) &&
          ['frame', 'component', 'group'].includes(n.type)
        )
          L.rebase(d, n, o.props, children)
        Object.assign(n, o.props)
      } else if (o.op === 'remove') {
        const ids = new Set([n.id])
        for (const id of ids) children(d, id).forEach((c) => ids.add(c.id))
        for (const ref of d.references || []) {
          if (ids.has(ref.frame)) ref.frame = ''
          if (ref.frames) ref.frames = ref.frames.filter((id) => !ids.has(id))
        }
        if (d.preferences)
          d.preferences = d.preferences.filter((p) => !ids.has(p.frame))
        if (d.handoffs) for (const id of ids) delete d.handoffs[id]
        if (d.comments) d.comments = d.comments.filter((c) => !ids.has(c.frame))
        d.nodes = d.nodes.filter((c) => !ids.has(c.id))
        d.nodes.forEach((c) => {
          for (const prop of playTargets) if (ids.has(c[prop])) delete c[prop]
          if (ids.has(c.maskId)) delete c.maskId
          if (c.interactions)
            c.interactions = c.interactions.map((rule) => {
              const r = { ...rule }
              for (const k of ['actions', 'else'])
                if (r[k]) r[k] = r[k].filter((a) => !ids.has(a.target))
              return r
            })
        })
      } else if (o.op === 'order') {
        d.nodes.splice(d.nodes.indexOf(n), 1)
        const list = children(d, n.parent)
        const next = list[o.index]
        d.nodes.splice(next ? d.nodes.indexOf(next) : d.nodes.length, 0, n)
      } else throw Error('Unknown operation')
    }
    const known = new Map(
      Object.entries(d.assets || {}).map(([id, src]) => [src, id]),
    )
    for (const node of d.nodes)
      if (node.type === 'image' && node.src?.startsWith('data:')) {
        let id = known.get(node.src)
        if (!id) {
          id = 'image_' + node.id.slice(0, 48)
          let num = 0
          while (Object.hasOwn(d.assets || {}, id))
            id = 'image_' + node.id.slice(0, 48) + '_' + ++num
          ;(d.assets ??= {})[id] = node.src
          known.set(node.src, id)
        }
        node.asset = id
        delete node.src
      }
    return validate(d, metrics)
  }
  function checkLocks(doc, next, body) {
    const locked = doc.nodes.filter((n) => n.type === 'page' && n.locked)
    if (!locked.length) return
    const layouts = new Map()
    for (const page of locked) {
      const op = body.ops?.[0]
      if (
        !body.document &&
        !body.action &&
        body.ops?.length === 1 &&
        op.op === 'set' &&
        op.id === page.id &&
        Object.keys(op.props).length === 1 &&
        op.props.locked === false
      )
        continue
      const tree = (d) => {
        if (!layouts.has(d)) layouts.set(d, layout(d))
        const prepared = layouts.get(d)
        const ids = new Set([page.id])
        for (const id of ids)
          for (const child of children(prepared.d, id)) ids.add(child.id)
        return JSON.stringify([
          d.nodes
            .filter((n) => ids.has(n.id))
            .map((n) =>
              n.type === 'image'
                ? { ...n, src: undefined, asset: undefined }
                : n,
            ),
          children(prepared.d, page.id).map((n) =>
            svg(d, n.id, {}, false, prepared),
          ),
          (d.flowTests || []).filter((t) => ids.has(t.frame)),
          (d.preferences || []).filter((p) => ids.has(p.frame)),
          (d.references || []).filter((r) => scopes(r).some((f) => ids.has(f))),
        ])
      }
      if (tree(doc) !== tree(next))
        throw Error(
          'Page ' +
            page.name +
            ' is locked. Unlock it separately before editing.',
        )
    }
  }
  const tokenCaches = new WeakMap()
  function layout(doc, options = {}) {
    const cache = {}
    const d = index({
        ...doc,
        nodes: T.resolve(doc, {}, true, cache).map((n) => ({ ...n })),
        references: undefined,
        preferences: undefined,
        flowTests: undefined,
        proposals: undefined,
        comments: undefined,
      }),
      map = new Map(d.nodes.map((n) => [n.id, n]))
    tokenCaches.set(d, cache)
    if (
      options.frame &&
      (!map.has(options.frame) ||
        [options.width, options.height].some(
          (v) => v != null && (!Number.isFinite(v) || v <= 0 || v > 16384),
        ))
    )
      throw Error('Choose a valid frame and viewport up to 16384 px')
    return {
      d,
      map,
      warnings: L.resolve(d, map, children, options, lines, width, textStep),
    }
  }
  function measure(prepared, id, onLayer) {
    const { d, map, warnings } = prepared,
      frame = map.get(id)
    if (!frame || frame.type === 'page') throw Error('Choose a screen or layer')
    const bounds = [],
      overflow = [],
      notices = [...warnings]
    // Resolve the same variant, slot content, local layout and scaling used by
    // SVG and Play. The outer instance distinguishes repeated master IDs.
    function visit(n, tree, x, y, sx, sy, branch, scope) {
      if (n.hidden) return
      bounds.push({
        id: n.id,
        ...scope,
        x,
        y,
        w: n.w * sx,
        h: n.h * sy,
      })
      // Internal inspection may need resolved overrides. Keep layer data out
      // of the public measurement (which also travels over MCP).
      onLayer?.(bounds[bounds.length - 1], n)
      if (n.type === 'text' && !n.inputType) {
        const rows = lines(n)
        if (rows.some((row) => width(row, n) > n.w + 0.5))
          overflow.push({ id: n.id, ...scope, axis: 'x', reason: 'text' })
        if (rows.length * textStep(n) > n.h + 0.5)
          overflow.push({ id: n.id, ...scope, axis: 'y', reason: 'text' })
      }
      if (n.type === 'instance') {
        const next = expand(d, map, n, branch, prepared.state)
        for (const warning of next.warnings)
          notices.push(n.id + ' · ' + warning)
        visit(
          next.master,
          next.tree,
          x,
          y,
          (sx * n.w) / next.master.w,
          (sy * n.h) / next.master.h,
          next,
          scope || { instance: n.id },
        )
        return
      }
      for (const c of children(tree, n.id)) {
        if (c.hidden) continue
        if (
          c.x < -0.5 ||
          (c.x + c.w > n.w + 0.5 && !['both', 'horizontal'].includes(n.scroll))
        )
          overflow.push({ id: c.id, ...scope, parent: n.id, axis: 'x' })
        if (
          c.y < -0.5 ||
          (c.y + c.h > n.h + 0.5 && !['both', 'vertical'].includes(n.scroll))
        )
          overflow.push({ id: c.id, ...scope, parent: n.id, axis: 'y' })
        visit(c, tree, x + c.x * sx, y + c.y * sy, sx, sy, branch, scope)
      }
    }
    visit(frame, d, 0, 0, 1, 1)
    return {
      width: frame.w,
      height: frame.h,
      overflow,
      warnings: notices,
      bounds,
    }
  }
  const color = (d, s) =>
    s?.[0] === '$' ? d.tokens?.[s.slice(1)] || '#ff00ff' : s || 'none'
  function styled(n, text, start) {
    if (!n.runs?.length) return [{ text, style: {} }]
    const end = start + text.length
    const cuts = new Set([start, end])
    for (const r of n.runs || [])
      for (const i of [r.from, r.to]) if (i > start && i < end) cuts.add(i)
    const indexes = [...cuts].sort((a, b) => a - b)
    return indexes.slice(1).map((i, j) => {
      const first = indexes[j]
      return {
        text: text.slice(first - start, i - start),
        style: Object.assign(
          {},
          ...(n.runs || []).filter((r) => r.from <= first && r.to > first),
        ),
      }
    })
  }
  function rich(n) {
    let offset = 0
    return lines(n).map((text) => {
      const index = String(n.text ?? '').indexOf(text, offset)
      const start = index < 0 ? offset : index
      offset = start + text.length
      if (/\s/.test(String(n.text ?? '')[offset] || '')) offset++
      return styled(n, text, start)
    })
  }
  function textStep(n) {
    return (
      n.lineHeight ||
      Math.max(n.size || 16, ...(n.runs || []).map((r) => r.size || 0)) * 1.25
    )
  }
  function lines(n) {
    if (n.noWrap) return String(n.text ?? '').split('\n')
    const lines = []
    let offset = 0
    for (const paragraph of String(n.text ?? '').split('\n')) {
      let line = ''
      for (const word of paragraph.split(' ')) {
        let next = line ? line + ' ' + word : word
        if (
          (n.heightMode === 'hug' || n.widthMode === 'fill') &&
          width(word, n, offset + line.length) > n.w
        ) {
          if (line) {
            lines.push(line)
            offset += line.length + 1
            line = ''
          }
          for (const char of word) {
            if (line && width(line + char, n, offset) > n.w) {
              lines.push(line)
              offset += line.length
              line = ''
            }
            line += char
          }
        } else if (line && width(next, n, offset) > n.w) {
          offset += line.length + 1
          lines.push(line)
          line = word
        } else line = next
      }
      lines.push(line)
      offset += line.length + 1
    }
    return lines
  }
  function width(s, n, offset = 0) {
    if (n.runs?.length)
      return styled(n, s, offset).reduce(
        (v, part) => v + width(part.text, { ...n, ...part.style, runs: null }),
        0,
      )
    return (
      Array.from(s).reduce(
        (a, c) =>
          a +
          (' il.,!|:'.includes(c)
            ? 0.27
            : 'MW@%'.includes(c)
              ? 0.89
              : c.charCodeAt(0) > 255
                ? 1
                : 0.54),
        0,
      ) *
        (n.size || 16) *
        ((n.weight || 400) > 550 ? 1.05 : 1) +
      Math.max(0, Array.from(s).length - 1) * (n.letterSpacing || 0)
    )
  }
  function imageSize(src) {
    const built = {
      'mountains.webp': [2000, 900],
      'hiker.webp': [1024, 1536],
      'peaks.webp': [1536, 1024],
    }
    if (src.length < 32 && built[src]) return built[src]
    try {
      const raw = atob(src.slice(src.indexOf(',') + 1).slice(0, 131072))
      const data = new DataView(
        Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer,
      )
      if (raw.slice(1, 4) === 'PNG')
        return [data.getUint32(16), data.getUint32(20)]
      if (raw.startsWith('GIF'))
        return [data.getUint16(6, true), data.getUint16(8, true)]
      if (raw.startsWith('RIFF')) {
        if (raw[15] === 'X')
          return [
            1 + (data.getUint32(24, true) & 16777215),
            1 + (data.getUint32(27, true) & 16777215),
          ]
        if (raw[15] === 'L')
          return [
            1 + (data.getUint32(21, true) & 16383),
            1 + ((data.getUint32(21, true) >> 14) & 16383),
          ]
        return [
          data.getUint16(26, true) & 16383,
          data.getUint16(28, true) & 16383,
        ]
      }
      for (let i = 2; i < raw.length && data.getUint8(i) === 255;) {
        const marker = data.getUint8(i + 1)
        if (
          [
            192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
          ].includes(marker)
        )
          return [data.getUint16(i + 7), data.getUint16(i + 5)]
        i += 2 + data.getUint16(i + 2)
      }
    } catch {}
    return []
  }
  const dimensions = new WeakMap()
  function imageBox(n, src, assets) {
    let size
    if (n.asset && assets) {
      if (!dimensions.has(assets)) dimensions.set(assets, new Map())
      const cache = dimensions.get(assets)
      if (!cache.has(n.asset)) cache.set(n.asset, imageSize(src))
      size = cache.get(n.asset)
    }
    const [iw, ih] = size || imageSize(src)
    const factor =
      iw && ih ? Math.max(n.w / iw, n.h / ih) * (n.cropZoom || 1) : 1
    const w = iw && ih ? iw * factor : n.w,
      h = iw && ih ? ih * factor : n.h
    return {
      w,
      h,
      x: (n.w - w) * (n.focalX ?? 0.5),
      y: (n.h - h) * (n.focalY ?? 0.5),
    }
  }
  // Each instance receives its own small subtree. Never edit a master to
  // preview a variant, replace a nested instance or change a text slot.
  function expand(d, map, n, outer = {}, state) {
    const variants = n.variants || {}
    const key = state?.get(n.variantKey)
    const ref =
      (outer.swaps && Object.hasOwn(outer.swaps, n.id)
        ? outer.swaps[n.id]
        : null) ||
      (key != null && Object.hasOwn(variants, key)
        ? variants[key]
        : n.variant
          ? variants[n.variant]
          : null) ||
      n.ref
    const master = map.get(ref)
    const overrides = { ...n.overrides, ...outer.overrides },
      swaps = { ...n.swaps, ...outer.swaps }
    const slots = new Map()
    for (const [id, value] of Object.entries(overrides)) {
      const slot = map.get(id)?.slot
      if (slot) slots.set(slot, value)
    }
    const nodes = [{ type: 'page', id: '__instance' }]
    function visit(child) {
      const node = { ...child }
      if (child === master) node.parent = '__instance'
      nodes.push(node)
      children(d, node.id).forEach(visit)
    }
    visit(master)
    const scoped = n.effectiveModes
      ? T.resolve(
          { nodes, libraries: d.libraries },
          n.effectiveModes,
          true,
          tokenCaches.get(d),
        )
      : nodes
    for (const node of scoped)
      if (node.type === 'text')
        node.text =
          overrides[node.id] ??
          (node.slot ? (overrides[node.slot] ?? slots.get(node.slot)) : null) ??
          node.text
    const tree = index({ nodes: scoped })
    const scope = new Map(scoped.map((item) => [item.id, item]))
    let warnings = []
    if (master.responsive)
      warnings = L.resolve(
        tree,
        scope,
        children,
        { frame: ref, width: n.w, height: n.h },
        lines,
        width,
        textStep,
      )
    return { tree, master: scope.get(ref), overrides, swaps, warnings }
  }
  function svg(doc, id, assets = {}, interactive = false, prepared) {
    const { d, map } = prepared || layout(doc),
      frame = map.get(id)
    if (!frame || frame.type === 'page') throw Error('Choose a frame or layer')
    let serial = 0
    const e = escape
    function draw(
      n,
      top = false,
      instance = false,
      overrides = {},
      backdrop = '',
      tree = d,
      swaps = {},
    ) {
      if (n.hidden) return ''
      const k = 'c' + id + '_' + ++serial,
        w = n.w,
        h = n.h
      const paint = (v) => {
        const c = color(d, v)
        return /^(none|transparent|#[0-9a-f]{3,8})$/i.test(c) ? c : 'none'
      }
      let fill = paint(n.fill),
        stroke = paint(n.stroke)
      let defs = ''
      if (n.gradient) {
        const g = n.gradient,
          rad = ((g.angle ?? 180) * Math.PI) / 180
        const x = Math.sin(rad) / 2,
          y = -Math.cos(rad) / 2
        const tag = g.type + 'Gradient'
        const coords =
          g.type === 'linear'
            ? ' x1="' +
              (0.5 - x) +
              '" y1="' +
              (0.5 - y) +
              '" x2="' +
              (0.5 + x) +
              '" y2="' +
              (0.5 + y) +
              '"'
            : ''
        defs +=
          '<defs><' +
          tag +
          ' id="' +
          k +
          'g"' +
          coords +
          '>' +
          g.stops
            .map(
              (s) =>
                '<stop offset="' +
                s.offset +
                '" stop-color="' +
                paint(s.color) +
                '"/>',
            )
            .join('') +
          '</' +
          tag +
          '></defs>'
        fill = 'url(#' + k + 'g)'
      }
      const attrs =
        ' fill="' +
        fill +
        '" stroke="' +
        stroke +
        '" stroke-width="' +
        (n.strokeWidth ?? 1) +
        '"' +
        (n.strokeDash?.length
          ? ' stroke-dasharray="' + n.strokeDash.join(' ') + '"'
          : '')
      let body = ''
      const box = boxShape(n)
      if (n.type === 'text') {
        const size = n.size || 16,
          step = textStep(n)
        const a =
            n.align === 'center'
              ? 'middle'
              : n.align === 'right'
                ? 'end'
                : 'start',
          x = a === 'middle' ? w / 2 : a === 'end' ? w : 0
        body =
          '<text font-family="' +
          (n.fontFamily
            ? e(n.fontFamily)
            : n.font === 'serif'
              ? 'Georgia,serif'
              : 'Inter,Arial,sans-serif') +
          '" font-weight="' +
          (n.weight || 400) +
          '" letter-spacing="' +
          (n.letterSpacing || 0) +
          '"' +
          (n.font === 'serif' && !n.fontFamily
            ? ''
            : ' style="font-variation-settings:&quot;wght&quot; ' +
              (n.weight || 400) +
              ';font-synthesis:none"') +
          ' font-size="' +
          size +
          '" text-anchor="' +
          a +
          '"' +
          attrs +
          '>' +
          rich({ ...n, text: overrides[n.id] ?? n.text })
            .map(
              (l, i) =>
                '<tspan x="' +
                x +
                '" y="' +
                (size * 0.88 + i * step) +
                '">' +
                l
                  .map(({ text, style: s }) => {
                    if (!s.to) return e(text)
                    return (
                      '<tspan style="' +
                      (s.weight
                        ? 'font-variation-settings:&quot;wght&quot; ' +
                          s.weight +
                          ';font-weight:' +
                          s.weight +
                          ';'
                        : '') +
                      (s.size ? 'font-size:' + s.size + 'px;' : '') +
                      (s.letterSpacing != null
                        ? 'letter-spacing:' + s.letterSpacing + 'px;'
                        : '') +
                      (s.italic ? 'font-style:italic;' : '') +
                      (s.underline ? 'text-decoration:underline;' : '') +
                      (s.fill ? 'fill:' + s.fill : '') +
                      '">' +
                      e(text) +
                      '</tspan>'
                    )
                  })
                  .join('') +
                '</tspan>',
            )
            .join('') +
          '</text>'
        if (interactive && n.inputType) {
          // A render key separates repeated instances of the same text layer.
          body =
            '<foreignObject width="' +
            w +
            '" height="' +
            h +
            '" data-play-key="' +
            k +
            '" data-hint="' +
            e(overrides[n.id] ?? n.text) +
            '"></foreignObject>'
        }
      } else if (n.type === 'ellipse')
        body =
          '<ellipse cx="' +
          w / 2 +
          '" cy="' +
          h / 2 +
          '" rx="' +
          w / 2 +
          '" ry="' +
          h / 2 +
          '"' +
          attrs +
          '/>'
      else if (n.type === 'image') {
        const src = n.asset ? d.assets[n.asset] : n.src
        const b = imageBox(n, src, d.assets)
        body =
          '<image x="' +
          b.x +
          '" y="' +
          b.y +
          '" width="' +
          b.w +
          '" height="' +
          b.h +
          '" preserveAspectRatio="xMidYMid slice" href="' +
          e(assets.urls?.[n.asset] || assets[src] || src) +
          '"/>'
      } else if (n.type === 'path')
        body =
          '<svg width="' +
          w +
          '" height="' +
          h +
          '" viewBox="' +
          e(n.viewBox || '0 0 24 24') +
          '" preserveAspectRatio="none"><path d="' +
          e(n.path) +
          '" stroke-linecap="round" stroke-linejoin="round"' +
          attrs +
          '/></svg>'
      else if (n.type === 'instance') {
        const branch = expand(d, map, n, { overrides, swaps }, prepared?.state),
          ref = branch.master
        body =
          '<g transform="scale(' +
          w / ref.w +
          ' ' +
          h / ref.h +
          ')">' +
          draw(
            ref,
            true,
            true,
            branch.overrides,
            '',
            branch.tree,
            branch.swaps,
          ) +
          '</g>'
      } else if (n.type === 'html') {
        body =
          '<foreignObject width="' +
          w +
          '" height="' +
          h +
          '"><iframe xmlns="http://www.w3.org/1999/xhtml" sandbox="allow-scripts" title="' +
          e(n.name) +
          '" style="border:none;width:100%;height:100%;pointer-events:' +
          (interactive ? 'auto' : 'none') +
          '" srcdoc="' +
          e(n.html) +
          '"></iframe></foreignObject>'
      } else body = box + attrs + '/>'
      if (
        interactive &&
        !n.inputType &&
        (n.link ||
          n.elseLink ||
          n.setKey ||
          n.playAction ||
          n.interactions?.length)
      )
        body = box + ' fill="transparent" pointer-events="all"/>' + body
      if (n.fills?.length) {
        const shape =
          n.type === 'ellipse'
            ? '<ellipse cx="' +
              w / 2 +
              '" cy="' +
              h / 2 +
              '" rx="' +
              w / 2 +
              '" ry="' +
              h / 2 +
              '"'
            : box
        body += n.fills
          .map((v) => shape + ' fill="' + paint(v) + '"/>')
          .join('')
        if (stroke !== 'none')
          body += shape + attrs.replace(/^ fill="[^"]*"/, ' fill="none"') + '/>'
      }
      if (n.backdropBlur && backdrop) {
        defs +=
          '<defs><clipPath id="' +
          k +
          'clip">' +
          box +
          '/></clipPath><filter id="' +
          k +
          'glass"><feGaussianBlur stdDeviation="' +
          n.backdropBlur +
          '"/></filter></defs>'
        body =
          '<g pointer-events="none" clip-path="url(#' +
          k +
          'clip)"><use href="#' +
          backdrop +
          '" x="' +
          -n.x +
          '" y="' +
          -n.y +
          '" filter="url(#' +
          k +
          'glass)"/></g>' +
          body
      }
      const kids = children(tree, n.id)
      const scroll = interactive && n.scroll
      const background = scroll ? body : ''
      if (scroll) body = ''
      for (const child of kids) {
        const back = child.backdropBlur ? k + 'bg' + ++serial : ''
        if (back) body = '<g id="' + back + '">' + body + '</g>'
        body += draw(child, false, instance, overrides, back, tree, swaps)
      }
      if (scroll) {
        const horizontal = scroll !== 'vertical',
          vertical = scroll !== 'horizontal'
        let width = w,
          height = h
        for (const child of kids) {
          if (child.hidden) continue
          if (horizontal)
            width = Math.max(width, child.x + child.w + (n.pad || 0))
          if (vertical)
            height = Math.max(height, child.y + child.h + (n.pad || 0))
        }
        body =
          background +
          '<foreignObject width="' +
          w +
          '" height="' +
          h +
          '"><div xmlns="http://www.w3.org/1999/xhtml" data-scroll="' +
          scroll +
          '" role="region" aria-label="' +
          e(n.name || 'Scroll') +
          '" tabindex="0"><svg xmlns="http://www.w3.org/2000/svg" width="' +
          width +
          '" height="' +
          height +
          '">' +
          body +
          '</svg></div></foreignObject>'
      }
      if (n.clip || n.scroll || n.type === 'image') {
        defs += '<defs><clipPath id="' + k + '">' + box + '/></clipPath></defs>'
        body = '<g clip-path="url(#' + k + ')">' + body + '</g>'
      }
      if (n.maskId) {
        const m = children(tree, n.parent).find((v) => v.id === n.maskId)
        if (m) {
          defs +=
            '<defs><clipPath id="' +
            k +
            'mask">' +
            clipGeometry(n, m) +
            '</clipPath></defs>'
          body = '<g clip-path="url(#' + k + 'mask)">' + body + '</g>'
        }
      }
      let filter = ''
      if (n.blur || n.shadow) {
        const v = n.shadow
        const effects =
          (n.blur ? '<feGaussianBlur stdDeviation="' + n.blur + '"/>' : '') +
          (v
            ? '<feDropShadow dx="' +
              v.x +
              '" dy="' +
              v.y +
              '" stdDeviation="' +
              v.blur / 2 +
              '" flood-color="' +
              v.color +
              '"/>'
            : '')
        defs +=
          '<defs><filter color-interpolation-filters="sRGB" id="' +
          k +
          'fx" x="-150%" y="-150%" width="400%" height="400%">' +
          effects +
          '</filter></defs>'
        filter = ' filter="url(#' + k + 'fx)" '
      }
      return (
        defs +
        '<g ' +
        filter +
        (interactive &&
        n.type === 'text' &&
        !n.inputType &&
        (n.stateKey ||
          n.playTemplate ||
          String(overrides[n.id] ?? n.text).includes('{{'))
          ? 'data-template="' +
            e(n.playTemplate || overrides[n.id] || n.text) +
            '" '
          : '') +
        (interactive ? 'data-play-id="' + n.id + '" ' : '') +
        (!instance ? 'data-id="' + n.id + '" ' : '') +
        (n.link ? 'data-link="' + e(n.link) + '" ' : '') +
        (n.link || n.blendMode
          ? 'style="' +
            (n.link ? 'cursor:pointer;' : '') +
            (n.blendMode ? 'mix-blend-mode:' + n.blendMode : '') +
            '" '
          : '') +
        'transform="translate(' +
        (top ? 0 : n.x) +
        ' ' +
        (top ? 0 : n.y) +
        ') rotate(' +
        (n.rotation || 0) +
        ' ' +
        w / 2 +
        ' ' +
        h / 2 +
        ')" opacity="' +
        (n.opacity ?? 1) +
        '">' +
        body +
        '</g>'
      )
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      frame.w +
      '" height="' +
      frame.h +
      '" viewBox="0 0 ' +
      frame.w +
      ' ' +
      frame.h +
      '">' +
      (assets.font
        ? '<style>@font-face{font-family:Inter;font-weight:100 900;font-style:normal;src:url(' +
          assets.font +
          ') format("woff2")}</style>'
        : '') +
      draw(frame, true) +
      '</svg>'
    )
  }
  // Keep the static review and live Play probe on the same vocabulary.
  // Only describe possible effects. Never expose input or expression values.
  function interactionInfo(n) {
    const triggers = new Set()
    const effects = new Set()
    const destinations = new Set()
    let conditional = !!(n.branch || n.visibleWhen)
    if (n.link || n.elseLink || n.playAction || n.setKey) {
      triggers.add('click')
      if (n.playAction) effects.add(n.playAction)
      if (n.setKey) effects.add('set')
      if (n.link || n.elseLink) {
        if (n.playAction !== 'overlay') effects.add('navigate')
        if (n.link) destinations.add(n.link)
        if (n.elseLink) destinations.add(n.elseLink)
      }
    }
    if (n.afterLink) {
      triggers.add('timer')
      destinations.add(n.afterLink)
      effects.add('navigate')
    }
    for (const rule of n.interactions || []) {
      triggers.add(rule.on)
      if (rule.when != null) conditional = true
      for (const action of [...rule.actions, ...(rule.else || [])]) {
        effects.add(action.type)
        if (['navigate', 'overlay'].includes(action.type))
          destinations.add(action.target)
      }
    }
    return {
      ...(n.inputType && { input: n.inputType }),
      ...(n.scroll && { scroll: n.scroll }),
      ...(triggers.size && { triggers: [...triggers] }),
      ...(effects.size && { effects: [...effects] }),
      ...(destinations.size && { destinations: [...destinations] }),
      ...(conditional && { conditional: true }),
    }
  }
  function isControl(n) {
    return !!(
      n.link ||
      n.elseLink ||
      n.playAction ||
      n.setKey ||
      n.inputType ||
      n.interactions?.length
    )
  }
  // Walk the rendered hierarchy, including the selected variant and slot swaps.
  // Repeated instances share layer IDs, so keep the outer instance for Play.
  function prototypeControls({ d, map }, frame, limit = Infinity) {
    const controls = []
    const initial = new Map(
      Object.entries(frame.initialValues || {}).map(([k, v]) => [k, String(v)]),
    )
    function visit(n, tree, instance, branch) {
      if (n.hidden || controls.length >= limit) return
      if (isControl(n) || n.afterLink || n.scroll || n.type === 'html')
        controls.push({
          id: n.id,
          ...(instance && { instance }),
          ...(n.type === 'html' && { embedded: true }),
          ...interactionInfo(n),
        })
      if (n.type === 'instance' && controls.length < limit) {
        const next = expand(d, map, n, branch, initial)
        visit(next.master, next.tree, instance || n.id, next)
      }
      for (const child of children(tree, n.id)) {
        if (controls.length >= limit) break
        visit(child, tree, instance, branch)
      }
    }
    visit(frame, d)
    return controls
  }
  function review(doc, prepared) {
    const { d, map } = prepared || layout(doc),
      issues = []
    const add = (n, level, title, fix) =>
      issues.push({ id: n.id, level, title, fix })
    function lum(hex) {
      if (!/^#[a-f0-9]{6}$/i.test(hex)) return null
      return hex
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16) / 255)
        .reduce(
          (a, c, i) =>
            a +
            [0.2126, 0.7152, 0.0722][i] *
              (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
          0,
        )
    }
    for (const n of d.nodes) {
      if (n.type === 'page' || n.ax == null) continue
      const p = map.get(n.parent),
        siblings = children(d, p.id)
      if (
        p.type !== 'page' &&
        (n.x < 0 ||
          n.y < 0 ||
          (n.x + n.w > p.w + 1 && !['horizontal', 'both'].includes(p.scroll)) ||
          (n.y + n.h > p.h + 1 && !['vertical', 'both'].includes(p.scroll)))
      )
        add(
          n,
          p.clip || p.scroll ? 'error' : 'review',
          'Extends beyond ' + (p.name || p.id),
          'Check cropped content. Resize the parent or reduce padding and gaps before shrinking text.',
        )
      // Conservative stacking check. Play can confirm the actual foreground
      // element at a given viewport, including text glyphs and dynamic layers.
      if (isControl(n) && !n.hidden && !n.rotation && !n.visibleWhen) {
        const cover = siblings
          .slice(siblings.indexOf(n) + 1)
          .reverse()
          .find(
            (s) =>
              s.type === 'rect' &&
              !s.hidden &&
              !s.rotation &&
              !s.visibleWhen &&
              !s.mask &&
              s.opacity !== 0 &&
              s.x <= n.x &&
              s.y <= n.y &&
              s.x + s.w >= n.x + n.w &&
              s.y + s.h >= n.y + n.h &&
              (isControl(s) || /^#[a-f0-9]{6}$/i.test(color(d, s.fill))),
          )
        if (cover)
          add(
            n,
            'review',
            'Control may be covered by ' + cover.id,
            'Test the hit area in Play. Put the control above its background and label or make the enclosing group interactive.',
          )
      }
      if (isControl(n) && !n.hidden && Math.min(n.w, n.h) < 44)
        add(
          n,
          'review',
          'Small interactive target',
          'Increase the hit area to 44 × 44 or larger for touch, keeping the visible icon compact.',
        )
      if (n.type === 'text' && (n.text || n.playTemplate || n.inputType)) {
        const size = n.size || 16,
          ls = lines(n)
        if (size < 12)
          add(
            n,
            'review',
            'Small type',
            'Try 12–14 px for labels and 16 px for reading. Check at actual size.',
          )
        if (
          (ls.length - 1) * (n.lineHeight || size * 1.25) + size > n.h + 1 ||
          ls.some((l) => width(l, n) > n.w + 2)
        )
          add(
            n,
            'error',
            'Text may overflow',
            'Give the copy more width or height. Verify the longest translated string at 100%.',
          )
        let bg = p,
          uncertain = false,
          cur = n
        while (bg) {
          const peers = children(d, bg.id)
          const under = peers
            .slice(0, peers.indexOf(cur))
            .reverse()
            .find(
              (b) =>
                !b.hidden &&
                b.x < cur.x + cur.w &&
                b.y < cur.y + cur.h &&
                b.x + b.w > cur.x &&
                b.y + b.h > cur.y &&
                (b.fill || b.type === 'image'),
            )
          if (under) {
            bg = under
            uncertain =
              under.type !== 'rect' ||
              under.opacity < 1 ||
              under.x > cur.x ||
              under.y > cur.y ||
              under.x + under.w < cur.x + cur.w ||
              under.y + under.h < cur.y + cur.h
            break
          }
          if (bg.fill && bg.fill !== 'none') break
          cur = bg
          bg = map.get(bg.parent)
        }
        const a = lum(color(d, n.fill)),
          b = lum(color(d, bg?.fill)),
          min = size >= 24 || (size >= 19 && n.weight >= 700) ? 3 : 4.5
        if (
          uncertain ||
          a == null ||
          b == null ||
          n.opacity < 1 ||
          bg?.opacity < 1
        )
          add(
            n,
            'review',
            'Check text against artwork',
            'Inspect the least legible area at actual size. Add an opaque backing if necessary.',
          )
        else {
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          if (ratio < min)
            add(
              n,
              'error',
              'Estimated contrast ' + ratio.toFixed(2) + ':1',
              'Change foreground or background for at least ' +
                min +
                ':1. Preserve the semantic color token.',
            )
        }
      }
      if (n.type === 'frame') {
        const kids = children(d, n.id).filter((x) => !x.hidden)
        const texts = kids.filter((x) => x.type === 'text')
        if (texts.length >= 3 && new Set(texts.map((x) => x.size)).size === 1)
          add(
            n,
            'review',
            'Flat type hierarchy',
            'Choose one leading message. Test a larger, stronger heading with quieter supporting copy.',
          )
        if (!prototypeControls({ d, map }, n, 1).length)
          add(
            n,
            'review',
            'No direct prototype action',
            'If this is a task screen, wire the primary next step and make the result reversible.',
          )
        if (new Set(texts.map((x) => x.size)).size > 6)
          add(
            n,
            'review',
            'Many type sizes',
            'Consolidate near-duplicates into title, body and label styles.',
          )
        for (const t of texts) {
          const near = texts.find((z) => z !== t && z.x < t.x && t.x - z.x <= 3)
          if (near)
            add(
              t,
              'review',
              'Left edge differs by ' + (t.x - near.x) + ' px',
              'Align with ' + near.id + ' unless this is optical compensation.',
            )
        }
      }
      if (n.type === 'html')
        add(
          n,
          'review',
          'Embedded interface',
          'Run accessibility and overflow checks in the HTML Lab. Test focus order and error recovery by keyboard.',
        )
    }
    return issues
  }
  // Candidates are numbered from 1 in each independent presentation. Reverse
  // only the candidate order, never the viewports or states inside a candidate.
  function orderCheck(first, second, count = 2) {
    const valid = (x) =>
      x === 'tie' || (Number.isInteger(x) && x >= 1 && x <= count)
    if (
      !Number.isInteger(count) ||
      count < 2 ||
      !valid(first) ||
      !valid(second)
    )
      throw Error('Invalid visual preference.')
    const reversed = second === 'tie' ? 'tie' : count + 1 - second
    const inconsistent = first !== reversed
    return {
      positions: [first, second],
      choices: [first, reversed],
      inconsistent,
      outcome: inconsistent
        ? 'inconsistent'
        : first === 'tie'
          ? 'tie'
          : 'winner',
      winner: inconsistent || first === 'tie' ? null : first,
    }
  }
  const api = {
    orderCheck,
    index,
    checkLocks,
    scopes,
    exportDesign,
    layerBudget,
    preferencesFor,
    preferenceConflicts,
    imageBox,
    fieldTypes,
    playTargets,
    color,
    lines,
    referenceList,
    apply,
    validate,
    layout,
    measure,
    expand,
    remapActions,
    blendModes,
    clipGeometry,
    rich,
    textStep,
    svg,
    review,
    interactionInfo,
    isControl,
    prototypeControls,
    children,
    escape,
    types,
  }
  if (typeof module !== 'undefined') module.exports = api
  else root.Engine = api
})(globalThis)
