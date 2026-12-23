const fs = require('node:fs'),
  path = require('node:path')
const E = require('./engine'),
  T = require('./tokens')
const { locations, writeNew } = require('./storage.cjs')
const defaultHome = path.resolve(
  process.env.FORMA_LIBRARY_DIR ||
    path.join(
      path.dirname(locations({ ...process.env, FORMA_PROJECT: '' }).project),
      'libraries',
    ),
)
const builtin = require('./essentials.json')
const ident = (k) => T.valid(k) && /^[a-zA-Z]/.test(k)
const keys =
  'id type parent name x y w h fill stroke strokeWidth radius opacity rotation hidden clip scroll inputType required minLength stateKey matchKey choices errorText setKey setValue visibleWhen playAction layout pad gap stretch align text font size weight lineHeight letterSpacing fontFamily ref overrides bindings slot guide path viewBox shadow blur backdropBlur gradient'.split(
    ' ',
  )
keys.push(
  ...require('./layout').keys,
  'modes',
  'variants',
  'maskId',
  'blendMode',
  'strokeDash',
  'corners',
  'fills',
  'interactions',
  'motionKey',
  'playTemplate',
  'swaps',
  'variant',
  'variantKey',
  'runs',
)
const restrict = (node) =>
  Object.fromEntries(Object.entries(node).filter(([k]) => keys.includes(k)))
