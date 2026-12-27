// Content text in a hover tip: the marks RichText turns into keywords, bold text and numbers.
export interface TipPart { text: string; as?: 'strong' | 'kw' }

const MARK = /\[(\w+)(?:=[^\]]+)?\]([\s\S]*?)\[\/\1\]|\{([^}]+)\}|\*\*([^*]+)\*\*/g

/** A tip can't be hovered itself, so a keyword only stands out, and a formula shows the book's words for it. */
export function tipParts(line: string): TipPart[] {
  const out: TipPart[] = []
  let last = 0
  for (const m of line.matchAll(MARK)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index) })
    last = m.index + m[0].length
    if (m[3]) { const [formula, words] = m[3].split(/(?<!\|)\|(?!\|)/); out.push({ text: (words ?? formula).trim() }) }
    else out.push(m[4] ? { text: m[4], as: 'strong' } : { text: m[2], as: 'kw' })
  }
  if (last < line.length) out.push({ text: line.slice(last) })
  return out
}
