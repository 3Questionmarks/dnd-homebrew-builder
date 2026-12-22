// Reads the small part of Markdown that HOSTING.md uses, so the site and GitHub show the same guide:
// headings, paragraphs, lists, ``` blocks, **bold**, `code` and [links](…). Each list item and paragraph is on one line.

export type Block = { kind: 'p' | 'code'; text: string } | { kind: 'ul' | 'ol'; items: string[] } | { /** <!-- copy-setup-sql --> */ kind: 'sql' }
export interface Section { title: string; blocks: Block[] }
export type Piece = { text: string; kind?: 'b' | 'code' } | { text: string; href: string }

export function readGuide(md: string): Section[] {
  const out: Section[] = []
  const lines = md.replaceAll('\r', '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], blocks = out.at(-1)?.blocks
    const head = /^#+ (.+)/.exec(line)
    if (head) { out.push({ title: head[1], blocks: [] }); continue }
    if (!blocks || !line.trim()) continue
    if (line === '<!-- copy-setup-sql -->') { blocks.push({ kind: 'sql' }); continue }
    if (line.startsWith('```')) {
      const from = ++i
      while (i < lines.length && !lines[i].startsWith('```')) i++
      blocks.push({ kind: 'code', text: lines.slice(from, i).join('\n') })
      continue
    }
    const item = /^(-|\d+\.) (.+)/.exec(line)
    if (!item) { blocks.push({ kind: 'p', text: line }); continue }
    const kind = item[1] === '-' ? 'ul' : 'ol', last = blocks.at(-1)
    if (last?.kind === kind) last.items.push(item[2])
    else blocks.push({ kind, items: [item[2]] })
  }
  return out
}

export const pieces = (text: string): Piece[] => text.split(/(\*\*.+?\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).filter(Boolean).map((t) => {
  const link = /^\[(.+)\]\((.+)\)$/.exec(t)
  if (link) return { text: link[1], href: link[2] }
  if (/^\*\*.+\*\*$/.test(t)) return { text: t.slice(2, -2), kind: 'b' }
  if (/^`.+`$/.test(t)) return { text: t.slice(1, -1), kind: 'code' }
  return { text: t }
})
