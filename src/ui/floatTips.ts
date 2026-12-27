// Inline tooltips (keywords, dice, calculations) are CSS-hover popups. Inside a scrolling box or another
// tooltip they would be clipped, so when one opens we pin it with position: fixed next to its anchor,
// which takes it out of every overflow container. Flips above / left when there isn't room.
import { exprDist } from '../engine/diceDist'
import type { CalcRow, CalcTip } from './calcTip'
import { tipParts } from './tipText'

const SEL = '.kw, .dice, .calc, .rtip'

function place(anchor: Element) {
  const tip = anchor.querySelector(':scope > .tip') as HTMLElement | null
  if (!tip) return
  const r = anchor.getBoundingClientRect(), win = anchor.ownerDocument.defaultView!
  tip.style.position = 'fixed'
  tip.style.zIndex = '1100'
  tip.style.left = '0px'
  tip.style.top = '0px'
  tip.style.bottom = 'auto'
  // measure after it is displayed by :hover/:focus
  win.requestAnimationFrame(() => {
    const w = tip.offsetWidth, h = tip.offsetHeight
    const left = Math.max(8, Math.min(r.left, win.innerWidth - w - 8))
    const below = r.bottom + 6 + h <= win.innerHeight - 8 || r.top - 6 - h < 8
    tip.style.left = `${left}px`
    tip.style.top = `${below ? r.bottom + 6 : r.top - 6 - h}px`
  })
}

export function installFloatingTips(win: Window = window) {
  const on = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.(SEL)
    if (a) place(a)
  }
  win.document.addEventListener('mouseover', on, true)
  win.document.addEventListener('focusin', on, true)
}

// ---------- styled replacements for native title="" tooltips ----------
// Any element with a title gets our own tooltip instead of the browser's plain one. The title text is moved
// to data-tip (so the browser doesn't show its own) and laid out: first line as a heading ("Name · detail"
// splits into name + muted detail), "From …" lines as sources, "ADV<tab>Rage" as a roll tag and where it's from,
// the rest as body paragraphs.
// A worked-out number has its parts in data-calc instead (calcTip.ts): they're listed under it like a sum.
let box: HTMLDivElement | null = null
let current: Element | null = null
let timer = 0

const marked = (line: string) => tipParts(line).map(({ text, as }) => {
  if (!as) return text
  const e = document.createElement(as === 'strong' ? 'strong' : 'span'); e.textContent = text
  if (as === 'kw') e.className = 'ttip-kw'
  return e
})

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
      } else if (line.includes('\t')) {
        const [tag, from] = line.split('\t')
        const t = document.createElement('span'); t.textContent = tag
        t.className = `adv-tag ${tag === 'ADV' ? '' : tag === 'DIS' ? 'dis' : tag === 'FAIL' ? 'fail' : 'bonus'}`
        row.className = 'ttip-body ttip-mod'; row.append(t, from)
      } else if (/^(From|from|Set on|Added on)\b/.test(line)) {
        row.className = 'ttip-src'; row.textContent = line
      } else {
        row.className = 'ttip-body'; row.append(...marked(line))
      }
      if (j === 0 && i > 0) row.classList.add('ttip-gap')
      el.append(row)
    })
  })
}

function renderCalc(t: CalcTip) {
  const el = (cls: string, ...inside: (Node | string)[]) => { const d = document.createElement('div'); d.className = cls; d.append(...inside); return d }
  const row = (r: CalcRow) => {
    const what = el('calc-what', r.label)
    if (r.sub) { const s = document.createElement('small'); s.textContent = r.sub; what.append(s) }
    return [el(`calc-n ${r.cls ?? ''}`, r.n), what]
  }
  box!.replaceChildren(el('calc-head', el('calc-name', t.head), el('calc-total', t.total)), el('calc-rows', ...t.rows.flatMap(row)))
  if (t.rolled?.length) box!.append(el('calc-rows calc-rolled', ...t.rolled.flatMap(row)))
  // worked out only when it's shown; a roll that always comes to the same has nothing to say
  const d = t.roll && exprDist(t.roll.expr)
  if (d && d.max > d.min) {
    const stat = (name: string, v: string) => { const s = document.createElement('span'), b = document.createElement('b'); b.textContent = v; s.append(`${name} `, b); return s }
    if (t.roll!.how) box!.append(el('calc-how', t.roll!.how))
    box!.append(el('tip-stats', stat('Average', String(+d.mean.toFixed(2))), stat('SD', d.sd.toFixed(2)), stat('Range', `${d.min}–${d.max}`)))
  }
  if (t.note) box!.append(el('ttip-src', t.note))
}

