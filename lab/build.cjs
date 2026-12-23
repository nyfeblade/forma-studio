const fs = require('fs'),
  lucide = require('lucide'),
  read = (f) =>
    fs.readFileSync(f.startsWith('node_modules/') ? f : 'lab/' + f, 'utf8'),
  data = (f, type) =>
    'data:' + type + ';base64,' + fs.readFileSync(f).toString('base64')
const icons = (s) =>
  s.replace(
    /@([A-Z]\w*)/g,
    (_, k) =>
      '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      lucide[k]
        .map(
          ([tag, attrs]) =>
            '<' +
            tag +
            ' ' +
            Object.entries(attrs)
              .map(([a, v]) => a + '="' + v + '"')
              .join(' ') +
            '/>',
        )
        .join('') +
      '</svg>',
  )
const font = data(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'font/woff2',
)
const sample = (s) =>
  icons(s)
    .replaceAll('FONTDATA', '{{forma:font}}')
    .replaceAll('ARTDATA', '{{forma:mountains}}')
const page = (title, body) =>
  sample(
    read('common').replace('TITLE', title) + body + '</main></body></html>',
  )
const vars = {
  SAMPLES: [
    sample(read('trail.html')),
    page('Pulse', read('dash')),
    page('Focus', read('task')),
  ],
  ASSETS: { font, mountains: data('peaks.webp', 'image/webp') },
  AXEJS: read('node_modules/axe-core/axe.min.js'),
  STARTER: page(
    'TITLE',
    '<h1>TITLE</h1>\n<p>Edit this page in Code.</p>\n<button class="active" onclick="this.textContent=\'Done\'">Try it</button>\n',
  ),
}
let js = icons(read('app.js')).replace(/SAMPLES|ASSETS|AXEJS|STARTER/g, (k) =>
  JSON.stringify(vars[k]).replaceAll('<', '\\u003c'),
)
new Function(js)
fs.writeFileSync(
  'Lab.html',
  icons(read('host.html'))
    .replace('FONTDATA', font)
    .replace('APPDATA', () => js),
)
const licenses = ['lucide', '@fontsource-variable/inter', 'axe-core'].map(
  (k) => k + '\n' + read('node_modules/' + k + '/LICENSE'),
)
fs.appendFileSync(
  'Lab.html',
  '\n<!--\n' +
    licenses.join('\n').replaceAll('--', '- -') +
    '\nSource for unmodified axe-core: https://github.com/dequelabs/axe-core/tree/v4.14.1\n-->',
)
