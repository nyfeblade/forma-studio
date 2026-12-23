// Forma's supported DTCG 2025.10 subset. Store authored values, resolve only for rendering.
;(function (root) {
  const fields = {
    fontFamily: 'fontFamily',
    fontSize: 'dimension',
    fontWeight: 'fontWeight',
    letterSpacing: 'dimension',
    lineHeight: 'number',
  }
  const bindings = {
    text: 'string',
    hidden: 'boolean',
    w: 'dimension',
    h: 'dimension',
    x: 'dimension',
    y: 'dimension',
    shadow: 'shadow',
    gradient: 'gradient',
    fill: 'color',
    stroke: 'color',
    minColumnWidth: 'dimension',
    gap: 'dimension',
    pad: 'dimension',
    padLeft: 'dimension',
    padTop: 'dimension',
    padRight: 'dimension',
    padBottom: 'dimension',
    rowGap: 'dimension',
    columnGap: 'dimension',
    minW: 'dimension',
    minH: 'dimension',
    maxW: 'dimension',
    maxH: 'dimension',
    basis: 'dimension',

    radius: 'dimension',
    size: 'dimension',
    strokeWidth: 'dimension',
    lineHeight: 'dimension',
    weight: 'fontWeight',
    letterSpacing: 'dimension',
    typography: 'typography',
    opacity: 'number',
  }
  const valid = (k) =>
    typeof k === 'string' &&
    /^[\w-]{1,64}$/.test(k) &&
    !Object.hasOwn(Object.prototype, k) &&
    k !== 'prototype'
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x)
  const alias = (v) => typeof v === 'string' && v.match(/^\{([^{}]+)\}$/)?.[1]
  const px = (v) => v.value * (v.unit === 'rem' ? 16 : 1)
  const colour = (v) =>
    '#' +
    [...v.components, ...(v.alpha < 1 ? [v.alpha] : [])]
      .map((x) =>
        Math.round(x * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  function compile(tree) {
    const raw = new Map(),
      resolved = new Map(),
      stack = new Set(),
      names = new Set()
    function visit(item, path = '', type) {
      if (!obj(item)) throw Error('Expected token group at ' + path)
      type = item.$type ?? type
      if (Object.hasOwn(item, '$value')) {
        if (!path) throw Error('A token needs a name')
        const key = path.replaceAll('.', '-')
        if (names.has(key)) throw Error('CSS variable collision at ' + path)
        names.add(key)
        raw.set(path, { ...item, $type: type })
        return
      }
      for (const [key, v] of Object.entries(item)) {
        if (
          [
            '$type',
            '$description',
            '$extensions',
            '$deprecated',
            '$schema',
          ].includes(key)
        )
          continue
        if (!valid(key))
          throw Error('Unsupported token key ' + key + ' in ' + path)
        visit(v, path ? path + '.' + key : key, type)
      }
    }
    visit(tree)
    const unit = (v, units) =>
      obj(v) && Number.isFinite(v.value) && units.includes(v.unit)
    const channel = (x) => Number.isFinite(x) && x >= 0 && x <= 1
    function value(t, v, path) {
      const ref = alias(v)
      if (ref) {
        const r = get(ref, path)
        if (t && t !== r.type)
          throw Error('Type mismatch at ' + path + ' → ' + ref)
        return r.value
      }
      if (t === 'shadow' && obj(v)) {
        const part = (k) => value('dimension', v[k], path + '.' + k)
        const shadow = {
          color: value('color', v.color, path + '.color'),
          offsetX: part('offsetX'),
          offsetY: part('offsetY'),
          blur: part('blur'),
          spread: part('spread'),
        }
        if (
          px(shadow.blur) < 0 ||
          (v.inset != null && typeof v.inset !== 'boolean')
        )
          throw Error('Invalid shadow at ' + path)
        return { ...shadow, inset: v.inset === true }
      }
      if (
        t === 'gradient' &&
        Array.isArray(v) &&
        v.length >= 2 &&
        v.length <= 16
      ) {
        return v.map((stop, i) => {
          const position = value(
            'number',
            stop?.position,
            path + '.' + i + '.position',
          )
          if (!channel(position))
            throw Error('Invalid gradient stop at ' + path)
          return {
            position,
            color: value('color', stop.color, path + '.' + i + '.color'),
          }
        })
      }
      if (t === 'transition' && obj(v))
        return {
          duration: value('duration', v.duration, path + '.duration'),
          delay: value('duration', v.delay, path + '.delay'),
          timingFunction: value(
            'cubicBezier',
            v.timingFunction,
            path + '.timingFunction',
          ),
        }
      if (
        t === 'border' &&
        obj(v) &&
        ['solid', 'dashed', 'dotted', 'double', 'none'].includes(v.style)
      )
        return {
          color: value('color', v.color, path + '.color'),
          width: value('dimension', v.width, path + '.width'),
          style: v.style,
        }
      if (t === 'typography' && obj(v)) {
        const style = Object.fromEntries(
          Object.entries(fields).map(([k, type]) => [
            k,
            value(type, v[k], path + '.' + k),
          ]),
        )
        if (style.lineHeight <= 0 || px(style.fontSize) <= 0)
          throw Error('Invalid type scale at ' + path)
        return style
      }
      if (
        (t === 'string' && typeof v === 'string' && v.length <= 16384) ||
        (t === 'boolean' && typeof v === 'boolean') ||
        (t === 'color' &&
          v?.colorSpace === 'srgb' &&
          Array.isArray(v.components) &&
          v.components.length === 3 &&
          v.components.every(channel) &&
          (v.alpha === undefined || channel(v.alpha))) ||
        (t === 'dimension' && unit(v, ['px', 'rem'])) ||
        (t === 'duration' && unit(v, ['s', 'ms']) && v.value >= 0) ||
        (t === 'fontFamily' &&
          [v].flat().length &&
          [v]
            .flat()
            .every((s) => typeof s === 'string' && /^[\w -]{1,80}$/.test(s))) ||
        (t === 'number' && Number.isFinite(v)) ||
        (t === 'fontWeight' && Number.isFinite(v) && v >= 1 && v <= 1000) ||
        (t === 'cubicBezier' &&
          Array.isArray(v) &&
          v.length === 4 &&
          v.every(Number.isFinite) &&
          channel(v[0]) &&
          channel(v[2]))
      )
        return v
      throw Error(
        'Invalid or unsupported ' + (t || 'token type') + ' at ' + path,
      )
    }
    function get(path, source) {
      if (resolved.has(path)) return resolved.get(path)
      if (!raw.has(path))
        throw Error('Missing token ' + path + ' referenced by ' + source)
      if (stack.has(path))
        throw Error('Circular token alias ' + [...stack, path].join(' → '))
      stack.add(path)
      const item = raw.get(path),
        ref = alias(item.$value)
      const type = item.$type || (ref && get(ref, path).type)
      const result = {
        type,
        value: value(type, item.$value, path),
        raw: item.$value,
        description: item.$description,
      }
      resolved.set(path, result)
      stack.delete(path)
      return result
    }
    for (const path of raw.keys()) get(path)
    return resolved
  }
  function check(lib) {
    if (
      !obj(lib.themes) ||
      !valid(lib.theme) ||
      !Object.hasOwn(lib.themes, lib.theme)
    )
      throw Error('Select an existing library theme.')
    const active = compile(lib.themes[lib.theme])
    for (const [name, tree] of Object.entries(lib.themes)) {
      if (!valid(name)) throw Error('Invalid theme ' + name)
      if (name === lib.theme) continue
      const other = compile(tree)
      for (const k of new Set([...active.keys(), ...other.keys()]))
        if (other.get(k)?.type !== active.get(k)?.type)
          throw Error(
            'Theme ' + name + ' has missing or incompatible token ' + k,
          )
    }
    return active
  }
  function resolve(d, inherited = {}, preview = false, cacheScope = {}) {
    if (!d.libraries && !d.nodes.some((n) => n.bindings || n.modes))
      return d.nodes
    const libs = (cacheScope.libs ??= new Map(
      Object.entries(d.libraries || {}).map(([k, v]) => {
        if (!valid(k)) throw Error('Invalid namespace')
        return [k, check(v)]
      }),
    ))
    const byId = new Map(d.nodes.map((n) => [n.id, n])),
      cache = new Map(),
      trees = (cacheScope.trees ??= new Map())
    function scope(n) {
      if (!n) return inherited
      if (cache.get(n) === null) throw Error('Circular mode inheritance')
      if (cache.has(n)) return cache.get(n)
      cache.set(n, null)
      const modes = scope(byId.get(n.parent))
      if (n.modes != null) {
        if (!obj(n.modes)) throw Error('Expected variable modes on ' + n.id)
        for (const [ns, mode] of Object.entries(n.modes))
          if (
            !valid(ns) ||
            !valid(mode) ||
            !Object.hasOwn(d.libraries?.[ns]?.themes || {}, mode)
          )
            throw Error('Unknown mode ' + ns + '.' + mode + ' on ' + n.id)
      }
      const next = n.modes ? { ...modes, ...n.modes } : modes
      cache.set(n, next)
      return next
    }
    const out = []
    for (const n of d.nodes) {
      const modes = scope(n)
      const extra =
        preview && Object.keys(modes).length ? { effectiveModes: modes } : {}
      if (!n.bindings) {
        out.push(extra.effectiveModes ? { ...n, ...extra } : n)
        continue
      }
      const props = {}
      for (const [field, path] of Object.entries(n.bindings)) {
        const [ns, ...keys] = String(path).split('.')
        if (field === 'text' && n.type !== 'text')
          throw Error('Bind text only to text layers.')
        let tokens = libs.get(ns)
        if (tokens && Object.hasOwn(modes, ns)) {
          const tree = d.libraries[ns].themes[modes[ns]]
          if (!trees.has(tree)) trees.set(tree, compile(tree))
          tokens = trees.get(tree)
        }
        const t = tokens?.get(keys.join('.'))
        if (!t || t.type !== bindings[field])
          throw Error(
            'Expected ' +
              (bindings[field] || 'supported binding') +
              ' for ' +
              n.id +
              '.' +
              field +
              ' at ' +
              path,
          )
        const v = t.value
        if (field === 'shadow') {
          if (px(v.spread) || v.inset || px(v.blur) > 256)
            throw Error(
              'Canvas shadows require zero spread, no inset and blur up to 256 at ' +
                path,
            )
          props.shadow = {
            x: px(v.offsetX),
            y: px(v.offsetY),
            blur: px(v.blur),
            color: colour(v.color),
          }
        } else if (field === 'gradient')
          props.gradient = {
            type: 'linear',
            angle: n.gradient?.angle ?? 180,
            stops: v.map((s) => ({
              offset: s.position,
              color: colour(s.color),
            })),
          }
        else if (field === 'typography') {
          if (n.type !== 'text')
            throw Error('Typography requires text on ' + n.id)
          Object.assign(props, {
            fontFamily: [v.fontFamily].flat().join(','),
            weight: v.fontWeight,
            size: px(v.fontSize),
            letterSpacing: px(v.letterSpacing),
            lineHeight: px(v.fontSize) * v.lineHeight,
          })
        } else
          props[field] =
            t.type === 'color' ? colour(v) : t.type === 'dimension' ? px(v) : v
      }
      if (
        (props.w != null && props.w <= 0) ||
        (props.h != null && props.h <= 0)
      )
        throw Error('Invalid bound size on ' + n.id)
      out.push({ ...n, ...props, ...extra })
    }
    return out
  }
  function edit(d, o) {
    if (!valid(o.namespace) || !d.libraries?.[o.namespace])
      throw Error('Choose an installed library.')
    const lib = d.libraries[o.namespace]
    if (o.op === 'theme') {
      lib.theme = o.theme
      return
    }
    const parts = o.path.split('.')
    if (!parts.every(valid)) throw Error('Invalid token path')
    const themes = o.theme ? [o.theme] : [lib.theme]
    for (const t of themes) {
      if (!valid(t) || !lib.themes[t]) throw Error('Unknown theme')
      let item = lib.themes[t]
      for (const key of parts) item = item?.[key]
      if (!item || !Object.hasOwn(item, '$value'))
        throw Error('Unknown token ' + o.path)
      item.$value = structuredClone(o.value)
    }
  }
  function css(lib, ns = 'forma') {
    check(lib)
    if (!valid(ns)) throw Error('Invalid CSS prefix')
    const name = (k) => '--' + ns + '-' + k.replaceAll('.', '-')
    const string = (t, v) =>
      t === 'string'
        ? JSON.stringify(v).replaceAll('<', '\\3c ')
        : t === 'boolean'
          ? v
            ? '1'
            : '0'
          : t === 'shadow'
            ? (v.inset ? 'inset ' : '') +
              [v.offsetX, v.offsetY, v.blur, v.spread, v.color]
                .map((x, i) => string(i === 4 ? 'color' : 'dimension', x))
                .join(' ')
            : t === 'gradient'
              ? 'linear-gradient(' +
                v
                  .map((s) => colour(s.color) + ' ' + 100 * s.position + '%')
                  .join(', ') +
                ')'
              : t === 'transition'
                ? string('duration', v.duration) +
                  ' ' +
                  string('cubicBezier', v.timingFunction) +
                  ' ' +
                  string('duration', v.delay)
                : t === 'border'
                  ? string('dimension', v.width) +
                    ' ' +
                    v.style +
                    ' ' +
                    colour(v.color)
                  : t === 'color'
                    ? colour(v)
                    : t === 'fontFamily'
                      ? [v].flat().join(', ')
                      : t === 'cubicBezier'
                        ? 'cubic-bezier(' + v.join(', ') + ')'
                        : obj(v)
                          ? v.value + v.unit
                          : String(v)
    return Object.entries(lib.themes)
      .map(([theme, tree]) => {
        const declarations = new Map()
        function add(k, v) {
          if (declarations.has(k)) throw Error('CSS variable collision at ' + k)
          declarations.set(k, '  ' + k + ': ' + v + ';')
        }
        for (const [k, { type, raw, value }] of compile(tree)) {
          const ref = alias(raw)
          if (type === 'typography') {
            for (const [prop, t] of Object.entries(fields)) {
              const suffix =
                '-' + prop.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
              const source = alias(raw[prop])
              add(
                name(k) + suffix,
                ref
                  ? 'var(' + name(ref) + suffix + ')'
                  : source
                    ? 'var(' + name(source) + ')'
                    : string(t, value[prop]),
              )
            }
          } else
            add(name(k), ref ? 'var(' + name(ref) + ')' : string(type, value))
        }
        return (
          (theme === lib.theme ? ':root, ' : '') +
          '[data-theme="' +
          theme +
          '"] {\n' +
          [...declarations.values()].join('\n') +
          '\n}'
        )
      })
      .join('\n')
  }
  const api = { compile, check, resolve, css, edit, bindings, valid, colour }
  if (typeof module !== 'undefined') module.exports = api
  else root.FormaTokens = api
})(globalThis)
