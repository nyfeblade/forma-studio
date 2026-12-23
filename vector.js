// Geometry stays in path viewBox units until a Boolean operation combines
// shapes. The source layers are kept and hidden for a reversible edit.
;(function (root) {
  function scope() {
    const Paper = typeof module !== 'undefined' ? require('paper') : root.paper
    const s = new Paper.PaperScope()
    s.setup([1, 1])
    s.settings.insertItems = false
    return s
  }
  function box(n) {
    const values = (n.viewBox || '0 0 24 24').trim().split(/[ ,]+/).map(Number)
    if (
      values.length !== 4 ||
      !values.every(Number.isFinite) ||
      Math.min(...values.slice(2)) <= 0
    )
      throw Error('Invalid vector viewBox')
    return values
  }
  function parse(s, n) {
    if (
      n.type !== 'path' ||
      typeof n.path !== 'string' ||
      n.path.length > 100000 ||
      !/^\s*m/i.test(n.path)
    )
      throw Error('Choose an editable path up to 100 KB.')
    const path = new s.CompoundPath(n.path)
    if (!points(path).length) throw Error('Path has no anchor points.')
    return path
  }
  const points = (path) => path.children.flatMap((p) => p.segments)
  function point(n, op) {
    const s = scope()
    try {
      const path = parse(s, n),
        node = points(path)[op.index]
      if (
        !Number.isInteger(op.index) ||
        !node ||
        !['point', 'handleIn', 'handleOut'].includes(op.part) ||
        ![op.x, op.y].every(Number.isFinite)
      )
        throw Error('Choose an anchor index, part and coordinates.')
      node[op.part] = new s.Point(op.x, op.y)
      n.path = path.pathData
    } finally {
      s.remove()
    }
  }
  function combine(d, op, layout) {
    const { ids, id, mode } = op
    if (
      !Array.isArray(ids) ||
      ids.length < 2 ||
      ids.length > 32 ||
      new Set(ids).size !== ids.length ||
      !['union', 'subtract', 'intersect', 'exclude'].includes(mode)
    )
      throw Error('Choose 2–32 shapes and a Boolean operation.')
    const s = scope()
    try {
      const targets = ids.map((id) => layout.map.get(id)),
        first = targets[0]
      if (
        targets.some(
          (n) =>
            !n ||
            n.parent !== first.parent ||
            n.hidden ||
            n.locked ||
            !['ellipse', 'rect', 'path'].includes(n.type),
        )
      )
        throw Error('Select unlocked, visible sibling shapes.')
      let result
      for (const n of targets) {
        let shape
        if (n.type === 'path') {
          shape = parse(s, n)
          if (
            shape.children.some((child) => !child.closed) ||
            points(shape).length > 1000
          )
            throw Error('Use closed paths with up to 1,000 anchors.')
          const [x, y, w, h] = box(n)
          shape.translate([-x, -y])
          shape.scale(n.w / w, n.h / h, new s.Point(0, 0))
          shape.translate([n.x, n.y])
        } else {
          const rect = new s.Rectangle(n.x, n.y, n.w, n.h)
          shape =
            n.type === 'rect'
              ? new s.Path.Rectangle(rect, n.radius || 0)
              : new s.Path.Ellipse(rect)
        }
        if (n.rotation)
          shape.rotate(n.rotation, new s.Point(n.x + n.w / 2, n.y + n.h / 2))
        result = result
          ? result[mode === 'union' ? 'unite' : mode](shape)
          : shape
      }
      const { x, y, width: w, height: h } = result.bounds
      if (!w || !h || !result.pathData) throw Error('The result is empty.')
      d.nodes.push({
        type: 'path',
        id,
        parent: first.parent,
        name: mode,
        x,
        y,
        w,
        h,
        viewBox: [x, y, w, h].join(' '),
        path: result.pathData,
        fill: first.fill,
        stroke: first.stroke,
        strokeWidth: first.strokeWidth,
        absolute: true,
      })
      for (const n of d.nodes) if (ids.includes(n.id)) n.hidden = true
    } finally {
      s.remove()
    }
  }
  if (typeof module !== 'undefined') {
    module.exports = { point, combine }
    return
  }
  root.editVector = async function (n) {
    try {
      if (!root.paper)
        await new Promise((resolve, reject) => {
          const script = document.createElement('script')
          script.src = 'paper-core.min.js'
          script.onload = resolve
          script.onerror = () =>
            reject(Error('Install package dependencies for vector editing.'))
          document.head.append(script)
        })
      const s = scope()
      const path = parse(s, n),
        segments = points(path),
        [x, y, w, h] = box(n)
      const z = Math.min(560 / w, 390 / h)
      modal(
        'Edit path',
        '<svg id="vectorBoard" width="100%" viewBox="0 0 640 480" style="background:#fafafc;touch-action:none"></svg><p>Drag an anchor or its handles. Double click an anchor to toggle smooth and corner.</p><button class="primary" id="savePath">Apply path</button>',
      )
      const board = $('#vectorBoard'),
        revision = doc.revision
      dlg.addEventListener('close', () => s.remove(), { once: true })
      const X = (a) => (a - x) * z + (640 - w * z) / 2,
        Y = (b) => (b - y) * z + (480 - h * z) / 2
      function draw() {
        let html =
          '<path transform="translate(' +
          X(0) +
          ' ' +
          Y(0) +
          ') scale(' +
          z +
          ')" d="' +
          esc(path.pathData) +
          '" stroke="#226fe3" stroke-width="' +
          1.5 / z +
          '" fill="#397ff91c"/>'
        function control(p, i, k) {
          return (
            '<circle style="cursor:move" data-segment="' +
            i +
            '" data-part="' +
            k +
            '" cx="' +
            X(p.x) +
            '" cy="' +
            Y(p.y) +
            '" r="' +
            (k === 'point' ? 5 : 4) +
            '" fill="' +
            (k === 'point' ? '#226fe3' : '#fff') +
            '" stroke="#226fe3"/>'
          )
        }
        segments.forEach((a, i) => {
          for (const k of ['handleIn', 'handleOut'])
            if (!a[k].isZero()) {
              const p = a.point.add(a[k])
              html +=
                '<line x1="' +
                X(a.point.x) +
                '" y1="' +
                Y(a.point.y) +
                '" x2="' +
                X(p.x) +
                '" y2="' +
                Y(p.y) +
                '" stroke="#814fea"/>' +
                control(p, i, k)
            }
          html += control(a.point, i, 'point')
        })
        board.innerHTML = html
      }
      let drag, last
      board.onpointerdown = (e) => {
        const { segment, part } = e.target.dataset
        if (segment == null) return
        const anchor = segments[segment]
        if (
          part === 'point' &&
          last?.anchor === anchor &&
          performance.now() - last.time < 425
        ) {
          last = undefined
          if (anchor.hasHandles()) anchor.clearHandles()
          else anchor.smooth()
          draw()
          return
        }
        last =
          part === 'point' ? { anchor, time: performance.now() } : undefined

        drag = { anchor, part }
        board.setPointerCapture(e.pointerId)
      }
      board.onpointermove = (e) => {
        if (!drag || !e.buttons) return
        last = undefined
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
            board.getScreenCTM().inverse(),
          ),
          q = new s.Point((p.x - X(0)) / z, (p.y - Y(0)) / z)
        drag.anchor[drag.part] =
          drag.part === 'point' ? q : q.subtract(drag.anchor.point)
        draw()
      }
      board.onpointerup = board.onpointercancel = () => (drag = null)
      $('#savePath').onclick = async () => {
        if (revision !== doc.revision)
          return notify(
            'The board changed. Reopen the path to edit its latest version.',
          )
        if (await apply([set(n.id, { path: path.pathData })])) dlg.close()
      }
      draw()
    } catch (e) {
      notify(e.message)
    }
  }
})(globalThis)