function validate(b) {
  if (
    b?.format !== 'forma-library' ||
    b.schemaVersion !== 1 ||
    !ident(b.name) ||
    typeof b.version !== 'string' ||
    !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(b.version)
  )
    throw Error(
      'Expected a Forma library v1 with a name and major.minor.patch version.',
    )
  if (!Array.isArray(b.nodes) || JSON.stringify(b).length > 2000000)
    throw Error('A library needs a nodes array and must fit in 2 MB.')
  T.check(b)
  const ids = new Set(b.nodes.map((n) => n.id))
  for (const n of b.nodes) {
    if (
      !ident(n.id) ||
      n.id === 'page' ||
      ['page', 'html', 'image'].includes(n.type) ||
      Object.keys(n).some((k) => !keys.includes(k))
    )
      throw Error(
        'Unsupported library layer ' +
          n.id +
          '. Use portable text, vectors and component layers.',
      )
    if (n.parent ? !ids.has(n.parent) : n.type !== 'component')
      throw Error('Missing parent for ' + n.id)
    if (n.type === 'instance' && !ids.has(n.ref))
      throw Error('Missing master ' + n.ref)
    if (
      [
        n.fill,
        n.stroke,
        ...(n.fills || []),
        ...(n.gradient?.stops || []).map((s) => s.color),
      ].some((c) => String(c).startsWith('$'))
    )
      throw Error('Use token bindings in portable libraries.')
  }
  E.apply({ nodes: [{ id: 'main', type: 'page' }] }, install(b, 'test'))
  return b
}
function install(b, ns, theme = b.theme) {
  if (!ident(ns) || ns.length > 28)
    throw Error('Choose a short library namespace starting with a letter.')
  const id = (k) => ns + '_' + k
  const textIds = new Set(
    b.nodes.filter((n) => n.type === 'text').map((n) => n.id),
  )
  return [
    {
      op: 'installLibrary',
      namespace: ns,
      library: { name: b.name, version: b.version, themes: b.themes, theme },
    },
    ...(b.nodes.length
      ? [
          {
            op: 'add',
            node: { id: id('page'), type: 'page', name: b.name + ' · ' + ns },
          },
        ]
      : []),
    ...b.nodes.map((n) => {
      const node = { ...n, id: id(n.id), parent: id(n.parent || 'page') }
      if (n.maskId) node.maskId = id(n.maskId)
      if (n.interactions)
        node.interactions = E.remapActions(
          n.interactions,
          new Map(b.nodes.map((x) => [x.id, id(x.id)])),
        )
      if (n.modes)
        node.modes = Object.hasOwn(n.modes, 'self')
          ? { [ns]: n.modes.self }
          : {}
      if (n.ref) node.ref = id(n.ref)
      if (n.variants)
        node.variants = Object.fromEntries(
          Object.entries(n.variants).map(([k, v]) => [k, id(v)]),
        )
      if (n.swaps)
        node.swaps = Object.fromEntries(
          Object.entries(n.swaps).map(([k, v]) => [id(k), id(v)]),
        )
      if (n.overrides)
        node.overrides = Object.fromEntries(
          Object.entries(n.overrides).map(([k, v]) => [
            textIds.has(k) ? id(k) : k,
            v,
          ]),
        )
      if (n.bindings)
        node.bindings = Object.fromEntries(
          Object.entries(n.bindings).map(([k, v]) => [k, ns + '.' + v]),
        )
      return { op: 'add', node }
    }),
  ]
}
function pack(d, a) {
  const ns = a.namespace
  if (ns && (!ident(ns) || !Object.hasOwn(d.libraries || {}, ns)))
    throw Error('Choose an installed namespace.')
  const origin = ns ? d.libraries[ns] : null
  const b = {
    format: 'forma-library',
    schemaVersion: 1,
    name: a.name || origin?.name || 'local',
    version: a.version || origin?.version || '1.0.0',
    theme: origin?.theme || 'light',
    themes: structuredClone(origin?.themes || { light: {} }),
    nodes: [],
  }
  const selected = new Set()
  function collect(id) {
    if (selected.has(id)) return
    const node = d.nodes.find((n) => n.id === id)
    if (!node) throw Error('Unknown layer ' + id)
    selected.add(id)
    if (node.ref) collect(node.ref)
    for (const dep of [
      ...Object.values(node.variants || {}),
      ...Object.values(node.swaps || {}),
    ])
      collect(dep)
    E.children(d, id).forEach((c) => collect(c.id))
  }
  const masters =
    a.componentIds ??
    (ns
      ? E.children(d, ns + '_page')
          .filter((n) => n.type === 'component')
          .map((n) => n.id)
      : [])
  for (const id of masters) {
    if (!d.nodes.some((n) => n.id === id && n.type === 'component'))
      throw Error('Choose a component master for ' + id)
    collect(id)
  }
  const rename = (k) =>
    ns && k.startsWith(ns + '_') ? k.slice(ns.length + 1) : k
  function local(key) {
    const c = d.tokens?.[key]
    if (!T.valid(key) || !/^#[a-f0-9]{6}$/i.test(c))
      throw Error('Unsupported local color ' + key)
    for (const tree of Object.values(b.themes)) {
      const group = (tree.local ??= {})
      const value = {
        $type: 'color',
        $value: {
          colorSpace: 'srgb',
          components: c
            .slice(1)
            .match(/../g)
            .map((x) => parseInt(x, 16) / 255),
        },
      }
      if (group[key] && JSON.stringify(group[key]) !== JSON.stringify(value))
        throw Error('Conflicting local color ' + key)
      group[key] = value
    }
    return 'local.' + key
  }
  if (!ns && !masters.length) Object.keys(d.tokens || {}).forEach(local)
  for (const n of d.nodes.filter((n) => selected.has(n.id))) {
    if (
      n.interactions?.some((r) =>
        [...r.actions, ...(r.else || [])].some(
          (a) => a.target && !selected.has(a.target),
        ),
      ) ||
      E.playTargets.some((key) => n[key]) ||
      n.type === 'html' ||
      n.type === 'image'
    )
      throw Error(
        'Remove page links, embedded HTML and images from ' +
          n.id +
          ' before sharing it.',
      )
    const node = { ...restrict(n), id: rename(n.id) }
    if (!selected.has(n.parent)) delete node.parent
    else node.parent = rename(n.parent)
    if (n.maskId) node.maskId = rename(n.maskId)
    if (n.interactions)
      node.interactions = E.remapActions(
        n.interactions,
        new Map([...selected].map((id) => [id, rename(id)])),
      )
    if (n.modes) {
      if (Object.keys(n.modes).some((k) => k !== ns))
        throw Error('Pack one namespace at a time for variable modes.')
      node.modes = n.modes[ns] ? { self: n.modes[ns] } : {}
    }
    if (n.ref) node.ref = rename(n.ref)
    if (n.variants)
      node.variants = Object.fromEntries(
        Object.entries(n.variants).map(([k, v]) => [k, rename(v)]),
      )
    if (n.swaps)
      node.swaps = Object.fromEntries(
        Object.entries(n.swaps).map(([k, v]) => [rename(k), rename(v)]),
      )
    if (n.overrides)
      node.overrides = Object.fromEntries(
        Object.entries(n.overrides).map(([k, v]) => [rename(k), v]),
      )
    if (n.bindings)
      node.bindings = Object.fromEntries(
        Object.entries(n.bindings).map(([k, v]) => {
          if (!ns || !v.startsWith(ns + '.'))
            throw Error('Select the source namespace for ' + v)
          return [k, v.slice(ns.length + 1)]
        }),
      )
    for (const f of ['fill', 'stroke'])
      if (node[f]?.startsWith('$')) {
        if (!node.bindings?.[f])
          (node.bindings ??= {})[f] = local(node[f].slice(1))
        delete node[f]
      }
    b.nodes.push(node)
  }
  return validate(b)
}
function catalog(home) {
  const all = [builtin]
  if (fs.existsSync(home))
    for (const f of fs.readdirSync(home, { withFileTypes: true })) {
      if (f.isFile() && f.name.endsWith('.forma-library.json')) {
        try {
          all.push(
            validate(
              JSON.parse(fs.readFileSync(path.join(home, f.name), 'utf8')),
            ),
          )
        } catch (e) {
          console.error('Skipped invalid library ' + f.name + ': ' + e.message)
        }
      }
    }
  return all
}
function info(b) {
  return {
    name: b.name,
    version: b.version,
    theme: b.theme,
    themes: Object.keys(b.themes),
    tokens: T.check(b).size,
    components: b.nodes
      .filter((n) => n.type === 'component')
      .map((n) => ({
        id: n.id,
        name: n.name,
        w: n.w,
        h: n.h,
        guide: n.guide,
        slots: b.nodes
          .filter((s) => s.parent === n.id && s.type === 'text')
          .map((s) => ({ key: s.slot || s.id, text: s.text })),
      })),
  }
}
function source(a, home) {
  if (a.bundle) return validate(a.bundle)
  if (a.tokens)
    return validate({
      format: 'forma-library',
      schemaVersion: 1,
      name: a.name || 'custom',
      version: a.version || '1.0.0',
      nodes: [],
      theme: a.theme || 'light',
      themes: { [a.theme || 'light']: a.tokens },
    })
  const found = catalog(home).filter(
    (b) => b.name === a.name && (!a.version || a.version === b.version),
  )
  if (found.length !== 1)
    throw Error('Choose a library name and version from list.')
  return validate(found[0])
}
function request(d, a, home = defaultHome) {
  const revision = d.revision
  if (['updates', 'planUpdate', 'update'].includes(a.action)) {
    const all = catalog(home),
      { newer, update } = require('./library-update.cjs')
    const updates = Object.entries(d.libraries || {}).flatMap(
      ([namespace, v]) =>
        all
          .filter((b) => v.name === b.name && newer(b.version, v.version))
          .map((b) => ({
            namespace,
            name: b.name,
            from: v.version,
            to: b.version,
          })),
    )
    if (a.action === 'updates') return { revision, updates }
    if (!ident(a.namespace) || !d.libraries?.[a.namespace])
      throw Error('Choose an installed namespace.')
    const v = d.libraries[a.namespace]
    const previous = v.baseline
      ? validate(v.baseline)
      : all.find((b) => b.name === v.name && v.version === b.version)
    if (!previous)
      throw Error(
        'Missing original library version. Keep this copy and install the update in another namespace.',
      )
    if (!a.version && !a.bundle) throw Error('Select a target library version.')
    const incoming = source(
      { name: v.name, version: a.version, bundle: a.bundle },
      home,
    )
    const { report, next } = update(d, a.namespace, previous, incoming, install)
    if (a.action === 'planUpdate') {
      if (a.preview && !report.conflicts.length)
        report.preview = E.exportDesign(next)
      return report
    }
    if (a.revision !== revision)
      throw Error('Revision conflict. Review the updated board.')
    if (report.conflicts.length)
      throw Error(
        'Update conflict. No changes saved. ' + report.conflicts.join(', '),
      )
    return { ...report, candidate: next }
  }
  if (a.action === 'list')
    return {
      revision,
      available: catalog(home).map(info),
      installed: Object.entries(d.libraries || {}).map(([namespace, b]) => ({
        namespace,
        name: b.name,
        version: b.version,
        theme: b.theme,
        themes: Object.keys(b.themes),
      })),
    }
  if (a.action === 'preview') {
    const b = a.namespace
      ? pack(d, a)
      : source({ ...a, name: a.name || 'essentials' }, home)
    const { example, css } = require('./comparison.cjs')
    const item = example(b, a.component, a.state, a.theme || b.theme, a.slots)
    const { design, ...result } = item
    const styles = fs
      .readFileSync(path.join(__dirname, 'invite.html'), 'utf8')
      .split('<style>')[1]
      .split('</style>')[0]
      .replace('/*THEME*/', () => T.css(b, 'ui'))
    return {
      revision,
      ...result,
      css: styles + css,
      html:
        '<div class="sample" data-theme="' +
        item.theme +
        '" style="--w:' +
        item.width +
        'px;--h:' +
        item.height +
        'px">' +
        item.html +
        '</div>',
    }
  }
  if (a.action === 'inspect') {
    const b = a.namespace ? pack(d, a) : source(a, home)
    return {
      revision,
      ...info(b),
      values: Object.fromEntries(T.compile(b.themes[a.theme || b.theme])),
    }
  }
  if (a.action === 'install') {
    const b = source(a, home),
      ns = a.namespace || b.name
    const ops = install(b, ns, a.theme)
    ops[0].library.baseline = structuredClone(b)
    E.apply(d, ops)
    return {
      ops,
      namespace: ns,
      components: ops
        .filter((o) => o.node?.type === 'component')
        .map((o) => o.node.id),
    }
  }
  if (a.action === 'place') {
    const master = d.nodes.find(
      (n) => n.id === a.component && n.type === 'component',
    )
    if (!master) throw Error('Choose an installed component ID.')
    const overrides = {}
    for (const [key, v] of Object.entries(a.slots || {})) {
      const text = E.children(d, master.id).find(
        (c) => c.type === 'text' && (c.slot || c.id) === key,
      )
      if (!text || typeof v !== 'string')
        throw Error('Unknown text slot ' + key)
      overrides[text.id] = v
    }
    const id = a.id || 'i' + require('node:crypto').randomUUID()
    return {
      id,
      ops: [
        {
          op: 'add',
          node: {
            type: 'instance',
            id,
            ref: master.id,
            parent: a.parent,
            x: a.x ?? 0,
            y: a.y ?? 0,
            w: master.w,
            h: master.h,
            overrides,
            name: master.name,
          },
        },
      ],
    }
  }
  if (a.action === 'publish') {
    if (revision !== a.revision || !a.version || !a.name)
      throw Error(
        'Supply current revision, name and version to publish locally.',
      )
    const b = pack(d, a)
    if (b.name === builtin.name) throw Error('Choose your own library name.')
    fs.mkdirSync(home, { recursive: true, mode: 0o700 })
    const file = path.join(
      home,
      b.name + '-' + b.version + '.forma-library.json',
    )
    try {
      writeNew(file, JSON.stringify(b, null, 2))
    } catch (e) {
      if (e.code === 'EEXIST')
        throw Error('This library version exists. Choose a new version.')
      throw e
    }
    return { revision, ...info(b) }
  }
  if (a.action === 'export') {
    const b =
      (a.bundle || a.name) && !a.namespace && !a.componentIds
        ? source(a, home)
        : pack(d, a)
    const format = a.format || 'library'
    const result = { revision, format }
    if (format === 'css') result.data = T.css(b, a.namespace || b.name)
    else if (format === 'tokens') result.data = b.themes[a.theme || b.theme]
    else if (format === 'library') result.data = b
    else if (format === 'html') {
      if (
        !b.nodes.some((n) => n.id === 'button') ||
        !T.check(b).has('color.action')
      )
        throw Error(
          'The runnable invitation example requires the Essentials token set.',
        )
      const font = fs
        .readFileSync(path.join(__dirname, 'inter.woff2'))
        .toString('base64')
      const notice = fs.readFileSync(
        path.join(__dirname, 'Inter-LICENSE'),
        'utf8',
      )
      const face =
        '/* ' +
        notice +
        ' */\n@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,' +
        font +
        ') format("woff2")}\n'
      result.data = fs
        .readFileSync(path.join(__dirname, 'invite.html'), 'utf8')
        .replace('/*THEME*/', () => face + T.css(b, 'ui'))
        .replace('/*DEFAULT*/', b.theme)
        .replace(
          '/*LOCALE*/',
          ['en', 'de', 'ar'].includes(a.locale) ? a.locale : 'en',
        )
    }
    if (!result.data) throw Error('Check the requested format and theme.')
    return result
  }
  throw Error('Choose list, inspect, install, place, export or publish.')
}
module.exports = { request, pack, validate, install, info }
