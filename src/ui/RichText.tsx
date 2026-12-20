// Renders content text with:
//   {formula} or {formula|label}  -> calculated value (raw view shows the label/formula)
//   1d10 + {level|fighter level}  -> highlighted dice; hover for the breakdown, click to roll
//   [action]Dash[/action], [a]Dash[/a], [condition=prone]knocked down[/condition] -> hoverable glossary keyword
import { createContext, useContext, type ReactNode } from 'react'
import type { Computed } from '../engine/compute'
import type { GlossaryEntry, Registry } from '../engine/types'

export interface RichCtxValue {
  reg: Registry
  comp?: Computed
  roll?: (expr: string, label: string) => void
}
export const RichCtx = createContext<RichCtxValue | null>(null)

const TAG_ALIASES: Record<string, string> = { a: 'action', c: 'condition', r: 'rule', d: 'damage', s: 'sense', sk: 'skill' }
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

export function lookupGlossary(reg: Registry, tag: string, text: string, id?: string): GlossaryEntry | undefined {
  const cat = TAG_ALIASES[tag] ?? tag
  const key = slug(id ?? text)
  const all = Object.values(reg.glossary)
  const match = (g: GlossaryEntry) => slug(g.name) === key || (g.aliases ?? []).some((a) => slug(a) === key)
  // singular fallback: "opportunity attacks" -> "opportunity attack"
  const single = (g: GlossaryEntry) => key.endsWith('s') && slug(g.name) === key.slice(0, -1)
  return reg.glossary[`${cat}:${key}`] ?? all.find((g) => g.category === cat && match(g)) ?? all.find(match)
    ?? all.find((g) => g.category === cat && single(g)) ?? all.find(single)
}

// keyword | dice group | formula
const TOKEN = /\[(\w+)(?:=([^\]]+))?\]([\s\S]*?)\[\/\1\]|((?<![A-Za-z0-9])(?:\d+|\{[^}]+\})?d\d+(?:\s*[+-]\s*(?:\d+(?!d)|\{[^}]+\}))*)|\{([^}]+)\}/g

function splitFormula(inner: string) {
  const [f, label] = inner.split('|')
  return { f: f.trim(), label: label?.trim() }
}

export function RichText({ text, raw = false }: { text?: string; raw?: boolean }) {
  const ctx = useContext(RichCtx)
  if (!text) return null
  if (!ctx) return <>{text}</>
  const { reg, comp, roll } = ctx
  const ev = (f: string) => (comp ? comp.evalF(f) : NaN)
  const out: ReactNode[] = []
  let last = 0
  let i = 0
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    last = m.index! + m[0].length
    const key = i++
    if (m[1]) {
      // keyword
      const g = lookupGlossary(reg, m[1], m[3], m[2])
      out.push(
        <span key={key} className={`kw ${g ? '' : 'missing'}`} tabIndex={0}>
          {m[3]}
          <span className="tip" role="tooltip">
            {g ? <>
              <strong>{g.name}</strong> <span className="tip-cat">{g.category}</span>
              <span className="tip-body"><RichText text={g.description} /></span>
              {g.book && <span className="tip-src">{bookLabel(reg, g.book)}{g.page ? `, p. ${g.page}` : ''}</span>}
            </> : <>No glossary entry for "{m[2] ?? m[3]}" ({TAG_ALIASES[m[1]] ?? m[1]}). Add one in content/glossary.yaml.</>}
          </span>
        </span>,
      )
    } else if (m[4]) {
      // dice group: compute each {formula}
      const parts: { calc: string; rawText: string; explain: string }[] = []
      let expr = ''
      for (const pm of m[4].matchAll(/\{([^}]+)\}|[^{]+/g)) {
        if (pm[1]) {
          const { f, label } = splitFormula(pm[1])
          const v = ev(f)
          expr += String(v)
          parts.push({ calc: String(v), rawText: label ?? f, explain: `${label ?? f} (${v})` })
        } else {
          expr += pm[0]
          parts.push({ calc: pm[0], rawText: pm[0], explain: pm[0] })
        }
      }
      const calc = parts.map((p) => p.calc).join('').replace(/\+\s*-/g, '- ')
      const shown = raw ? parts.map((p) => p.rawText).join('') : calc
      const explain = parts.map((p) => p.explain).join('')
      const hasFormula = parts.some((p) => p.calc !== p.rawText)
      out.push(
        <span key={key} className={`dice ${roll ? 'rollable' : ''}`} tabIndex={0}
          onClick={(e) => { if (roll && comp) { e.stopPropagation(); e.preventDefault(); roll(expr.replace(/\s+/g, ''), calc) } }}>
          {shown}
          <span className="tip" role="tooltip">
            {hasFormula ? <><strong>{calc}</strong><span className="tip-body">{explain}</span></> : <strong>{calc}</strong>}
            {roll && comp && <span className="tip-src">Click to roll</span>}
          </span>
        </span>,
      )
    } else if (m[5]) {
      const { f, label } = splitFormula(m[5])
      const v = ev(f)
      out.push(
        <span key={key} className="calc" tabIndex={0}>
          {raw || isNaN(v) ? (label ?? f) : v}
          <span className="tip" role="tooltip"><strong>{v}</strong><span className="tip-body">{label ?? f}{label ? ` = ${f}` : ''}</span></span>
        </span>,
      )
    }
  }
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}

/** True when the text has anything that changes between calculated and raw view. */
export const hasFormulas = (text?: string) => !!text && /\{[^}]+\}/.test(text)

export function bookLabel(reg: Registry, book?: string) {
  if (!book) return ''
  return reg.rules.books?.find((b) => b.name === book)?.abbr ?? book
}

export function SourceSuffix({ book, page, extra }: { book?: string; page?: number | string; extra?: string }) {
  const ctx = useContext(RichCtx)
  if (!ctx || (!book && !extra)) return null
  const label = [extra, book && `${bookLabel(ctx.reg, book)}${page ? ` p. ${page}` : ''}`].filter(Boolean).join(' · ')
  return <span className="src-suffix" title={book}>{label}</span>
}
