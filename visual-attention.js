// Approximate visual emphasis, not a gaze model. Work on a bounded thumbnail
// in two scales, so large forms and finer type can both contribute.
const VisualAttention = (() => {
  const round = Math.round
  const percent = (x, total) => round((1000 * x) / total) / 10
  function sample(data, width, box, layers = []) {
    if (!box || box.w < 4 || box.h < 4) return { state: 'insufficient' }
    const step = Math.max(1, Math.ceil(Math.max(box.w, box.h) / 192))
    const w = Math.ceil(box.w / step),
      h = Math.ceil(box.h / step),
      n = w * h
    if (w < 4 || h < 4) return { state: 'insufficient' }
    const pixels = new Float32Array(3 * n)
    const stride = Math.max(1, Math.floor(step / 3))
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const idx = (x + y * w) * 3
        let count = 0
        for (let dy = 0; dy < step && y * step + dy < box.h; dy += stride) {
          for (let dx = 0; dx < step && x * step + dx < box.w; dx += stride) {
            const i =
              ((box.y + y * step + dy) * width + box.x + x * step + dx) * 4
            for (let k = 0; k < 3; k++) pixels[idx + k] += data[i + k]
            count++
          }
        }
        for (let k = 0; k < 3; k++) pixels[idx + k] /= count
      }
    const energy = new Float32Array(n)
    const delta = (i, j) => {
      const r = pixels[i] - pixels[j],
        g = pixels[i + 1] - pixels[j + 1],
        b = pixels[i + 2] - pixels[j + 2]
      return (
        0.68 * Math.abs(0.213 * r + 0.715 * g + 0.072 * b) +
        0.32 * Math.max(Math.abs(r), Math.abs(g), Math.abs(b))
      )
    }
    const zones = Array(9).fill(0),
      horizontal = new Float32Array(h),
      vertical = new Float32Array(w)
    let total = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = x + w * y
        let amount = 0
        for (const radius of [1, Math.max(2, round(Math.min(w, h) / 16))]) {
          let sum = 0,
            count = 0
          for (const offset of [-radius, radius]) {
            if (x + offset >= 0 && x + offset < w) {
              sum += delta(i * 3, (i + offset) * 3)
              count++
            }
            if (y + offset >= 0 && y + offset < h) {
              sum += delta(i * 3, (i + offset * w) * 3)
              count++
            }
          }
          amount += (radius === 1 ? 0.6 : 0.4) * Math.max(0, sum / count - 8)
        }
        energy[i] = amount
        total += amount
        horizontal[y] += amount
        vertical[x] += amount
        zones[Math.floor((3 * y) / h) * 3 + Math.floor((3 * x) / w)] += amount
      }
    if (total / n < 0.25)
      return {
        state: 'insufficient',
        reason: 'Too little visible variation to estimate hierarchy.',
      }
    const strongest = zones.indexOf(Math.max(...zones))
    const location =
      ['upper', 'middle', 'lower'][Math.floor(strongest / 3)] +
      ' ' +
      ['left', 'center', 'right'][strongest % 3]
    const rows = [0, 3, 6].map((i) =>
      percent(zones[i] + zones[i + 1] + zones[i + 2], total),
    )
    const result = {
      state: zones[strongest] / total < 0.17 ? 'diffuse' : 'localized',
      location,
      share: percent(zones[strongest], total),
      rows,
    }
    // A continuous, quiet interior band between substantial groups is a
    // measurable alternative to drawing a card or separator around each.
    function pause(values, axis) {
      let start = 0,
        mass = 0,
        best
      const length = values.length
      for (let j = 0; j < length; j++) {
        if (values[j] < (0.12 * total) / length) continue
        const fraction = (j - start) / length
        if (
          fraction >= 0.045 &&
          mass / total >= 0.12 &&
          mass / total <= 0.88 &&
          (!best || fraction * 100 > best.span)
        )
          best = {
            axis,
            start: percent(start, length),
            span: percent(j - start, length),
          }
        mass += values[j]
        start = j + 1
      }
      return best
    }
    result.pauses = [
      pause(horizontal, 'height'),
      pause(vertical, 'width'),
    ].filter(Boolean)
    if (!layers.length) return result
    const candidates = []
    for (const b of layers) {
      const left = Math.max(0, Math.floor((b.x - box.x) / step)),
        top = Math.max(0, Math.floor((b.y - box.y) / step))
      const right = Math.min(w, Math.ceil((b.x + b.w - box.x) / step)),
        bottom = Math.min(h, Math.ceil((b.y + b.h - box.y) / step))
      const cells = (right - left) * (bottom - top)
      if (left >= right || top >= bottom || cells > n * 0.52 || cells < 2)
        continue
      let sum = 0
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++) sum += energy[y * w + x]
      if (sum < total * 0.003) continue
      const strength = sum / Math.pow(cells, 0.34)
      candidates.push({
        id: b.id,
        instance: b.instance,
        type: b.type,
        bounds: { x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h) },
        strength,
      })
    }
    const selected = []
    for (const item of candidates.sort((a, b) => b.strength - a.strength)) {
      const b = item.bounds
      if (
        selected.some((v) => {
          const a = v.bounds
          const area =
            Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
            Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
          return area > 0.65 * Math.min(a.w * a.h, b.w * b.h)
        })
      )
        continue
      selected.push(item)
      if (selected.length === 3) break
    }
    result.sequence = selected.map(({ strength, ...item }) => ({
      ...item,
      relative: round((100 * strength) / selected[0].strength),
    }))
    return result
  }
  function study(data, frame, w, box, layers) {
    const source = sample(data, w, box)
    const design = sample(frame, w, box, layers)
    if (!source.rows || !design.rows)
      return {
        source,
        design,
        lesson:
          'No reliable contrast pattern. Inspect the subject and action directly.',
      }
    const row = source.rows.indexOf(Math.max(...source.rows))
    const band = ['upper', 'middle', 'lower'][row]
    const lead = design.sequence?.[0]
    const summary =
      source.state === 'diffuse'
        ? 'The reference spreads contrast across the view. Look for rhythm in repeated elements before adding a focal point.'
        : 'The ' +
          source.location +
          ' ninth carries ' +
          source.share +
          '% of reference contrast. The ' +
          band +
          ' third holds ' +
          source.rows[row] +
          '% versus ' +
          design.rows[row] +
          '% in Forma.'
    const lesson =
      source.state === 'diffuse'
        ? 'Test whether equal emphasis helps scanning. Keep peer choices equal when comparison is the task.'
        : source.share > design.share + 8
          ? 'The reference isolates a focal area more strongly. Try quieting a competing surface and compare the first read.'
          : design.share > source.share + 8
            ? 'The frame concentrates attention more narrowly. Check whether supporting details still explain the decision.'
            : 'Check what earns the strongest contrast. Similar placement can give a decoration and a decision very different weight.'
    const transfer = []
    for (const pause of source.pauses) {
      const other = design.pauses.find((b) => b.axis === pause.axis)
      const wide = pause.axis === 'width'
      const side = wide ? 'left' : 'top'
      transfer.push({
        principle: wide ? 'Separation between columns' : 'Vertical rhythm',
        evidence:
          'Starting ' +
          pause.start +
          '% from the ' +
          side +
          ', the reference has a low-contrast interval of ' +
          pause.span +
          '% of its ' +
          pause.axis +
          '. ' +
          (other
            ? 'The frame has a comparable interval of ' + other.span + '%.'
            : 'There is no comparable full band in the frame.'),
        test:
          'Inspect the groups on either side, starting from the ' +
          side +
          '. ' +
          (other
            ? 'Does the pause mark a new decision or separate related details?'
            : 'If the groups serve different tasks, try spacing in place of one border. Keep connected labels close.'),
      })
    }
    return {
      source,
      design,
      summary,
      transfer,
      lesson: lesson + (lead ? ' Inspect ' + lead.id + ' first.' : ''),
    }
  }
  return { sample, study }
})()
if (typeof module !== 'undefined') module.exports = VisualAttention
