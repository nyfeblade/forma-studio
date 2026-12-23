// Publish only public samples, assets and the client-side Play runtime.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const out = path.join(root, '_site')
for (const sample of [
  require('../signup.json'),
  require('../responsive.json'),
]) {
  require('../engine.js').validate(sample)
  if (
    sample.references?.length ||
    sample.comments?.length ||
    sample.flowTests?.length ||
    sample.preferences?.length ||
    sample.proposals?.length ||
    sample.nodes.some((n) => n.type === 'html')
  )
    throw Error('Use the native signup sample without references or feedback.')
}
fs.mkdirSync(out, { recursive: true })
for (const file of [
  'site/index.html',
  'site/agent-tools.css',
  'site/agent-tools.js',
  'site/site.css',
  'site/site.js',
  'site/mark.svg',
  'site/studio.jpg',
  'docs/references.png',
  'docs/component-comparison.html',
  'signup.json',
  'responsive.json',
  'mountains.webp',
  'peaks.webp',
  'hiker.webp',
  'play.js',
  'play.css',
  'layout.js',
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
require('./build-tools.cjs')
