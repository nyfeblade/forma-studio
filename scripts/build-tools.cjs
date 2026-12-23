// The published directory and MCP guide share one inventory.
const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const repo = 'https://github.com/nyfeblade/forma-studio'
const guide = read('AGENT-TOOLS.md')
const escape = require('../engine').escape
const examples = {
  guide: { topic: 'start' },
  boards: { action: 'list' },
  inspect: {},
  collaborate: { action: 'status' },
  comments: { frame: 'journal', resolved: false },
  checkpoint: { revision: 1 },
  references: { frame: 'journal' },
  capture_url: {
    url: 'https://example.com/',
    frame: 'journal',
    notes: 'Compare margins at both widths',
    revision: 1,
  },
  record_reference: {
    revision: 1,
    name: 'Before simplifying the header',
    capture: 'journal',
    frames: ['journal'],
    notes: 'Keep the original reading order.',
  },
  import_url: {
    revision: 1,
    parent: 'main',
    viewport: 'mobile',
    url: 'https://example.com/',
  },
  library: { action: 'list' },
  visual: { action: 'start', frame: 'journal' },
  apply: {
    revision: 1,
    ops: [{ op: 'set', id: 'title', props: { text: 'Into the Alps' } }],
  },
  proposals: { action: 'guidance', frame: 'journal' },
  undo: { revision: 2 },
  redo: { revision: 3 },
  layout: {
    frame: 'journal',
    sizes: [{ width: 390 }, { width: 768 }, { width: 1440 }],
  },
  snapshot: { id: 'journal', width: 390, scale: 2 },
  review: {},
  contrast: { id: 'journal' },
  play: {
    action: 'start',
    frame: 'journal',
    width: 390,
    height: 844,
    steps: [
      { action: 'fill', target: 'address', value: 'reader@example.com' },
      { action: 'resize', width: 1024 },
      {
        action: 'assert',
        target: 'address',
        expect: { value: 'reader@example.com' },
      },
    ],
  },
  handoff: { action: 'inspect', id: 'title', width: 390 },
  export_html: { id: 'journal', width: 390 },
}
let count = 0
const groups = guide
  .split(/^## /m)
  .slice(1, 5)
  .map((section, i) => {
    const heading = section.split('\n')[0]
    const rows = [...section.matchAll(/^\| \*\*(\w+)\*\* \| (.*) \|$/gm)]
      .map(([, name, description]) => {
        count++
        if (!examples[name]) throw Error('Add an example for ' + name)
        const text = escape(description)
          .replace(/`([^`]+)`/g, '<code>$1</code>')
          .replace(
            /\[([^\]]+)\]\(([^)]+)\)/g,
            '<a href="' + repo + '/tree/main/$2">$1 ↗</a>',
          )
        return (
          '<article id="' +
          name +
          '"><h3><a href="#' +
          name +
          '">' +
          name +
          '</a></h3><div><p>' +
          text +
          '</p><details><summary>Example request</summary><pre>' +
          escape(JSON.stringify(examples[name], null, 2)) +
          '</pre><button data-copy>Copy arguments</button></details></div></article>'
        )
      })
      .join('')
    return (
      '<section id="group' +
      i +
      '"><h2><span>0' +
      (i + 1) +
      '</span>' +
      escape(heading) +
      '</h2>' +
      rows +
      '</section>'
    )
  })
  .join('')
if (count !== Object.keys(examples).length)
  throw Error('Tool guide out of sync.')
const page = read('site/agent-tools.html')
  .replace('<!--directory-->', groups)
  .replaceAll('TOOL_COUNT', count)
fs.writeFileSync(path.join(root, '_site', 'agent-tools.html'), page)
