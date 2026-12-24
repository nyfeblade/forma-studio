// Pure, local measurements shared by Compare screens and the offline MCP renderer.
// All bounds in reports are pixels in the comparison viewport, after alignment.
const ComparisonReview = (() => {
  const attention =
    typeof module !== 'undefined'
      ? require('./visual-attention.js')
      : VisualAttention
  const round = Math.round
  const pct = (n, d) => (d ? round((10000 * n) / d) / 100 : null)
  const hex = (data, i) =>
    '#' +
    [data[i], data[i + 1], data[i + 2]]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  const delta = (a, i, b, j) =>
    Math.max(
      Math.abs(a[i] - b[j]),
      Math.abs(a[i + 1] - b[j + 1]),
      Math.abs(a[i + 2] - b[j + 2]),
    )
  const rect = (b, w, top, bottom) => {
    const x = Math.max(0, round(b.x)),
      y = Math.max(top, round(b.y))
    const right = Math.min(w, round(b.x + b.w)),
      end = Math.min(bottom, round(b.y + b.h))
    if (right > x && end > y) return { x, y, w: right - x, h: end - y }
  }
  function layers(E, p, frame, measurement, resolved) {
    const list = [],
      root = p.map.get(frame)
    const visit = (b, n) => {
      if (
        b.id === frame ||
        n.opacity === 0 ||
        n.hidden ||
        n.visibleWhen ||
        !rect(b, root.w, 0, root.h)
      )
        return
      const type =
        n.type === 'text' ? 'text' : E.isControl(n) ? 'control' : n.type
      if (
        ![
          'text',
          'control',
          'image',
          'rect',
          'path',
          'ellipse',
          'group',
        ].includes(type)
      )
        return
      const fill = E.color(p.d, n.fill)
      if (type === 'group' && (!fill || fill === 'none')) return
      list.push({
        ...b,
        type,
        fill: typeof fill === 'string' ? fill : undefined,
        ...(type === 'text'
          ? {
              align: n.align || 'left',
              size: n.size || 16,
              weight: n.weight || 400,
              tracking: n.letterSpacing || 0,
              font:
                n.fontFamily ||
                (n.font === 'serif' ? 'Georgia, serif' : 'Inter'),
              lineHeight: n.lineHeight || (n.size || 16) * 1.25,
            }
          : {}),
      })
    }
    if (measurement)
      for (const b of measurement.bounds) visit(b, resolved.get(b))
    else E.measure(p, frame, visit)
    return prioritize(list)
  }
  function prioritize(list) {
    const rank = (b) =>
      b.type === 'control'
        ? 1000
        : b.type === 'text'
          ? 500 + (b.size || 0)
          : Math.min(450, Math.sqrt(b.w * b.h))
    return list.sort((a, b) => rank(b) - rank(a)).slice(0, 240)
  }
  // Quantize colors only to select a representative surface. Skip margin
  // estimates on photos and gradients with no dominant surface.
  function profile(data, w, box) {
    if (!box) return null
    const step = Math.max(1, Math.ceil(Math.sqrt((box.w * box.h) / 65000)))
    const counts = new Uint32Array(4096)
    let peak = 0,
      bg = 0,
      total = 0
    for (let y = box.y; y < box.y + box.h; y += step)
      for (let x = box.x; x < box.x + box.w; x += step) {
        const i = 4 * (y * w + x),
          k =
            ((data[i] >> 4) << 8) |
            ((data[i + 1] >> 4) << 4) |
            (data[i + 2] >> 4)
        total++
        if (++counts[k] > peak) {
          peak = counts[k]
          bg = i
        }
      }
    const base = { surface: hex(data, bg), surfacePct: pct(peak, total) }
    if (peak < total * 0.35) return base
    let ink = 0,
      left = w,
      right = 0,
      top = Infinity,
      last = 0,
      accent = 0
    for (let y = box.y; y < box.y + box.h; y += step) {
      let row = 0
      for (let x = box.x; x < box.x + box.w; x += step) {
        const i = 4 * (y * w + x)
        if (delta(data, i, data, bg) < 40) continue
        row++
        ink++
        left = Math.min(left, x)
        right = Math.max(right, x)
        if (
          Math.max(data[i], data[i + 1], data[i + 2]) -
            Math.min(data[i], data[i + 1], data[i + 2]) >
          72
        )
          accent++
      }
      if (row * step >= Math.min(5, box.w)) {
        top = Math.min(top, y)
        last = y
      }
    }
    return {
      ...base,
      inkPct: pct(ink, total),
      saturatedPct: pct(accent, total),
      sampleStep: step,
      ...(isFinite(top)
        ? {
            insets: {
              left: left - box.x,
              right: Math.max(0, box.x + box.w - right - step),
              top: top - box.y,
              bottom: Math.max(0, box.y + box.h - last - step),
            },
          }
        : {}),
    }
  }

  // Match pairs of high-contrast edges. Require a unique improvement over
  // the original location, so a flat fill or repeating rule can't imply motion.
  function shift(frame, app, w, box, top, end) {
    const points = []
    const stride = Math.max(1, Math.floor(Math.sqrt((box.w * box.h) / 18000)))
    for (let y = box.y; y < box.y + box.h - 1; y += stride)
      for (let x = box.x; x < box.x + box.w - 1; x += stride) {
        const i = (y * w + x) * 4
        const j =
          delta(frame, i, frame, i + 4) > 72
            ? i + 4
            : delta(frame, i, frame, i + 4 * w) > 72
              ? i + 4 * w
              : 0
        if (j) points.push([i, j])
      }
    if (points.length < 16) return
    const samples =
      points.length <= 48
        ? points
        : Array.from(
            { length: 48 },
            (_, i) => points[Math.floor(((i + 0.5) * points.length) / 48)],
          )
    const score = (x, y) => {
      const d = (w * y + x) * 4
      let hits = 0
      for (const [i, j] of samples)
        if (
          delta(frame, i, app, i + d) < 34 &&
          delta(frame, j, app, j + d) < 34
        )
          hits++
      return hits
    }
    const origin = score(0, 0)
    if (origin > samples.length * 0.45) return
    let best = 0,
      second = 0,
      dx,
      dy
    for (
      let y = Math.max(top - box.y, -24);
      y <= Math.min(end - box.y - box.h, 24);
      y++
    )
      for (
        let x = Math.max(-box.x, -24);
        x <= Math.min(w - box.x - box.w, 24);
        x++
      ) {
        const hits = score(x, y)
        if (hits > best) {
          second = best
          best = hits
          dx = x
          dy = y
        } else second = Math.max(second, hits)
      }
    if (
      best >= 0.68 * samples.length &&
      best - second >= 0.12 * samples.length &&
      Math.max(Math.abs(dx), Math.abs(dy)) >= 2
    )
      return { dx, dy }
  }
  // Measure glyph extents only against a common, nearly flat background.
  // Changes that can be explained by a 1px rasterization shift remain in the
  // proof and totals, with no speculative type correction.
  function textEvidence(frame, app, w, b, base) {
    const bg = base
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16))
    const measure = (data, other) => {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = 0,
        y1 = 0,
        count = 0,
        unmatched = 0
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          const i = 4 * (y * w + x)
          if (delta(data, i, bg, 0) < 65) continue
          count++
          x0 = Math.min(x, x0)
          x1 = Math.max(x, x1)
          y0 = Math.min(y, y0)
          y1 = Math.max(y, y1)
          if (delta(data, i, other, i) <= 24) continue
          let match = false
          for (let dy = -1; dy <= 1 && !match; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              if (
                x + dx < b.x ||
                x + dx >= b.x + b.w ||
                y + dy < b.y ||
                y + dy >= b.y + b.h
              )
                continue
              if (delta(data, i, other, i + 4 * (dy * w + dx)) <= 36) {
                match = true
                break
              }
            }
          if (!match) unmatched++
        }
      if (count >= 12)
        return {
          x: x0,
          y: y0,
          w: x1 - x0 + 1,
          h: y1 - y0 + 1,
          count,
          unmatched,
        }
    }
    const a = measure(app, frame),
      f = measure(frame, app)
    if (!a || !f) return
    const changed =
      Math.abs(a.w - f.w) >= Math.max(5, 0.1 * f.w) ||
      Math.abs(a.h - f.h) >= Math.max(3, 0.12 * f.h)
    if (changed) return { app: a, frame: f }
    if (
      Math.abs(a.x - f.x) <= 1 &&
      Math.abs(a.y - f.y) <= 1 &&
      Math.abs(a.count - f.count) < f.count * 0.1 &&
      a.unmatched + f.unmatched < (a.count + f.count) * 0.09
    )
      return { minor: true }
  }
  function drift(frame, app, w, h, overlap, items, scaled, output) {
    const mask = new Uint8Array(w * h)
    const top = overlap?.y || 0,
      end = top + (overlap?.h || 0)
    let count = 0
    const across = Math.ceil(w / 64),
      tiles = new Uint16Array(across * Math.ceil(h / 64))
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x,
          i = 4 * p,
          valid = y >= top && y < end
        const changed = valid && delta(frame, i, app, i) > 24
        if (changed) {
          mask[p] = 1
          count++
          tiles[(y >> 6) * across + (x >> 6)]++
        }
        if (output) {
          const gray = valid
            ? round(155 + (frame[i] + frame[i + 1] + frame[i + 2]) * 0.13)
            : 204
          output[i] = changed ? 212 : gray
          output[i + 1] = changed ? 22 : gray
          output[i + 2] = changed ? 103 : gray
          output[i + 3] = 255
        }
      }
    const compared = w * (end - top)
    const result = {
      changedPixels: count,
      comparedPixels: compared,
      changedPct: pct(count, compared),
      coveragePct: pct(compared, w * h),
      overlap: overlap || null,
      threshold: 24,
      scaled,
      findings: [],
    }
    if (!count) return result
    const possible = []
    // Bound work even on large, deeply overlapping designs.
    let remaining = w * h * 3
    for (const item of items) {
      const box = rect(item, w, top, end)
      if (!box || box.w * box.h > remaining || box.w * box.h > 0.65 * w * h)
        continue
      let changed = 0
      remaining -= box.w * box.h
      for (let y = box.y; y < box.y + box.h; y++)
        for (let x = box.x; x < box.x + box.w; x++) changed += mask[y * w + x]
      if (changed < Math.max(12, 0.01 * box.w * box.h)) continue
      const {
        id,
        instance,
        type,
        fill,
        size,
        weight,
        tracking,
        font,
        lineHeight,
      } = item
      possible.push({
        id,
        instance,
        type,
        bounds: box,
        changedPixels: changed,
        changedPct: pct(changed, box.w * box.h),
        target: { fill, size, weight, tracking, font, lineHeight },
      })
    }
    const priority = (f) =>
      Math.sqrt(f.changedPixels) *
      (f.type === 'control' ? 3 : f.type === 'text' ? 2 : 1)
    possible.sort((a, b) => priority(b) - priority(a))
    const textAreas = []
    for (const f of possible.slice(0, 14)) {
      const b = f.bounds
      const move = !scaled && shift(frame, app, w, b, top, end)
      const isText = f.type === 'text'
      if (isText) textAreas.push(b)
      const subject = f.instance ? f.instance + ' / ' + f.id : f.id
      let code = 'region',
        evidence = f.changedPct + '% of pixels within ' + subject + ' differ.',
        repair =
          'Inspect the overlay for padding, size, visibility and stacking at this breakpoint.'
      if (move) {
        code = 'offset'
        f.offset = move
        const axis = (d, l, r) =>
          d ? Math.abs(d) + ' px ' + (d > 0 ? r : l) : ''
        evidence =
          'Edges near ' +
          subject +
          ' appear ' +
          [axis(move.dx, 'left', 'right'), axis(move.dy, 'higher', 'lower')]
            .filter(Boolean)
            .join(' and ') +
          ' in the app.'
        repair =
          'Check ' +
          (isText
            ? 'the baseline, line height and parent padding'
            : 'parent gap and alignment') +
          ' against the frame at x ' +
          b.x +
          ', y ' +
          b.y +
          '.'
      } else if (isText) {
        code = 'type-region'
        const a = profile(app, w, b),
          d = profile(frame, w, b)
        if (
          a.surfacePct >= 55 &&
          d.surfacePct >= 55 &&
          a.surface !== d.surface
        ) {
          f.backgroundChanged = true
          repair = 'Check the surface behind this label before changing type.'
        }
        if (
          !scaled &&
          a.surfacePct >= 55 &&
          d.surfacePct >= 55 &&
          a.surface === d.surface
        ) {
          const ink = textEvidence(frame, app, w, b, a.surface)
          if (ink?.minor) {
            result.minorTextRegions = (result.minorTextRegions || 0) + 1
            continue
          }
          if (ink) {
            code = 'ink-size'
            f.ink = ink
            evidence =
              'Text area at ' +
              subject +
              ' measures ' +
              ink.app.w +
              ' × ' +
              ink.app.h +
              ' px in the app and ' +
              ink.frame.w +
              ' × ' +
              ink.frame.h +
              ' px in Forma.'
          }
        }
        const t = f.target
        if (!f.backgroundChanged)
          repair =
            'Check copy, wrapping and font against ' +
            (t.size
              ? t.font +
                ' ' +
                t.size +
                ' px / ' +
                t.lineHeight +
                ' px, weight ' +
                t.weight +
                ', tracking ' +
                t.tracking +
                ' px.'
              : 'the Play text.')
      } else {
        const a = profile(app, w, b),
          d = profile(frame, w, b)
        if (
          a.surfacePct >= 60 &&
          d.surfacePct >= 60 &&
          a.surface !== d.surface
        ) {
          code = 'surface'
          evidence =
            'Main color at ' +
            subject +
            ' is ' +
            a.surface +
            ' in the app and ' +
            d.surface +
            ' in Forma.'
          repair =
            'Verify visibility and bounds first, then check the fill token and opacity for this state.'
        }
      }
      result.findings.push({ ...f, code, evidence, repair })
    }
    // A button and its label share pixels. Don't attribute a label-only
    // change to a second, much larger surface underneath it.
    if (textAreas.length)
      for (const b of textAreas)
        for (let y = b.y; y < b.y + b.h; y++)
          mask.fill(0, y * w + b.x, y * w + b.x + b.w)
    result.findings = result.findings.filter((f) => {
      if (f.code !== 'region' || !textAreas.length) return true
      let own = 0
      const b = f.bounds
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          own += mask[y * w + x]
          if (own >= 12) return true
        }
      return false
    })
    const specificity = (f) =>
      ['offset', 'surface', 'ink-size'].includes(f.code)
        ? 2
        : f.backgroundChanged
          ? 0
          : 1
    result.findings = result.findings
      .filter(
        (f) =>
          !f.backgroundChanged ||
          !result.findings.some((g) => {
            const b = f.bounds,
              p = g.bounds
            return (
              g.code === 'surface' &&
              p.x <= b.x &&
              p.y <= b.y &&
              p.x + p.w >= b.x + b.w &&
              p.y + p.h >= b.y + b.h
            )
          }),
      )
      .sort((a, b) => specificity(b) - specificity(a))
      .slice(0, 8)
    let peak = 0
    for (let i = 1; i < tiles.length; i++) if (tiles[i] > tiles[peak]) peak = i
    const bounds = rect(
      {
        x: 64 * (peak % across),
        y: 64 * Math.floor(peak / across),
        w: 64,
        h: 64,
      },
      w,
      top,
      end,
    )
    result.hotspot = { bounds, changedPixels: tiles[peak] }
    if (!result.findings.length && !result.minorTextRegions)
      result.findings.push({
        code: 'hotspot',
        ...result.hotspot,
        evidence:
          'Largest changed tile starts at x ' +
          bounds.x +
          ', y ' +
          bounds.y +
          '.',
        repair:
          'Confirm the same state and scroll position. Check the background and missing or extra content in the overlay.',
      })
    return result
  }
  function hierarchy(items) {
    const text = items.filter((b) => b.size)
    const panels = items.filter(
      (b) =>
        ['rect', 'group'].includes(b.type) &&
        b.fill &&
        b.fill !== 'none' &&
        b.w >= 130 &&
        b.h >= 80,
    )
    const findings = []
    if (text.length >= 5) {
      const lead = text[0],
        median = text[Math.floor(text.length / 2)]
      if (
        lead.size <= median.size * 1.18 &&
        Math.max(...text.map((b) => b.weight)) -
          Math.min(...text.map((b) => b.weight)) <=
          100
      )
        findings.push({
          code: 'flat-type',
          id: lead.id,
          instance: lead.instance,
          evidence:
            'Largest text is ' +
            lead.size +
            ' px against a ' +
            median.size +
            ' px median with little weight contrast.',
          repair:
            'Check the first read at thumbnail size. Give the task or subject a clearer type role and quiet one supporting label.',
        })
      const aligned = text.filter(
        (b) => b.w >= 70 && (!b.align || b.align === 'left'),
      )
      for (const b of aligned) {
        const peers = aligned.filter(
          (v) =>
            v !== b &&
            v.size === b.size &&
            v.weight === b.weight &&
            Math.abs(v.x - b.x) <= 7 &&
            Math.abs(v.y - b.y) > b.h,
        )
        const group = peers.filter((v) => Math.abs(v.x - peers[0].x) < 1)
        if (group.length >= 3 && Math.abs(b.x - group[0].x) >= 3) {
          findings.push({
            code: 'near-alignment',
            id: b.id,
            instance: b.instance,
            evidence:
              b.id +
              ' starts at x ' +
              round(b.x) +
              ' while ' +
              group.length +
              ' peers start at ' +
              round(group[0].x) +
              '.',
            repair:
              'Check the shared inset or optical alignment. Keep an intentional indent.',
          })
          break
        }
      }
    }
    for (const b of panels) {
      const same = panels.filter(
        (c) =>
          Math.abs(c.w - b.w) < 4 &&
          Math.abs(c.h - b.h) < 4 &&
          c.fill === b.fill,
      )
      if (same.length >= 4) {
        findings.push({
          code: 'repeated-panels',
          id: b.id,
          evidence: same.length + ' panels have the same footprint and fill.',
          repair:
            'For a list or catalog, keep the rhythm. If the tasks differ in priority, try one dominant section and remove a redundant container. Compare the first three things you notice.',
        })
        break
      }
    }
    return findings
  }
  // Trace substantial reference colors into the frame without guessing
  // whether the author meant to reproduce them. Gradients and photos may
  // have no representative swatch.
  function traceColors(data, frame, w, box, shared, items) {
    const colors = new Map()
    const step = Math.max(1, Math.ceil(Math.sqrt((box.w * box.h) / 24000)))
    let samples = 0
    for (let y = box.y; y < box.y + box.h; y += step)
      for (let x = box.x; x < box.x + box.w; x += step) {
        const i = 4 * (y * w + x),
          k =
            (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4)
        samples++
        if (!colors.has(k)) colors.set(k, { i, n: 0 })
        colors.get(k).n++
      }
    const list = []
    for (const { i, n } of [...colors.values()].sort((a, b) => b.n - a.n)) {
      if (n < 0.04 * samples || list.length === 4) break
      if (list.some((v) => delta(v.rgb, 0, data, i) <= 24)) continue
      const rgb = data.slice(i, i + 3)
      const layers = items
        .filter(
          (l) =>
            /^#[a-f0-9]{6}$/i.test(l.fill) &&
            delta(
              rgb,
              0,
              l.fill
                .slice(1)
                .match(/../g)
                .map((s) => parseInt(s, 16)),
              0,
            ) <= 18,
        )
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .slice(0, 3)
        .map((l) => ({ id: l.id, instance: l.instance }))
      list.push({ rgb, color: hex(data, i), layers, count: 0 })
    }
    const stride = Math.max(
      1,
      Math.ceil(Math.sqrt((shared.w * shared.h) / 24000)),
    )
    let total = 0
    for (let y = shared.y; y < shared.y + shared.h; y += stride)
      for (let x = shared.x; x < shared.x + shared.w; x += stride) {
        total++
        for (const v of list)
          if (delta(frame, (w * y + x) * 4, v.rgb, 0) <= 18) v.count++
      }
    return list.map(({ color, count, layers }) => ({
      color,
      frameCoveragePct: pct(count, total),
      similarFills: layers,
    }))
  }
  function referenceStudy(data, frame, w, h, box, source, options) {
    if (!box) return { observations: [], unavailable: true }
    const guide = profile(data, w, box),
      design = profile(frame, w, box)
    const emphasis = attention.study(data, frame, w, box, options.layers || [])
    const observations = []
    if (emphasis.summary)
      observations.push({
        code: 'contrast-distribution',
        evidence: emphasis.summary,
        repair: emphasis.lesson,
      })
    for (const t of emphasis.transfer || [])
      observations.push({
        code: 'negative-space',
        evidence: t.evidence,
        repair: t.test,
      })
    const { capture, pins = [], view } = options
    const regions = pins
      .filter((p) => p.region)
      .slice(0, 12)
      .map((p) => {
        const r = p.region
        const base = { id: p.id, stance: p.stance, aspect: p.aspect }
        if (view !== r.viewport)
          return { ...base, unavailable: 'Use the ' + r.viewport + ' capture.' }
        const scaled = (source.height * w) / source.width
        const bounds = rect(
          {
            x: r.x * w,
            y: source.offset + r.y * scaled,
            w: r.w * w,
            h: r.h * scaled,
          },
          w,
          box.y,
          box.y + box.h,
        )
        if (!bounds) return { ...base, unavailable: 'Outside the shared crop.' }
        return {
          ...base,
          bounds,
          clipped: bounds.h < round(r.h * scaled) - 1,
          emphasis: attention.sample(data, w, bounds),
          profile: profile(data, w, bounds),
          colors: traceColors(data, frame, w, bounds, box, options.layers),
        }
      })
    if (
      capture?.heading?.size &&
      capture.body?.size &&
      options.layers.some((l) => l.size)
    ) {
      const text = options.layers.filter((b) => b.size)
      const ratio = (a) => round(a * 100) / 100
      observations.push({
        code: 'type-scale',
        evidence:
          'Captured heading / body is ' +
          capture.heading.size +
          ' / ' +
          capture.body.size +
          ' px (' +
          ratio(capture.heading.size / capture.body.size) +
          '×). Frame largest / median is ' +
          text[0].size +
          ' / ' +
          text[Math.floor(text.length / 2)].size +
          ' px.',
        repair:
          'Compare equivalent roles. Check whether the change in scale brings the intended task forward.',
      })
    }
    if (guide.insets && design.insets) {
      const g = guide.insets,
        d = design.insets
      if (
        Math.abs(d.left - g.left) >= Math.max(10, 0.025 * w) ||
        Math.abs(d.top - g.top) > 0.04 * h
      )
        observations.push({
          code: 'negative-space',
          evidence:
            'Visible marks start about ' +
            g.left +
            ' px from the left and ' +
            g.top +
            ' px from the top in the reference, versus ' +
            d.left +
            ' and ' +
            d.top +
            ' px in Forma.',
          repair:
            'Compare where the subject first appears. Test the outer spacing separately from the text inset. Check full-bleed artwork before changing gutters.',
        })
      if (Math.abs(guide.saturatedPct - design.saturatedPct) >= 3)
        observations.push({
          code: 'accent',
          evidence:
            'Saturated marks cover about ' +
            guide.saturatedPct +
            '% of the reference and ' +
            design.saturatedPct +
            '% of the frame.',
          repair:
            'Trace what gets the strongest color. If decoration competes with the main action, try reserving the accent for that decision.',
        })
      observations.push({
        code: 'density',
        evidence:
          'Marks against the dominant surface occupy about ' +
          guide.inkPct +
          '% of the reference and ' +
          design.inkPct +
          '% of the frame.',
        repair:
          'Compare the pause around the focal point. Try grouping related details more tightly before changing the entire layout.',
      })
    }
    if (!observations.length)
      observations.push({
        code: 'composition',
        evidence: 'No reliable foreground separation for this pair.',
        repair:
          'Compare the silhouette, first read and action at thumbnail size. Use a pin to isolate the relevant detail.',
      })
    return {
      guide,
      design,
      emphasis,
      colors: traceColors(data, frame, w, box, box, options.layers),
      regions,
      observations,
      interpretation: pins.length
        ? 'Respect keep and avoid pins first. Only adapt the requested qualities.'
        : 'Treat these as hypotheses. Explain one useful choice and one deliberate departure from the reference.',
    }
  }
  function analyze(pixels, sources, w, h, options, heat) {
    const { roles, layers: items = [] } = options
    const f = roles.indexOf('frame'),
      a = roles.indexOf('app'),
      r = roles.indexOf('reference')
    const shared = (i) => {
      const top = Math.max(0, sources[f].offset, sources[i].offset)
      const bottom = Math.min(
        h,
        ...[i, f].map((j) =>
          Math.floor(
            sources[j].offset + (sources[j].height * w) / sources[j].width,
          ),
        ),
      )
      return bottom > top ? { x: 0, y: top, w, h: bottom - top } : null
    }
    const warnings = []
    for (const [i, s] of sources.entries()) {
      if (s.width !== w)
        warnings.push(
          roles[i] +
            ' scaled from ' +
            s.width +
            ' px. Recapture at ' +
            w +
            ' px for precise comparison.',
        )
      if (s.cropped) warnings.push(roles[i] + ' cropped to the viewport.')
    }
    // Respect a constrained frame that rasterized narrower than the requested viewport.
    const projected =
      sources[f].width === w
        ? items
        : items.map((b) => {
            const scale = w / sources[f].width
            return {
              ...b,
              x: b.x * scale,
              y: b.y * scale,
              w: b.w * scale,
              h: b.h * scale,
            }
          })
    const frameFindings = options.play ? [] : hierarchy(items)
    const report = { warnings, frameFindings }
    if (a >= 0) {
      report.implementation = drift(
        pixels[f],
        pixels[a],
        w,
        h,
        shared(a),
        projected,
        sources[f].width !== w || sources[a].width !== w,
        heat,
      )
      if (report.implementation.minorTextRegions)
        warnings.push(
          'Small text-edge differences remain in the pixel count and change map. Check at 100% before adjusting type.',
        )
      if (report.implementation.comparedPixels < w * h)
        warnings.push(
          'Only ' +
            report.implementation.coveragePct +
            '% shared coverage. Padded rows excluded.',
        )
    }
    if (r >= 0)
      report.reference = referenceStudy(
        pixels[r],
        pixels[f],
        w,
        h,
        shared(r),
        sources[r],
        options,
      )
    return report
  }
  // Read only normalized image rectangles. Labels, separators and Play feedback
  // live outside these pixels. The optional proof never alters the source canvas.
  function read(contexts, sources, w, h, options) {
    const pixels = contexts.map(
      ({ ctx, x = 0, y = 0 }) => ctx.getImageData(x, y, w, h).data,
    )
    const proof =
      options.proof && options.roles.includes('app')
        ? document.createElement('canvas')
        : null
    if (proof) {
      proof.width = w
      proof.height = h
    }
    const ctx = proof?.getContext('2d'),
      heat = ctx?.createImageData(w, h)
    const critique = analyze(pixels, sources, w, h, options, heat?.data)
    if (heat) ctx.putImageData(heat, 0, 0)
    return { critique, proof }
  }
  // Never silently choose between equally relevant captures.
  function pick(refs, frame, pins, app) {
    const pinned = new Set(pins.map((p) => p.reference))
    const rank = (r) =>
      ((r.frames?.includes(frame) || r.frame === frame) && frame ? 4 : 0) +
      (pinned.has(r.id) ? 2 : 0)
    const matches = refs
      .filter(
        (r) =>
          (r.role === 'app') === app &&
          r.status !== 'superseded' &&
          (r.image || r.src) &&
          (!frame ||
            (!r.frames?.length && !r.frame) ||
            r.frames?.includes(frame) ||
            r.frame === frame),
      )
      .sort((a, b) => rank(b) - rank(a))
    if (matches.length > 1 && rank(matches[0]) === rank(matches[1])) return
    return matches[0]
  }
  return { analyze, read, layers, prioritize, hierarchy, pick }
})()
if (typeof module !== 'undefined') module.exports = ComparisonReview
