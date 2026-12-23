const fs = require('node:fs')
const path = require('node:path')
const {
  randomBytes,
  createHash,
  timingSafeEqual,
  randomUUID,
} = require('node:crypto')
const https = require('node:https')
const { writeNew, locations } = require('./storage.cjs')

const digest = (text) => createHash('sha256').update(text).digest('hex')
const random = () => randomBytes(32).toString('base64url')
const memberName = /^[a-z][a-z0-9_-]{0,39}$/
const roles = ['editor', 'viewer', 'member', 'admin']
const maxAge = 8 * 3600
const cookieName = '__Host-forma'
const cookie = (value, age) =>
  cookieName +
  '=' +
  value +
  '; Path=/; Max-Age=' +
  age +
  '; Secure; HttpOnly; SameSite=Strict'

function origin(url) {
  let u
  try {
    u = new URL(url)
  } catch {}
  if (
    !u ||
    u.protocol !== 'https:' ||
    ![u.origin, u.origin + '/'].includes(url)
  )
    throw Error('Use an exact HTTPS origin without credentials, path or query.')
  return u.origin
}
function directory() {
  const dir = process.env.FORMA_TEAM_DIR
  if (!dir || !path.isAbsolute(dir))
    throw Error('Set FORMA_TEAM_DIR to a dedicated absolute team directory.')
  const target = path.resolve(dir)
  if (
    [
      locations().project,
      locations({ ...process.env, FORMA_PROJECT: '' }).project,
      path.resolve(__dirname, 'project.json'),
    ].includes(path.join(target, 'project.json'))
  )
    throw Error('Use a separate team directory, outside the desktop project.')
  return target
}
function memberFile(dir, name) {
  if (!memberName.test(name || ''))
    throw Error(
      'Use a lowercase member name with up to 40 letters, numbers, dashes or underscores.',
    )
  return path.join(dir, 'members', 'user-' + name + '.json')
}
function principals(dir) {
  const folder = path.join(dir, 'members')
  if (!fs.existsSync(folder)) return []
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((f) => f.isFile() && /^user-[a-z0-9_-]+\.json$/.test(f.name))
    .map((f) => {
      const { name, id, role, kind } = JSON.parse(
        fs.readFileSync(path.join(folder, f.name), 'utf8'),
      )
      return { id, name, role, kind: kind || 'person' }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
function provision(dir, name, role, kind = 'person') {
  const file = memberFile(dir, name)
  if (!roles.includes(role))
    throw Error('Choose admin, member, editor or viewer.')
  const token = name + '.' + random()
  const entry = { name, role, kind, id: randomUUID(), digest: digest(token) }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  try {
    writeNew(file, JSON.stringify(entry))
  } catch (e) {
    if (e.code === 'EEXIST') throw Error('Member name already exists.')
    throw e
  }
  return token
}
function member(command, name, role, out) {
  const dir = directory(),
    file = memberFile(dir, name)
  if (command === 'member-remove') {
    fs.unlinkSync(file)
    return console.log('Removed ' + name)
  }
  const token = provision(
    dir,
    name,
    role,
    process.argv.includes('--agent') ? 'agent' : 'person',
  )
  if (!out || out === '--agent') return console.log(token)
  try {
    writeNew(out, token + '\n')
  } catch (e) {
    fs.unlinkSync(file)
    throw e
  }
  console.log('Wrote a new ' + role + ' key for ' + name + '.')
}
function verify(dir, name, hash) {
  if (!memberName.test(name || '')) return null
  try {
    const member = JSON.parse(fs.readFileSync(memberFile(dir, name), 'utf8'))
    if (
      member.name !== name ||
      !roles.includes(member.role) ||
      typeof member.id !== 'string' ||
      !timingSafeEqual(
        Buffer.from(hash, 'hex'),
        Buffer.from(member.digest, 'hex'),
      )
    )
      return null
    return member
  } catch {
    return null
  }
}
function accessKey(dir, key) {
  if (!/^[a-z][a-z0-9_-]{0,39}\.[a-zA-Z0-9_-]{43}$/.test(key)) return null
  return verify(dir, key.split('.')[0], digest(key))
}
function server() {
  const dir = directory(),
    base = origin(process.env.FORMA_ORIGIN)
  const key = process.env.FORMA_TLS_KEY,
    cert = process.env.FORMA_TLS_CERT
  if (!key || !cert)
    throw Error(
      'Set FORMA_TLS_CERT and FORMA_TLS_KEY for the team HTTPS server.',
    )
  if (process.env.FORMA_DEV_ORIGIN)
    throw Error('FORMA_DEV_ORIGIN is only supported in local mode.')
  const tls = {
    key: fs.readFileSync(key),
    cert: fs.readFileSync(cert),
    minVersion: 'TLSv1.2',
  }
  const sessions = new Map()
  const failures = new Map()
  const address = process.env.FORMA_BIND || '127.0.0.1'
  const file = path.join(dir, 'project.json')
  process.env.FORMA_LIBRARY_DIR = path.join(dir, 'libraries')
  const signIn = fs.readFileSync(path.join(__dirname, 'sign-in.html'), 'utf8')
  function prune(map, limit) {
    for (const [k, v] of map) if (v.expires <= Date.now()) map.delete(k)
    if (map.size >= limit) map.delete(map.keys().next().value)
  }
  async function authenticate(req, res, route) {
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; object-src 'none'; form-action 'self'",
    )
    function deny(code, message) {
      res.statusCode = code
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: message }))
      return null
    }
    function login(error = false) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      if (error) res.statusCode = 401
      res.end(
        signIn
          .replace('<!--board-->', () => {
            const id = new URL(req.url, base).searchParams.get('board')
            return id && /^(main|[a-f0-9-]{36})$/.test(id)
              ? '<input type="hidden" name="board" value="' + id + '">'
              : ''
          })
          .replace(
            '<!--error-->',
            error ? 'That access key was not accepted.' : '',
          ),
      )
      return null
    }
    function redirect(location = '/') {
      res.writeHead(303, { Location: location })
      res.end()
      return null
    }
    const bearer = req.headers.authorization
    const sid = req.headers.cookie
      ?.split(/;\s*/)
      .find((s) => s.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1)
    if (!['POST', 'GET', 'HEAD'].includes(req.method))
      return deny(405, 'Unsupported method.')
    if (req.method === 'POST' && !bearer && req.headers.origin !== base)
      return deny(403, 'Expected same-origin request.')
    if (req.method === 'POST' && route === '/login') {
      if (req.headers['content-type'] !== 'application/x-www-form-urlencoded')
        return deny(400, 'Expected sign-in form.')
      let data = ''
      for await (const chunk of req) {
        data += chunk
        if (data.length > 512) return deny(413, 'Key too long.')
      }
      const ip = req.socket.remoteAddress
      const prev = failures.get(ip)
      if (prev?.expires > Date.now() && prev.count >= 20)
        return deny(429, 'Try again in one minute.')
      const user = accessKey(
        dir,
        new URLSearchParams(data).get('key')?.trim() || '',
      )
      if (!user) {
        prune(failures, 4096)
        failures.set(ip, {
          count: (failures.get(ip)?.count || 0) + 1,
          expires: Date.now() + 60000,
        })
        return login(true)
      }
      failures.delete(ip)
      sessions.delete(sid)
      prune(sessions, 4096)
      const next = random()
      sessions.set(next, {
        name: user.name,
        hash: user.digest,
        expires: Date.now() + maxAge * 1000,
      })
      res.setHeader('Set-Cookie', cookie(next, maxAge))
      const board = new URLSearchParams(data).get('board')
      return redirect(
        board && /^(main|[a-f0-9-]{36})$/.test(board)
          ? '/?board=' + board
          : '/',
      )
    }
    if (req.method === 'POST' && route === '/logout') {
      sessions.delete(sid)
      res.setHeader('Set-Cookie', cookie('', 0))
      return redirect()
    }
    const session = sessions.get(sid)
    const user = bearer
      ? accessKey(dir, bearer.match(/^Bearer (.+)$/)?.[1] || '')
      : session?.expires > Date.now()
        ? verify(dir, session.name, session.hash)
        : null
    if (!user) {
      if (route === '/' && req.method === 'GET' && !bearer) return login()
      return deny(401, 'Sign in with a valid Forma team key.')
    }
    res.setHeader('X-Forma-User', user.name)
    res.setHeader('X-Forma-Role', user.role)
    if (route === '/Lab.html')
      return deny(403, 'Use the desktop HTML Lab for executable prototypes.')

    return user
  }
  return {
    file,
    dir,
    current(user) {
      return verify(dir, user.name, user.digest)
    },
    address,
    base,
    authenticate,
    create: (handler) => https.createServer(tls, handler),
  }
}
function authorize(user, route, body) {
  if (user.role === 'viewer') {
    if (
      route === '/proposals' &&
      ['list', 'inspect', 'preview', 'guidance'].includes(body.action)
    )
      return
    if (route === '/handoff' && ['inspect', 'list'].includes(body.action))
      return
    if (route === '/export-html') return
    if (
      route === '/team' &&
      ['status', 'leave', 'cursor'].includes(body.action || 'status')
    )
      return
    if (
      route === '/library' &&
      [
        'list',
        'inspect',
        'export',
        'preview',
        'updates',
        'planUpdate',
      ].includes(body.action)
    )
      return
    const error = Error(
      'Viewer access is read-only. Ask a team administrator for an editor key.',
    )
    error.status = 403
    throw error
  }
  if (route === '/doc' && Array.isArray(body.ops))
    for (const op of body.ops)
      if (['comment', 'reply'].includes(op.op)) op.author = user.name
}
function client() {
  const base = origin(process.env.FORMA_SERVER)
  const keyFile = process.env.FORMA_TOKEN_FILE
  if (!keyFile || !path.isAbsolute(keyFile))
    throw Error(
      'Set FORMA_TOKEN_FILE to an absolute path to a private team key.',
    )
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw Error(
      'TLS verification is required. Configure the trusted certificate authority.',
    )
  const key = fs.readFileSync(keyFile, 'utf8').trim()
  if (!/^[a-z][a-z0-9_-]{0,39}\.[a-zA-Z0-9_-]{43}$/.test(key))
    throw Error('Invalid team key file.')
  return { base, authorization: 'Bearer ' + key }
}
module.exports = {
  member,
  server,
  client,
  authorize,
  digest,
  principals,
  provision,
}
