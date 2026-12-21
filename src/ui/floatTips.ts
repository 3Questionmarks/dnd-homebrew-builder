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
