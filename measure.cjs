// Serialized into the browser. Use visible elements in the captured viewport.
// Page copy is untrusted reference material. Never insert it as markup.
function measureViewport() {
  const { innerWidth: w, innerHeight: h } = window
  const round = Math.round
  const styles = new Map()
  const css = (el) => {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el))
    return styles.get(el)
  }
  const rect = (el) => el.getBoundingClientRect()
  function visible(el) {
    const b = rect(el)
    return (
      (!el.checkVisibility ||
        el.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        })) &&
      b.width > 0 &&
      b.height > 0 &&
      b.top < h &&
      b.bottom > 0 &&
      b.left < w &&
      b.right > 0 &&
      css(el).visibility === 'visible' &&
      +css(el).opacity > 0
    )
  }
  const text = (s, max = 90) =>
    String(s || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, max)
  function exposed(el) {
    const b = rect(el)
    const x = (Math.max(0, b.left) + Math.min(w, b.right)) / 2,
      y = (Math.max(0, b.top) + Math.min(h, b.bottom)) / 2
    const hit = document.elementFromPoint(x, y)
    return !!hit && el.contains(hit)
  }
  const ctx = document
    .createElement('canvas')
    .getContext('2d', { willReadFrequently: true })
  const hex = (s) => {
    const m = s.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/)
    if (!m) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = s
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      if (a < 150) return null
      return (
        '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')
      )
    }
    if (Number(m[4]) < 0.6) return null
    return (
      '#' +
      m
        .slice(1, 4)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    )
  }
  const all = Array.from(document.querySelectorAll('body,body *'))
    .slice(0, 4000)
    .filter(visible)
  const typeStyle = (el) => {
    if (!el) return null
    const c = css(el)
    return {
      family: text(c.fontFamily.split(',')[0].replace(/['"]/g, ''), 55),
      size: parseFloat(c.fontSize),
      weight: c.fontWeight,
      lineHeight: c.lineHeight,
      align: c.textAlign,
      color: hex(c.color),
    }
  }
  const headings = all.filter(
    (el) =>
      el.matches('h1,h2,h3,h4,[role=heading]') &&
      el.innerText?.trim() &&
      exposed(el),
  )
  const heading = headings.sort(
    (a, b) => parseFloat(css(b).fontSize) - parseFloat(css(a).fontSize),
  )[0]
  const paragraph = all.find(
    (el) => el.matches('p') && el.innerText?.trim().length > 30 && exposed(el),
  )
  const colors = new Map(),
    spacing = new Map(),
    radii = new Map()
  const tally = (map, key, n = 1) => {
    if (key) map.set(key, (map.get(key) || 0) + n)
  }
  const top = (map, n) =>
    [...map]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([key]) => key)
  const layouts = new Set()
  let media = 0
  for (const el of all) {
    const c = css(el),
      b = rect(el)
    const area =
      Math.max(0, Math.min(w, b.right) - Math.max(0, b.left)) *
      Math.max(0, Math.min(h, b.bottom) - Math.max(0, b.top))
    tally(colors, hex(c.backgroundColor), Math.min(20, area / 6000))
    if (
      [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    )
      tally(colors, hex(c.color), 2)
    if (
      c.backgroundImage.includes('url(') ||
      el.matches('img,video,canvas,picture svg')
    )
      media = Math.max(media, area)
    const radius = round(parseFloat(c.borderTopLeftRadius))
    if (radius > 0 && c.borderTopLeftRadius.endsWith('px')) tally(radii, radius)
    for (const key of [
      'paddingTop',
      'paddingLeft',
      'columnGap',
      'rowGap',
      'marginBottom',
    ]) {
      const val = round(parseFloat(c[key]))
      if (val > 0 && val <= 128) tally(spacing, val)
    }
    if (el.children.length >= 2 && b.width > w * 0.4 && b.height > 30) {
      if (['grid', 'flex'].includes(c.display) && el.children.length <= 30) {
        const boxes = [...el.children]
          .filter(visible)
          .map(rect)
          .filter((b) => b.width > 100 && b.height > 70)
        const firstRow = boxes.filter(
          (b) => Math.abs(b.top - boxes[0]?.top) < 5,
        )
        if (firstRow.length > 1 && firstRow.length <= 8)
          layouts.add(firstRow.length + ' columns')
      }
      if (c.display === 'grid') {
        const count = c.gridTemplateColumns
          .split(' ')
          .filter((x) => parseFloat(x) > 0).length
        if (count > 0 && count <= 12) layouts.add(count + '-column grid')
      } else if (c.display === 'flex')
        layouts.add(
          c.flexDirection.startsWith('row') ? 'flex row' : 'flex column',
        )
    }
  }
  const isNav = (el) =>
    el.closest('nav,[role=navigation]') ||
    (el.closest('header') && !el.closest('header').contains(heading))
  const links = all.filter(
    (el) => el.matches('a[href]') && isNav(el) && exposed(el),
  )
  const menu = all.find(
    (el) =>
      el.matches('button,[role=button],summary') &&
      exposed(el) &&
      /menu|navigation/i.test(
        [el.getAttribute('aria-label'), el.title, el.innerText].join(' '),
      ),
  )
  const fill = (el) => {
    const grad = css(el).backgroundImage
    const firstStop = grad.includes('gradient(') && grad.match(/rgba?\([^)]+\)/)
    return (firstStop && hex(firstStop[0])) || hex(css(el).backgroundColor)
  }
  const controls = all.filter(
    (el) =>
      el.matches('a[href],button,[role=button],input[type=submit]') &&
      rect(el).height >= 20 &&
      exposed(el),
  )
  const action = controls
    .filter(
      (el) =>
        el !== menu &&
        text(el.innerText || el.value || el.getAttribute('aria-label')),
    )
    .sort((a, b) => {
      const score = (el) => {
        const b = rect(el)
        return (
          (isNav(el) ? -80000 : 0) +
          (fill(el) ? 30000 : 0) +
          (el.matches('button,[role=button],.button,.btn') ? 10000 : 0) +
          (heading && b.top > rect(heading).top ? 8000 : 0) +
          Math.min(16000, b.width * b.height)
        )
      }
      return score(b) - score(a)
    })[0]
  const primary = action
    ? {
        label: text(
          action.innerText || action.value || action.getAttribute('aria-label'),
          60,
        ),
        height: round(rect(action).height),
        radius: css(action).borderTopLeftRadius,
        background: fill(action),
        kind: action.tagName === 'A' ? 'link' : 'button',
      }
    : null
  const first =
    heading || paragraph || all.find((e) => e.matches('main,section'))

  const bodyColor =
    hex(css(document.body).backgroundColor) ||
    hex(css(document.documentElement).backgroundColor) ||
    '#ffffff'
  const palette = [
    ...new Set(
      [
        primary?.background,
        bodyColor,
        heading && hex(css(heading).color),
        ...top(colors, 7),
      ].filter(Boolean),
    ),
  ].slice(0, 6)
  const dark =
    bodyColor
      .slice(1)
      .match(/../g)
      .reduce((sum, x, i) => sum + parseInt(x, 16) * [0.21, 0.72, 0.07][i], 0) <
    125
  return {
    width: w,
    height: h,
    layoutWidth: document.documentElement.clientWidth,
    pageHeight: round(document.documentElement.scrollHeight),
    heading: heading
      ? { ...typeStyle(heading), text: text(heading.innerText) }
      : null,
    body: typeStyle(paragraph || document.body),
    inset: first ? round(rect(first).left) : null,
    background: bodyColor,
    theme: dark ? 'dark' : 'light',
    palette,
    spacing: top(spacing, 5),
    radii: top(radii, 4),
    layouts: [...layouts].slice(0, 5),
    navLinks: links.length,
    menu: !!menu,
    action: primary,
    mediaPercent: round((100 * media) / (w * h)),
    overflow: Math.max(
      0,
      document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
    hasContent:
      !!document.body.innerText.trim() ||
      media > 0 ||
      all.some((el) => el.matches('svg,iframe')),
    title: text(document.title, 150),
  }
}
function summarize(desktop, mobile) {
  const d = desktop,
    m = mobile,
    changes = [],
    ideas = []
  if (d.heading && m.heading) {
    if (d.heading.size !== m.heading.size)
      changes.push(
        'Heading size changes from ' +
          d.heading.size +
          'px to ' +
          m.heading.size +
          'px.',
      )
    if (d.heading.align !== m.heading.align)
      changes.push(
        'Heading alignment changes from ' +
          d.heading.align +
          ' to ' +
          m.heading.align +
          '.',
      )
    if (d.body.size && m.body.size)
      ideas.push(
        'Check the heading-to-body ratio of ' +
          (d.heading.size / d.body.size).toFixed(1) +
          '× on desktop and ' +
          (m.heading.size / m.body.size).toFixed(1) +
          '× on mobile against your content.',
      )
  }
  if (d.inset !== null && m.inset !== null && d.inset !== m.inset)
    changes.push(
      'The lead content starts ' +
        d.inset +
        'px from the left on desktop and ' +
        m.inset +
        'px on mobile.',
    )
  if (d.navLinks !== m.navLinks || d.menu !== m.menu)
    changes.push(
      'Visible navigation links change from ' +
        d.navLinks +
        ' to ' +
        m.navLinks +
        (m.menu ? ' with a mobile menu.' : '.'),
    )
  if (d.layouts.join() !== m.layouts.join())
    changes.push(
      'Layout patterns change from ' +
        (d.layouts.join(', ') || 'normal flow') +
        ' to ' +
        (m.layouts.join(', ') || 'normal flow') +
        '.',
    )
  if (
    m.mediaPercent !== d.mediaPercent &&
    (m.mediaPercent >= 10 || d.mediaPercent >= 10)
  )
    changes.push(
      'Largest visible media box covers ' +
        d.mediaPercent +
        '% of the desktop viewport and ' +
        m.mediaPercent +
        '% on mobile.',
    )
  if (m.menu && !d.menu)
    ideas.push(
      'Try moving secondary navigation into a menu at narrow widths. Keep the main task within easy reach.',
    )
  if (m.action && m.action.height < 44)
    ideas.push(
      'Review the ' +
        m.action.height +
        'px mobile action before adopting it. A taller hit area may make tapping easier.',
    )
  if (m.overflow || m.layoutWidth > m.width + 10)
    ideas.push(
      'Check mobile scaling and horizontal overflow before reusing this layout.',
    )
  const common = m.spacing.filter((s) => d.spacing.includes(s))
  if (common.length)
    ideas.push(
      'Test the shared ' +
        common.slice(0, 3).join(', ') +
        'px spacing values against the project spacing scale.',
    )
  if (!ideas.length)
    ideas.push(
      'Compare the first visible content at both widths before deciding which elements to carry over.',
    )
  return { desktop, mobile, changes, ideas }
}
module.exports = { measureViewport, summarize }
