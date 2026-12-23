// Operator-owned loopback adapter. The app controls which named synthetic
// states it can render. No board copy, scripts, credentials or target URLs.
async function capture({ state, width, height, anchorY, reducedMotion }) {
  const endpoint = process.env.FORMA_APP_CAPTURE_URL
  if (!endpoint)
    throw Error(
      'Set FORMA_APP_CAPTURE_URL in the MCP process or supply appFile instead.',
    )
  const url = new URL(endpoint)
  if (
    url.protocol !== 'http:' ||
    !['127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error(
      'Use a fixed loopback HTTP adapter with no credentials or parameters.',
    )
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(state))
    throw Error('Choose a named app state.')
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', 'X-Forma-Capture': '1' },
    body: JSON.stringify({ state, width, height, anchorY, reducedMotion }),
  })
  if (
    !res.ok ||
    res.headers.get('content-type') !== 'image/png' ||
    res.headers.get('x-forma-state') !== state
  )
    throw Error(
      'Capture adapter must return a PNG with a matching X-Forma-State header.',
    )
  const chunks = []
  let bytes = 0
  for await (const chunk of res.body) {
    if ((bytes += chunk.length) > 6 * 1024 * 1024)
      throw Error('App capture exceeds 6 MiB.')
    chunks.push(chunk)
  }
  const png = Buffer.concat(chunks)
  if (
    png.length < 24 ||
    png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    png.readUInt32BE(16) !== width ||
    png.readUInt32BE(20) !== height
  )
    throw Error('Return the exact viewport dimensions at device scale 1.')
  const anchor = res.headers.get('x-forma-anchor-y')
  if (
    anchorY != null &&
    (anchor == null ||
      !Number.isFinite(Number(anchor)) ||
      Number(anchor) < 0 ||
      Number(anchor) > height)
  )
    throw Error('Supply the visible anchor position in X-Forma-Anchor-Y.')
  return {
    src: 'data:image/png;base64,' + png.toString('base64'),
    anchorY: anchor == null ? null : Number(anchor),
  }
}
module.exports = { capture }
