// Formatted text (notes, backstory, the journal) can come from another player or an imported file, so only what the
// editor itself can make gets through, both when text is saved and when it's shown.

const TAGS = new Set(['A', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DIV', 'EM', 'FONT', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'I', 'IMG', 'LI', 'OL', 'P', 'PRE', 'S',
  'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'U', 'UL'])
/** Removed with everything inside them. Any other tag that isn't allowed is taken off and its text kept. */
const GONE = 'script, style, iframe, object, embed, svg, math, template, link, meta, base, title, noscript, form, input, button, textarea, select, audio, video, source, canvas'
const STYLES = new Set(['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align',
  'line-height', 'list-style-type', 'vertical-align', 'white-space', 'width', 'height', 'float', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-collapse'])
/** Only for pictures placed behind or in front of the text. */
const PLACED = new Set(['position', 'left', 'top', 'z-index'])

function styleOf(el: HTMLElement): string {
  const placed = el.tagName === 'IMG' && /^(behind|front)$/.test(el.dataset.layer ?? '')
  const out: string[] = []
  for (const part of (el.getAttribute('style') ?? '').split(';')) {
    const at = part.indexOf(':')
    if (at < 0) continue
    const name = part.slice(0, at).trim().toLowerCase(), value = part.slice(at + 1).trim()
    if (!value || /[\\<>@]|url\s*\(|expression|image|var\s*\(|\/\*/i.test(value)) continue
    if (/^(margin|left|top)/.test(name) && value.includes('-')) continue // can't be pulled out over the rest of the page
    if (STYLES.has(name)) out.push(`${name}: ${value}`)
    else if (placed && PLACED.has(name) && (name !== 'position' || value === 'absolute') && (name !== 'z-index' || /^(-1|[0-2])$/.test(value))) out.push(`${name}: ${value}`)
  }
  return out.join('; ') + (out.length ? ';' : '')
}

function attributes(el: HTMLElement) {
  const keep = new Map<string, string>()
  const take = (name: string, ok: RegExp) => { const v = el.getAttribute(name); if (v !== null && ok.test(v)) keep.set(name, v) }
  const style = styleOf(el)
  if (style) keep.set('style', style)
  if (el.tagName === 'IMG') {
    take('data-img', /^[\w-]+$/); take('data-orig', /^[\w-]+$/); take('data-crop', /^[\d.,-]+$/); take('data-drawing', /^1$/); take('data-layer', /^(behind|front)$/)
    take('alt', /^/); take('width', /^\d+%?$/); take('height', /^\d+%?$/)
    // the app's own pictures are looked up by data-img, so their src is never saved
    if (!keep.has('data-img')) { take('src', /^(https?:|data:image\/(png|jpe?g|gif|webp);)/i); keep.set('referrerpolicy', 'no-referrer') }
  }
  if (el.tagName === 'A') { take('href', /^https?:\/\//i); if (keep.has('href')) { keep.set('target', '_blank'); keep.set('rel', 'noopener noreferrer') } }
  if (el.tagName === 'FONT') { take('color', /^[#\w(),.% ]+$/); take('face', /^[\w ,"'-]+$/); take('size', /^[+-]?\d$/) }
  if (el.tagName === 'TD' || el.tagName === 'TH') { take('colspan', /^\d{1,2}$/); take('rowspan', /^\d{1,2}$/) }
  for (const a of [...el.attributes]) el.removeAttribute(a.name)
  for (const [k, v] of keep) el.setAttribute(k, v)
}

/** A copy of some html that can safely be put on the page. Nothing in it runs or loads while it's being checked. */
export function cleanHtml(html: string): string {
  if (!/[<&]/.test(html)) return html
  const body = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body
  body.querySelectorAll(GONE).forEach((n) => n.remove())
  for (const el of [...body.querySelectorAll<HTMLElement>('*')]) {
    if (TAGS.has(el.tagName)) attributes(el)
    else el.replaceWith(...el.childNodes)
  }
  const walk = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_COMMENT), comments: Node[] = []
  while (walk.nextNode()) comments.push(walk.currentNode)
  comments.forEach((c) => (c as Comment).remove())
  return body.innerHTML
}
export const htmlText = (html: string) => new DOMParser().parseFromString(`<body>${html}`, 'text/html').body.textContent ?? ''
