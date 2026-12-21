// Inline tooltips (keywords, dice, calculations) are CSS-hover popups. Inside a scrolling box or another
// tooltip they would be clipped, so when one opens we pin it with position: fixed next to its anchor,
// which takes it out of every overflow container. Flips above / left when there isn't room.
const SEL = '.kw, .dice, .calc'

function place(anchor: Element) {
  const tip = anchor.querySelector(':scope > .tip') as HTMLElement | null
  if (!tip) return
  const r = anchor.getBoundingClientRect()
  tip.style.position = 'fixed'
  tip.style.zIndex = '1100'
  tip.style.left = '0px'
  tip.style.top = '0px'
  tip.style.bottom = 'auto'
  // measure after it is displayed by :hover/:focus
  requestAnimationFrame(() => {
    const w = tip.offsetWidth, h = tip.offsetHeight
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8))
    const below = r.bottom + 6 + h <= window.innerHeight - 8 || r.top - 6 - h < 8
    tip.style.left = `${left}px`
    tip.style.top = `${below ? r.bottom + 6 : r.top - 6 - h}px`
  })
}

export function installFloatingTips() {
  const on = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.(SEL)
    if (a) place(a)
  }
  document.addEventListener('mouseover', on, true)
  document.addEventListener('focusin', on, true)
}

// ---------- styled replacements for native title="" tooltips ----------
// Any element with a title gets our own tooltip instead of the browser's plain one. The title text is moved
// to data-tip (so the browser doesn't show its own) and laid out: first line as a heading ("Name · detail"
// splits into name + muted detail), "From …" lines as sources, the rest as body paragraphs.
let box: HTMLDivElement | null = null
let current: Element | null = null
let timer = 0

function render(text: string) {
  const el = box!
  el.replaceChildren()
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  paras.forEach((p, i) => {
    const lines = p.split('\n')
    lines.forEach((line, j) => {
      const row = document.createElement('div')
      if (i === 0 && j === 0 && (paras.length > 1 || lines.length > 1 || line.length <= 70)) {
        row.className = 'ttip-head'
        const [name, ...rest] = line.split(' · ')
        const b = document.createElement('strong'); b.textContent = name; row.append(b)
        if (rest.length) { const s = document.createElement('span'); s.className = 'ttip-sub'; s.textContent = rest.join(' · '); row.append(s) }
      } else if (/^(From|from|Set on|Added on)\b/.test(line)) {
        row.className = 'ttip-src'; row.textContent = line
      } else {
        row.className = 'ttip-body'; row.textContent = line
      }
      if (j === 0 && i > 0) row.classList.add('ttip-gap')
      el.append(row)
    })
  })
}

function show(anchor: Element) {
  const text = anchor.getAttribute('data-tip')
  if (!text) return
  box ??= Object.assign(document.createElement('div'), { className: 'ttip', role: 'tooltip' })
  if (!box.isConnected) document.body.append(box)
  render(text)
  box.style.display = 'block'
  box.style.left = '0px'; box.style.top = '0px'
  const r = anchor.getBoundingClientRect()
  const w = box.offsetWidth, h = box.offsetHeight
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8))
  const below = r.bottom + 8 + h <= window.innerHeight - 8 || r.top - 8 - h < 8
  box.style.left = `${left}px`
  box.style.top = `${below ? r.bottom + 8 : r.top - 8 - h}px`
  box.dataset.side = below ? 'below' : 'above'
}

function hide() {
  clearTimeout(timer); current = null
  if (box) box.style.display = 'none'
}

export function installTitleTips() {
  document.addEventListener('mouseover', (e) => {
    const a = (e.target as Element | null)?.closest?.('[title], [data-tip]')
    if (a === current) return
    hide()
    if (!a || a.closest('.ttip')) return
    const t = a.getAttribute('title')
    if (t != null) {
      a.removeAttribute('title')
      if (t) a.setAttribute('data-tip', t); else a.removeAttribute('data-tip')
      if (t && !a.hasAttribute('aria-label') && !a.textContent?.trim()) a.setAttribute('aria-label', t.split('\n')[0])
    }
    if (!a.getAttribute('data-tip')) return
    current = a
    timer = window.setTimeout(() => current === a && a.isConnected && show(a), 220)
  }, true)
  document.addEventListener('mousedown', hide, true)
  document.addEventListener('scroll', hide, true)
  window.addEventListener('blur', hide)
}
