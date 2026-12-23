const { orderCheck } = require('./engine')
function pick(reviews) {
  if (reviews.every((r) => r.preference === 'tie')) return 'tie'
  const winners = reviews.filter((r) => r.preference === 'preferred')
  if (
    winners.length !== 1 ||
    reviews.some((r) => !['weaker', 'preferred'].includes(r.preference))
  )
    throw Error('Invalid visual preference.')
  return reviews.indexOf(winners[0]) + 1
}
async function reviewOrders(groups, request, comparison) {
  if (groups.length === 1) return request(groups)
  // Separate model contexts. Never disclose the other vote, draft identity,
  // rationale or which of the two calls is the reversed presentation.
  const [first, second] = await Promise.all([
    request([...groups]),
    request([...groups].reverse()),
  ])
  if (first === null && second === null) return null
  for (const list of [first, second]) {
    if (
      !Array.isArray(list) ||
      list.length !== groups.length ||
      list.some(
        (r) =>
          !['pass', 'revise'].includes(r?.verdict) ||
          !Array.isArray(r.findings) ||
          !r.findings.length,
      )
    )
      throw Error('Incomplete visual review.')
  }
  const vote = comparison
    ? orderCheck(pick(first), pick(second), groups.length)
    : null
  const reversed = [...second].reverse()
  const changed = first.flatMap((r, i) =>
    r.verdict === reversed[i].verdict ? [] : [i],
  )
  return first.map((a, i) => {
    const b = reversed[i]
    const disagreements = []
    if (vote?.inconsistent) disagreements.push('preference')
    if (changed.includes(i)) disagreements.push('verdict')
    if (comparison && changed.some((j) => j !== i))
      disagreements.push('other-verdict')
    const inconsistent = disagreements.length > 0
    const orders = [a, b].map((r, j) => ({
      position: j ? groups.length - i : i + 1,
      verdict: r.verdict,
      ...(comparison
        ? {
            preference: r.preference,
            otherVerdict: (j ? reversed : first)[1 - i].verdict,
          }
        : {}),
      findings: r.findings,
    }))
    return {
      verdict: inconsistent ? 'revise' : a.verdict,
      ...(comparison
        ? { preference: inconsistent ? 'inconsistent' : a.preference }
        : {}),
      inconsistent,
      disagreements,
      orders,
      findings: [
        ...(inconsistent
          ? [
              'Judgments changed when the order was reversed. No reliable approval. Compare the specific evidence at both widths or ask for a human decision.',
            ]
          : []),
        ...new Set([...a.findings, ...b.findings]),
      ].slice(0, 6),
    }
  })
}
module.exports = { orderCheck, reviewOrders }
