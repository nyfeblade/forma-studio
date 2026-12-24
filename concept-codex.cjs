// Optional subprocess adapter. The MCP client cannot select a binary, pass
// command flags or see the working directory. Each invocation is a new session.
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const execFile = require('node:util').promisify(
  require('node:child_process').execFile,
)

module.exports = async function review(binary, schema, prompt, images) {
  if (!path.isAbsolute(binary))
    throw Error('Configure the absolute path to the Codex executable.')
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'forma-vote-'))
  try {
    const files = []
    for (const [i, bytes] of images.entries()) {
      const file = path.join(cwd, i + '.png')
      await fs.writeFile(file, bytes)
      files.push('-i', file)
    }
    const format = path.join(cwd, 'schema.json'),
      result = path.join(cwd, 'result.json')
    await fs.writeFile(format, JSON.stringify(schema))
    // Do not pass board credentials or the MCP operator's other services.
    const env = {}
    for (const name of [
      'PATH',
      'HOME',
      'CODEX_HOME',
      'USERPROFILE',
      'LOCALAPPDATA',
      'APPDATA',
      'SYSTEMROOT',
      'TEMP',
      'TMP',
      'TMPDIR',
      'LANG',
      'USER',
      'USERNAME',
    ]) {
      if (process.env[name]) env[name] = process.env[name]
    }
    const review = execFile(
      binary,
      [
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--ignore-rules',
        '--no-read-memories',
        '--no-subagents',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--web-search',
        'disabled',
        '--disable',
        'shell_tool',
        '--disable',
        'unified_exec',
        '--disable',
        'apps',
        '--json',
        '--output-schema',
        format,
        '-o',
        result,
        ...files,
        '--',
        prompt,
      ],
      { cwd, env, timeout: 80000, windowsHide: true },
    )
    review.child.stdin.end()
    const { stdout } = await review
    for (const line of stdout.trim().split('\n')) {
      const { item } = JSON.parse(line)
      if (item && !['agent_message', 'reasoning'].includes(item.type))
        throw Error('Unexpected reviewer action.')
    }
    return JSON.parse(await fs.readFile(result, 'utf8'))
  } finally {
    await fs.rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}
