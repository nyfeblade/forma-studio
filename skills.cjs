const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '.agents', 'skills')
const topics = ['references', 'design', 'review', 'team', 'library', 'play']
const guides = ['start', ...topics, 'tools', 'coach', 'schema']
// No dynamic URIs. Guide resources are useful even before choosing a board.
const resources = guides.map((topic) => ({
  uri: 'forma://guide/' + topic,
  name: 'Forma · ' + topic,
  description: {
    start: 'How to choose a board, design, test and hand off work.',
    design: 'From user task to an editable, responsive design.',
    references: 'Capture, search, study and compare design references.',
    library: 'Reuse tokens and components and review updates.',
    play: 'Test a prototype, diagnose failures and verify fixes.',
    review:
      'Review the customer task with targeted UX checks, matching Play and implementation evidence, and the existing visual direction.',
    team: 'Coordinate claims, revisions, proposals and handoff.',
    tools: 'MCP tool inventory and example verification pass.',
    coach: 'Design principles and review rubric.',
    schema: 'Layer properties, arguments and operation examples.',
  }[topic],
  mimeType: 'text/markdown',
}))
function readResource(uri) {
  const index = resources.findIndex((r) => r.uri === uri)
  if (index < 0) return null
  return {
    uri,
    mimeType: resources[index].mimeType,
    text: guide(guides[index]),
  }
}
function readSkill(topic) {
  if (!topics.includes(topic))
    throw Error('Choose references, design, review, team, library or play.')
  const raw = fs
    .readFileSync(path.join(root, 'forma-' + topic, 'SKILL.md'), 'utf8')
    .replaceAll('\r\n', '\n')
  const [, meta, body] = raw.split(/^---$/m)
  return {
    name: 'forma-' + topic,
    description: meta.match(/^description: (.+)$/m)[1],
    text: body.trim(),
  }
}
function guide(topic) {
  if (topics.includes(topic)) return readSkill(topic).text
  const read = (f) => fs.readFileSync(path.join(__dirname, f + '.md'), 'utf8')
  if (topic === 'start') return require('./mcp-guidance.cjs').instructions()
  if (topic === 'tools') return read('AGENT-TOOLS')
  if (topic === 'schema' || topic === 'coach') return read(topic)
  if (topic && topic !== 'all') throw Error('Unknown guide topic.')
  return [
    '# Forma workflows · use guide topic tools for the complete MCP checklist',
    ...topics.map((t) => t + ' — ' + readSkill(t).description),
    'Call guide with a topic to read a workflow. For a website use capture_url. Use references with an ID to retrieve screenshots.',
    read('coach'),
    read('schema'),
  ].join('\n\n')
}
function prompts() {
  return topics.map((t) => {
    const { name, description } = readSkill(t)
    return {
      name,
      description,
      arguments: [
        {
          name: 'task',
          description: 'Your design request, frame ID or reference URL.',
          required: false,
        },
      ],
    }
  })
}
function prompt(params) {
  const topic = topics.find((t) => 'forma-' + t === params?.name)
  if (!topic || typeof (params.arguments?.task ?? '') !== 'string') return null
  const { description, text } = readSkill(topic)
  return {
    description,
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text:
            text +
            (params.arguments?.task
              ? '\n\n## Current task\n' + params.arguments.task
              : ''),
        },
      },
    ],
  }
}
function install(project) {
  if (!project) throw Error('Provide the target project directory.')
  const target = path.join(fs.realpathSync(project), '.agents', 'skills')
  const actions = []
  for (const t of topics) {
    const sub = 'forma-' + t,
      dest = path.join(target, sub),
      src = path.join(root, sub)
    if (fs.existsSync(dest)) {
      actions.push('Kept existing ' + dest)
    } else {
      fs.mkdirSync(target, { recursive: true })
      fs.cpSync(src, dest, {
        recursive: true,
        force: false,
        errorOnExist: true,
      })
      actions.push('Installed ' + dest)
    }
  }
  return actions
}
module.exports = {
  guides,
  resources,
  readResource,
  topics,
  guide,
  prompts,
  prompt,
  install,
}
