const buttons = [...document.querySelectorAll('.filters button')],
  input = document.querySelector('input'),
  sections = [...document.querySelectorAll('section')]
function update(active) {
  const words = input.value.toLowerCase().trim().split(/\s+/)
  let count = 0
  buttons.forEach((b, i) =>
    b.setAttribute('aria-pressed', String(i === active)),
  )
  sections.forEach((s, i) => {
    const articles = [...s.querySelectorAll('article')]
    for (const a of articles) {
      const haystack =
        a.textContent.toLowerCase().replaceAll('_', ' ') + ' ' + a.id
      a.hidden =
        !!(active && active !== i + 1) ||
        words.some((w) => !haystack.includes(w))
      if (!a.hidden) count++
    }
    s.hidden = articles.every((a) => a.hidden)
  })
  document.querySelector('#result').textContent = count
    ? input.value
      ? count + ' matching tool' + (count === 1 ? '' : 's')
      : ''
    : 'No matching tools. Try another term.'
}
buttons.forEach(
  (b, i) =>
    (b.onclick = () => {
      input.value = ''
      update(i)
      if (window.scrollY > document.querySelector('.columns').offsetTop)
        document.querySelector('.columns').scrollIntoView()
    }),
)
input.oninput = () => {
  update(0)
  if (window.scrollY > document.querySelector('.columns').offsetTop)
    document.querySelector('.columns').scrollIntoView()
}
for (const b of document.querySelectorAll('[data-copy]'))
  b.onclick = async () => {
    const block = b.previousElementSibling
    try {
      await navigator.clipboard.writeText(block.textContent)
      b.textContent = 'Copied'
    } catch {
      window.getSelection().selectAllChildren(block)
      b.textContent = 'Selected · copy with your keyboard'
    }
    setTimeout(() => (b.textContent = 'Copy arguments'), 2000)
  }
