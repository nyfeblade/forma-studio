// Only explicit, passing, synthetic Play flows are recorded. Never infer tests
// from session history. Baselines change only on deliberate replacement.
const { randomUUID } = require('node:crypto')
const player = require('./play-driver.cjs')
const { thumbnail } = require('./visual-critic.cjs')
const summary = ({
  id,
  decision,
  frame,
  auto,
  baseline,
  width,
  height,
  steps,
}) => ({
  id,
  decision,
  frame,
  auto,
  baseline,
  width,
  height,
  stepCount: steps.length,
})
const block = (v) => ({ type: 'text', text: JSON.stringify(v) })
const pic = (data) => ({ type: 'image', mimeType: 'image/png', data })
const preview = (b) => thumbnail(b, 700, 900).toString('base64')
function create({ api, boardId }) {
  async function execute(doc, test, record = false) {
    const { frame, width, height, manualTime, steps } = test
    if (
      !Array.isArray(steps) ||
      !steps.length ||
      steps.length > 30 ||
      !steps.some((s) => s?.expect)
    )
      throw Error('Supply 1–30 steps including an explicit expectation.')
    if (
      steps.reduce(
        (sum, s) => sum + (s?.action === 'wait' ? (s.ms ?? 2500) : 0),
        0,
      ) > 3000
    )
      throw Error(
        'Limit saved waits to three seconds. Use manualTime and advance.',
      )
    if (
      !doc.nodes.some((n) => n.id === frame && n.type === 'frame' && !n.hidden)
    ) {
      if (record) throw Error('Choose a visible starting frame.')
      return {
        ok: false,
        failure: { step: 1, message: 'Starting frame removed or hidden.' },
        images: [pic(test.images[test.shots[0]])],
      }
    }
    const images = [],
      shots = []
    const flow = await player.playback(
      {
        action: 'start',
        frame,
        width,
        height,
        manualTime,
        reducedMotion: test.reducedMotion ?? true,
        steps,
        revision: doc.revision,
      },
      {
        boardId,
        read: (since) =>
          since == null ? doc : api('/doc?compact&meta&since=' + since),
        async onStep(page) {
          if (!record) return
          const data = preview(
            await page
              .locator('dialog')
              .screenshot({ animations: 'disabled', timeout: 5000 }),
          )
          if (!images.includes(data)) images.push(data)
          shots.push(images.indexOf(data))
        },
      },
    )
    const { failure, state } = JSON.parse(flow.content[0].text)
    if (failure) {
      const actual = preview(Buffer.from(flow.content[1].data, 'base64'))
      const before = record
        ? []
        : [pic(test.images[test.shots[failure.step - 1]])]
      return {
        ok: false,
        failure,
        observed: {
          frame: state.frame,
          underlay: state.underlay,
          overlay: state.overlay,
          scroll: state.scroll,
        },
        images: [...before, pic(actual)],
      }
    }
    if (record) Object.assign(test, { images, shots })
    return { ok: true, images: [] }
  }
  async function check(doc, list, result) {
    const content = []
    const tests = []
    for (const test of list) {
      try {
        const { images, ...outcome } = await execute(doc, test)
        tests.push({ ...summary(test), ...outcome })
        if (images.length)
          content.push(
            block({
              id: test.id,
              step: outcome.failure.step,
              order:
                images.length === 2
                  ? 'Saved passing view, then current failing view'
                  : 'Saved view only. Frame unavailable.',
            }),
            ...images,
          )
      } catch (e) {
        tests.push({ ...summary(test), ok: false, unavailable: e.message })
        break
      }
    }
    return {
      content: [
        block({
          ...result,
          tests,
          allPassed: tests.length === list.length && tests.every((t) => t.ok),
          skipped: list.slice(tests.length).map((t) => t.id),
        }),
        ...content,
      ],
    }
  }
  async function after(result) {
    // Edits have already committed. Replay failures must never imply a rollback.
    try {
      const doc = await api('/doc')
      if (doc.revision !== result.revision)
        throw Error(
          'Revision changed. Inspect and replay on the latest revision.',
        )
      return await player.isolated(() =>
        check(
          doc,
          doc.flowTests.filter((t) => t.auto),
          { ...result, saved: true },
        ),
      )
    } catch (e) {
      return { ...result, saved: true, replayUnavailable: e.message }
    }
  }
  async function run(a) {
    const doc = await api('/doc')
    const revision = doc.revision
    const list = doc.flowTests || []
    if (a.action === 'tests')
      return {
        revision,
        tests: list.map((t) => ({
          ...summary(t),
          steps: t.steps,
          manualTime: t.manualTime,
          reducedMotion: t.reducedMotion ?? true,
        })),
      }
    const test = list.find((t) => t.id === a.id)
    if (a.action !== 'saveTest' && !test)
      throw Error('Choose a saved test ID with play tests.')
    if (
      a.revision !== revision &&
      (a.action !== 'replay' || a.revision != null)
    )
      throw Error('Inspect and use the current revision.')
    if (a.action === 'replay')
      return player.isolated(() => check(doc, [test], { revision }))
    const save = (op) =>
      api('/doc?compact&meta', { revision, exactRevision: true, ops: [op] })
    if (a.action === 'removeTest') {
      const saved = await save({ op: 'removeFlowTest', id: test.id })
      return { revision: saved.revision, removed: test.id }
    }
    if (!a.decision?.trim() || a.decision.length > 600 || a.id)
      throw Error('Provide a short decision. A new ID is assigned on success.')
    const record = {
      id: 'test_' + randomUUID(),
      decision: a.decision,
      baseline: revision,
      frame: a.frame,
      width: a.width ?? 390,
      height: a.height ?? 844,
      manualTime: a.manualTime ?? true,
      auto: a.auto ?? true,
      reducedMotion: a.reducedMotion ?? true,
      steps: a.steps,
    }
    const { images, ...outcome } = await player.isolated(() =>
      execute(doc, record, true),
    )
    if (!outcome.ok)
      return {
        isError: true,
        content: [block({ revision, saved: false, ...outcome }), ...images],
      }
    const saved = await save({
      op: 'saveFlowTest',
      id: record.id,
      test: record,
    })
    return { revision: saved.revision, saved: true, test: summary(record) }
  }
  return { run, after }
}
module.exports = { create, summary }
