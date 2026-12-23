// The board directory is independent of artwork and its undo history. Access
// follows immutable membership IDs so reusing a name never restores a grant.
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { writeNew } = require('./storage.cjs')
const { principals, provision } = require('./hosting.cjs')
function forbidden(
  message = 'This board is unavailable or you do not have access.',
) {
  throw Object.assign(Error(message), { status: 403 })
}
function label(name) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 90 ||
    /[\x00-\x1f]/.test(name)
  )
    throw Error('Enter a name between 1 and 90 characters.')
  return name.trim()
}
const admin = (user) => user.role === 'admin'
function effective(user, project, board) {
  if (admin(user)) return 'editor'
  // Legacy keys only retain their original board, never future projects or boards.
  return (
    board?.grants[user.id] ??
    project.grants[user.id] ??
    (board?.id === 'main' && ['editor', 'viewer'].includes(user.role)
      ? user.role
      : 'none')
  )
}
function directory(dir, onAccessChange = () => {}, options = {}) {
  const local = options.local === true
  const permission = (user, p, b) => (local ? 'editor' : effective(user, p, b))

  const file = path.join(dir, 'boards.json')
  const versions = path.join(dir, '.board-history')
  const boardRoot = path.join(dir, 'boards')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  function persist(next) {
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      writeNew(temp, JSON.stringify(next, null, 2))
      if (state) {
        const bytes = fs.readFileSync(file)
        if (JSON.stringify(JSON.parse(bytes)) !== JSON.stringify(state))
          throw Error(
            'Board directory changed on disk. Restart the service and reconcile.',
          )
        fs.mkdirSync(versions, { recursive: true, mode: 0o700 })
        writeNew(
          path.join(versions, state.revision + '-' + randomUUID() + '.json'),
          bytes,
        )
        fs.renameSync(temp, file)
      } else fs.linkSync(temp, file)
      state = next
    } finally {
      fs.rmSync(temp, { force: true })
    }
  }
  let state
  if (fs.existsSync(file)) {
    state = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (
      state.schema !== 1 ||
      !Array.isArray(state.projects) ||
      !Number.isSafeInteger(state.revision) ||
      !state.teamId
    )
      throw Error('Cannot open this board directory version.')
  } else {
    if (fs.existsSync(versions) || fs.existsSync(boardRoot))
      throw Error(
        'Board directory missing. Restore boards.json before opening the workspace.',
      )
    persist({
      schema: 1,
      teamId: randomUUID(),
      revision: 1,
      projects: [
        {
          id: 'default',
          name: 'Default project',
          grants: {},
          boards: [
            {
              id: 'main',
              name:
                local && typeof options.name === 'string' && options.name.trim()
                  ? options.name.trim().slice(0, 90).toWellFormed()
                  : 'Main board',
              grants: {},
            },
          ],
        },
      ],
    })
  }
  function find(user, id) {
    for (const p of state.projects) {
      const board = p.boards.find((b) => b.id === id)
      if (!board) continue
      const role = permission(user, p, board)
      if (!['viewer', 'editor'].includes(role)) forbidden()
      return { id: board.id, name: board.name, project: p.id, role }
    }
    forbidden()
  }
  function describe(user) {
    const manage = !local && admin(user)
    const members = manage ? principals(dir) : undefined
    function summary(p, b) {
      const item = b || p
      const role = permission(user, p, b)
      return {
        id: item.id,
        name: item.name,
        role,
        ...(manage
          ? {
              access: members.map((m) => ({
                member: m.id,
                grant: item.grants[m.id] || 'inherit',
                role: effective(m, p, b),
              })),
            }
          : {}),
      }
    }
    const projects = []
    for (const p of state.projects) {
      const boards = p.boards
        .filter((b) => permission(user, p, b) !== 'none')
        .map((b) => summary(p, b))
      if (boards.length || permission(user, p) !== 'none')
        projects.push({ ...summary(p), boards })
    }
    return {
      revision: state.revision,
      local,
      user: local ? 'Local workspace' : user.name,
      admin: manage,
      members,
      projects,
    }
  }
  function update(user, a) {
    if (local && !['createProject', 'createBoard', 'rename'].includes(a.action))
      forbidden(
        'Membership and permissions are only available on a team server.',
      )
    if (!local && !admin(user) && a.action !== 'createBoard')
      forbidden('Team administrator access required.')
    if (a.revision !== state.revision)
      throw Error('The board list changed. Refresh and try again.')
    if (a.action === 'addMember') {
      if (!['person', 'agent'].includes(a.kind))
        throw Error('Choose person or agent.')
      const key = provision(dir, a.name, 'member', a.kind)
      return { key, revision: state.revision }
    }
    const next = structuredClone(state)
    next.revision++
    const project = next.projects.find((p) => p.id === a.project)
    const board = project?.boards.find((b) => b.id === a.board)
    let target = Object.hasOwn(a, 'board') ? board : project
    function newItem(items, name) {
      const clean = label(name)
      if (items.some((x) => x.name.toLowerCase() === clean.toLowerCase()))
        throw Error('Choose a unique name.')
      const item = { id: randomUUID(), name: clean, grants: {} }
      items.push(item)
      return item
    }
    if (a.action === 'createProject') {
      const p = newItem(next.projects, a.name)
      p.boards = []
      target = p
    } else if (a.action === 'createBoard') {
      if (!project || permission(user, project) !== 'editor')
        forbidden('Project editor access required.')
      if (
        a.template &&
        !['signup', 'blank', 'responsive', 'cart'].includes(a.template)
      )
        throw Error('Choose signup, responsive, cart or blank.')
      target = newItem(project.boards, a.name)
      const folder = path.join(boardRoot, target.id)
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
      writeNew(
        path.join(folder, 'project.json'),
        JSON.stringify(
          {
            revision: 1,
            brief: '',
            tokens: {},
            nodes: [{ type: 'page', id: 'main', name: 'Page 1' }],
            ...(a.template === 'cart'
              ? require('./examples/cart.json')
              : a.template === 'responsive'
                ? require('./responsive.json')
                : a.template === 'signup'
                  ? require('./signup.json')
                  : {}),
            name: target.name,
          },
          null,
          2,
        ),
      )
    } else if (a.action === 'access') {
      if (!target) forbidden()
      const members = principals(dir)
      const changes = a.changes ?? [a]
      if (!Array.isArray(changes) || !changes.length)
        throw Error('Choose a member.')
      for (const change of changes) {
        const m = members.find((m) => m.id === change.member)
        if (
          !m ||
          admin(m) ||
          !['inherit', 'none', 'viewer', 'editor'].includes(change.role)
        )
          throw Error('Choose an existing non-admin member and a valid role.')
        if (change.role === 'inherit') delete target.grants[m.id]
        else target.grants[m.id] = change.role
      }
    } else if (a.action === 'rename') {
      if (!target) forbidden()
      const name = label(a.name)
      const destination =
        a.destination === undefined
          ? project
          : next.projects.find((p) => p.id === a.destination)
      if (a.destination !== undefined && (!local || !board || !destination))
        throw Error('Choose an existing local project.')
      if (
        (board ? destination.boards : next.projects).some(
          (item) =>
            item.id !== target.id &&
            item.name.toLowerCase() === name.toLowerCase(),
        )
      )
        throw Error('Choose a unique name.')
      if (board && destination !== project) {
        project.boards = project.boards.filter((other) => other.id !== board.id)
        destination.boards.push(board)
      }
      target.name = name
    } else throw Error('Unknown board action.')
    persist(next)
    if (a.action === 'access')
      for (const change of a.changes ?? [a])
        onAccessChange(
          change.member,
          board ? [board.id] : project.boards.map((b) => b.id),
        )
    return { revision: state.revision, id: target.id }
  }
  function folder(id) {
    if (id === 'main') return dir
    if (!/^[a-f0-9-]{36}$/.test(id))
      throw Error('Invalid board in team directory.')
    return path.join(boardRoot, id)
  }
  return {
    teamId: state.teamId,
    find,
    describe,
    update,
    folder,
    get multiple() {
      return state.projects.length > 1 || state.projects[0].boards.length > 1
    },
  }
}
module.exports = { directory }
