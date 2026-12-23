const fs = require('node:fs'),
  path = require('node:path')
module.exports = function browserPath() {
  const roots = [
    process.env.PROGRAMFILES,
    process.env['PROGRAMFILES(X86)'],
    process.env.LOCALAPPDATA,
  ].filter(Boolean)
  const names =
    process.platform === 'win32'
      ? ['msedge.exe', 'chrome.exe', 'chromium.exe']
      : [
          'google-chrome',
          'google-chrome-stable',
          'chromium',
          'chromium-browser',
          'microsoft-edge',
          'microsoft-edge-stable',
        ]
  const browser = [
    process.env.FORMA_BROWSER,
    ...roots.flatMap((dir) =>
      [
        'Microsoft/Edge/Application/msedge.exe',
        'Google/Chrome/Application/chrome.exe',
        'Chromium/Application/chrome.exe',
      ].map((f) => path.join(dir, f)),
    ),
    ...['Microsoft Edge', 'Google Chrome', 'Chromium'].map(
      (name) => '/Applications/' + name + '.app/Contents/MacOS/' + name,
    ),
    // Prefer the system Chrome installation over a confined Chromium launcher.
    '/usr/bin/google-chrome',
    ...(process.env.PATH || '')
      .split(path.delimiter)
      .filter(path.isAbsolute)
      .flatMap((dir) => names.map((f) => path.join(dir, f))),
    '/usr/bin/chromium',
    '/snap/bin/chromium',
  ].find((f) => f && fs.existsSync(f))
  if (!browser) throw Error('Set FORMA_BROWSER to a Chromium executable')
  return browser
}