function show(anchor: Element) {
  const calc = anchor.getAttribute('data-calc'), text = anchor.getAttribute('data-tip')
  if (!calc && !text) return
  box ??= Object.assign(document.createElement('div'), { className: 'ttip', role: 'tooltip' })
  const win = anchor.ownerDocument.defaultView!
  if (box.ownerDocument !== anchor.ownerDocument || !box.isConnected) anchor.ownerDocument.body.append(box)
  box.classList.toggle('calc-tip', !!calc)
  if (calc) renderCalc(JSON.parse(calc)); else render(text!)
  // data-tip-href: a "read more" link (the tip stays open while the pointer is on it, so it can be clicked)
  const href = anchor.getAttribute('data-tip-href')
  box.classList.toggle('has-link', !!href)
  if (href) {
    const a = document.createElement('a')
    a.className = 'ttip-link'; a.href = href; a.target = '_blank'; a.rel = 'noreferrer'
    a.textContent = `${anchor.getAttribute('data-tip-label') ?? 'Open on D&D Beyond'} ↗`
    box.append(a)
  }
  box.style.display = 'block'
  box.style.left = '0px'; box.style.top = '0px'
  const r = anchor.getBoundingClientRect()
  const w = box.offsetWidth, h = box.offsetHeight
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, win.innerWidth - w - 8))
  const below = r.bottom + 8 + h <= win.innerHeight - 8 || r.top - 8 - h < 8
  box.style.left = `${left}px`
  box.style.top = `${below ? r.bottom + 8 : r.top - 8 - h}px`
  box.dataset.side = below ? 'below' : 'above'
  // a window about as low as the bar in it: beside what it's about, as there's no room above or below
  const low = win !== window && r.bottom + 8 + h > win.innerHeight && r.top - 8 - h < 0
  box.classList.toggle('beside', low)
  if (low) {
    const toRight = win.innerWidth - r.right > r.left
    box.style.top = '4px'
    box.style.left = toRight ? `${r.right + 8}px` : `${Math.max(4, r.left - 8 - box.offsetWidth)}px`
  }
}

function hide() {
  clearTimeout(timer); clearTimeout(hideTimer); current = null
  if (box) box.style.display = 'none'
}

let hideTimer = 0
function onOver(e: Event) {
  const tgt = e.target as Element | null
  if (box && tgt && box.contains(tgt)) { clearTimeout(hideTimer); return }   // on the tip itself: keep it open
  const a = tgt?.closest?.('[title], [data-tip], [data-calc]') ?? null
  if (a && a === current) { clearTimeout(hideTimer); return }
  // a tip with a link stays a moment so the pointer can travel from its anchor onto it, even across other
  // elements that have tips of their own; reaching the tip keeps it open
  const linger = !!current && !!box && box.classList.contains('has-link') && box.style.display === 'block'
  if (linger) {
    clearTimeout(hideTimer)
    hideTimer = window.setTimeout(() => { hide(); if (a?.isConnected && a.matches(':hover')) onOver({ target: a } as unknown as Event) }, 450)
    return
  }
  hide()
  if (!a || a.closest('.ttip:not(.rich-tip)')) return
  const t = a.getAttribute('title')
  if (t != null) {
    a.removeAttribute('title')
    if (t) a.setAttribute('data-tip', t); else a.removeAttribute('data-tip')
    if (t && !a.hasAttribute('aria-label') && !a.textContent?.trim()) a.setAttribute('aria-label', t.split('\n')[0])
  }
  if (!a.getAttribute('data-tip') && !a.getAttribute('data-calc')) return
  current = a
  timer = window.setTimeout(() => current === a && a.isConnected && show(a), 220)
}

export function installTitleTips(win: Window = window) {
  win.document.addEventListener('mouseover', onOver, true)
  win.document.addEventListener('mousedown', (e) => { if (!(box && box.contains(e.target as Node))) hide() }, true)
  // a tap's own mousedown hides the tip, so a tapped roll tag shows it again
  win.document.addEventListener('click', (e) => {
    if ((e as PointerEvent).pointerType !== 'mouse' && (e.target as Element | null)?.closest?.('.roll-tags')) onOver(e)
  }, true)
  // numbers explain themselves to the keyboard too
  win.document.addEventListener('focusin', (e) => { if ((e.target as Element).matches?.('[data-calc]:focus-visible')) onOver(e) }, true)
  win.document.addEventListener('focusout', (e) => { if (e.target === current) hide() }, true)
  win.document.addEventListener('scroll', hide, true)
  win.addEventListener('blur', hide)
}
