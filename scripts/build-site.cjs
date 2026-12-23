// Publish only public samples, assets and the client-side Play runtime.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const out = path.join(root, '_site')
const sample = require('../signup.json')
require('../engine.js').validate(sample)
if (
  sample.references?.length ||
  sample.comments?.length ||
  sample.nodes.some((n) => n.type === 'html')
)
  throw Error('Use the native signup sample without references or feedback.')
fs.mkdirSync(out, { recursive: true })
for (const file of [
  'site/index.html',
  'site/site.css',
  'site/site.js',
  'site/mark.svg',
  'site/studio.jpg',
  'docs/references.png',
  'signup.json',
  'play.js',
  'play.css',
  'engine.js',
  'tokens.js',
  'icons.js',
  'inter.woff2',
  'Inter-LICENSE',
  'Lucide-LICENSE',
  'LICENSE',
]) {
  fs.copyFileSync(path.join(root, file), path.join(out, path.basename(file)))
}
