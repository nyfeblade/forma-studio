// Node.js 18+. Place alongside Lab.html. No package install needed.
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
const [output, ...files] = process.argv.slice(2)
if (
  !output ||
  !files.length ||
  ![output, ...files].every((path) => /\.html?$/i.test(path))
) {
  console.error('Usage: node forma.mjs review.html app.html [another.html ...]')
  process.exit(1)
}
const template = readFileSync(new URL('./Lab.html', import.meta.url), 'utf8')
const marker = '/*FORMA_INPUT*/[]'
if (!template.includes(marker))
  throw Error('Expected the original Lab.html template.')
const items = files.map((path) => ({
  name: basename(path, extname(path)),
  kind: 'Bundled HTML',
  src: readFileSync(path, 'utf8'),
  style: [0, 0, 1],
}))
const safe = JSON.stringify(items).replaceAll('<', '\\u003c')
writeFileSync(
  output,
  template.replace(marker, () => safe),
  { flag: 'wx' },
)
console.log('Created ' + output + ' with ' + items.length + ' harness(es).')
