import { colorDamage } from './DmgText'
import { partsTip } from './calcTip'
// Renders content text with:
//   {formula} or {formula|label}  -> calculated value (raw view shows the label/formula)
//   1d10 + {level|fighter level}  -> highlighted dice; hover for the breakdown, click to roll
//   [action]Dash[/action], [a]Dash[/a], [condition=prone]knocked down[/condition] -> hoverable glossary keyword
import { createContext, Fragment, useContext, useState, type ReactNode } from 'react'
import { originOf, type TextPart } from '../engine/featureText'
import { DAMAGE_TYPES } from '../engine/dice'
import { splitFormula, worded } from '../engine/formula'
import type { Computed, ResolvedFeature } from '../engine/compute'
import type { GlossaryEntry, Registry } from '../engine/types'

export interface RichCtxValue {
  reg: Registry
  comp?: Computed
  roll?: (expr: string, label: string) => void
  /** show rule text as the book words it, without filling in this character's numbers */
  bookText?: boolean
  /** the type of damage dice whose own words don't say it */
  damage?: string
}
export const RichCtx = createContext<RichCtxValue | null>(null)

/** Text of the feature with this key: `level` in a class's features is the level in that class. No key: the character's own numbers. */
export function AtFeature({ k, children }: { k?: string; children: ReactNode }) {
  const ctx = useContext(RichCtx)
  return <RichCtx.Provider value={ctx && { ...ctx, comp: ctx.comp?.at(k) }}>{children}</RichCtx.Provider>
}

/** Text about something that deals this type of damage: dice such as "the damage increases by 1d6" take its colour. */
export function DamageOf({ type, children }: { type?: string; children: ReactNode }) {
  const ctx = useContext(RichCtx)
  return type ? <RichCtx.Provider value={ctx && { ...ctx, damage: type }}>{children}</RichCtx.Provider> : <>{children}</>
}

const REGAINS = /\b(?:regain|restore)\w*\b[^.\n]*\bHit Points\b[^.\n]*$|\bhealing\b[^.\n]*$/i
/** The damage type of dice in a sentence: the word after them, "heal" for healing, or `own` when it's still about damage. */
export function diceType(before: string, after: string, own?: string) {
  const said = new RegExp(`^\\s+(${DAMAGE_TYPES.join('|')})\\b`, 'i').exec(after)?.[1]
  if (!said && !/^\s*(?:extra )?damage/i.test(after) && !/\bdamage\b[^.\n]*$/i.test(before) && (REGAINS.test(before) ? !/^\s*(minutes|hours|rounds|days|feet)/i.test(after) : /\b(?:regain|restore)\w*\b[^.\n]*$/i.test(before) && /^\s*Hit Points\b/i.test(after))) return 'heal'
  return said?.toLowerCase() ?? (own && /\bdamage\b[^.\n]*$/i.test(before) && !/^\s*(Hit Points|minutes|hours|rounds|days|feet)/i.test(after) ? own : undefined)
}

/** A feature's text, each part with the numbers of the feature it's from. */
export function PartsText({ parts, damage }: { parts: TextPart[]; damage?: string }) {
  return <DamageOf type={damage}>{parts.map((p, i) => <div key={i} className="rich-part"><AtFeature k={p.key}><RichDoc text={p.text} /></AtFeature></div>)}</DamageOf>
}

export const TAG_ALIASES: Record<string, string> = { a: 'action', c: 'condition', r: 'rule', d: 'damage', s: 'sense', sk: 'skill' }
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

// keyword | dice group | formula | **highlight**
const TOKEN = /\[(\w+)(?:=([^\]]+))?\]([\s\S]*?)\[\/\1\]|((?<![A-Za-z0-9])(?:\d+|\{[^}]+\})?d\d+(?:\s*[+-]\s*(?:\d+(?!d)|\{[^}]+\}))*)|\{([^}]+)\}|\*\*([^*]+)\*\*/g

/** Average, spread and range of a dice expression like "1d10+4" or "2d6 - 1". */
export function diceStats(expr: string) {
  let mean = 0, varr = 0, min = 0, max = 0
  for (const t of expr.replace(/\s+/g, '').match(/[+-]?[^+-]+/g) ?? []) {
    const sign = t.startsWith('-') ? -1 : 1
    const m = t.replace(/^[+-]/, '').match(/^(\d*)d(\d+)$/)
    if (m) {
      const n = +(m[1] || 1), s = +m[2]
      mean += sign * n * (s + 1) / 2
      varr += n * (s * s - 1) / 12
      if (sign > 0) { min += n; max += n * s } else { min -= n * s; max -= n }
    } else if (!isNaN(+t)) { mean += +t; min += +t; max += +t }
  }
  return { mean, sd: Math.sqrt(varr), min, max }
}

/** Formatting written as tags: [i]italic[/i], [color=#d9534f]…, [spoiler]…, [link=https://…]… */
export const FORMATS = new Set(['b', 'i', 'u', 'strike', 'color', 'big', 'small', 'spoiler', 'link'])
/** a colour that's safe to put in a style: a name or a hex code */
const safeColor = (c?: string) => (c && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(c.trim()) ? c.trim() : undefined)
function Format({ tag, arg, text, raw }: { tag: string; arg?: string; text: string; raw: boolean }) {
  const [shown, setShown] = useState(false)
  const inner = <RichText text={text} raw={raw} />
  switch (tag) {
    case 'b': return <strong>{inner}</strong>
    case 'i': return <em>{inner}</em>
    case 'u': return <u>{inner}</u>
    case 'strike': return <s>{inner}</s>
    case 'color': return <span style={{ color: safeColor(arg) }}>{inner}</span>
    case 'big': return <span className="rich-big">{inner}</span>
    case 'small': return <span className="rich-small">{inner}</span>
    case 'spoiler': return <span className={`rich-spoiler ${shown ? 'shown' : ''}`} role="button" tabIndex={0} title={shown ? undefined : 'Spoiler: click to show'}
      onClick={(e) => { e.stopPropagation(); setShown(!shown) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShown(!shown) } }}>{inner}</span>
    case 'link': {
      // only web links: never javascript: or anything else that runs
      const href = arg?.trim() ?? (/^https?:\/\//.test(text.trim()) ? text.trim() : '')
      return /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{inner}</a> : inner
    }
  }
  return inner
}

export function RichText({ text, raw = false }: { text?: string; raw?: boolean }) {
  const ctx = useContext(RichCtx)
  if (!text) return null
  if (!ctx) return <>{text}</>
  const { reg, comp, roll } = ctx
  // "Fill in your numbers" off: rule text reads exactly as the book does
  if (ctx.bookText) raw = true
  const ev = (f: string) => (comp ? comp.evalF(f) : NaN)
  const conv = (t: string) => (comp ? comp.units.text(t) : t)
  const out: ReactNode[] = []
  let last = 0
  let i = 0
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) out.push(<Fragment key={`t${last}`}>{colorDamage(conv(text.slice(last, m.index)), true)}</Fragment>)
    last = m.index! + m[0].length
    const key = i++
    if (m[1] && FORMATS.has(m[1].toLowerCase())) out.push(<Format key={key} tag={m[1].toLowerCase()} arg={m[2]} text={m[3]} raw={raw} />)
    else if (m[1]) {
      // keyword
      const g = lookupGlossary(reg, m[1], m[3], m[2])
      out.push(
        <span key={key} className={`kw ${g ? '' : 'missing'}`} tabIndex={0}>
          {m[3]}
          <span className="tip" role="tooltip">
            {g ? <>
              <strong>{g.name}</strong> <span className="tip-cat">{g.category}</span>
              <span className="tip-body"><RichDoc text={g.description} /></span>
              {g.book && <span className="tip-src">
                <SourceSuffix book={g.book} page={g.page}
                  link={glossLink(g)} />
              </span>}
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
      const stats = diceStats(expr), typ = diceType(text.slice(0, m.index), text.slice(last), ctx?.damage)
      out.push(
        <span key={key} className={`dice ${roll ? 'rollable' : ''} ${typ ? `dmg-${typ}` : ''}`} tabIndex={0}
          onClick={(e) => { if (roll && comp) { e.stopPropagation(); e.preventDefault(); roll(expr, calc) } }}>
          {shown}
          <span className="tip" role="tooltip">
            {hasFormula && !comp ? <strong>{shown}</strong> : hasFormula ? <><strong>{calc}</strong><span className="tip-body">{explain}</span></> : <strong>{calc}</strong>}
            {!isNaN(stats.mean) && <span className="tip-stats">
              <span>Average <b>{+stats.mean.toFixed(2)}</b></span>
              <span>SD <b>{stats.sd.toFixed(2)}</b></span>
              <span>Range <b>{stats.min}–{stats.max}</b></span>
            </span>}
            {roll && comp && <span className="tip-src">Click to roll</span>}
          </span>
        </span>,
      )
    } else if (m[6]) {
      out.push(<mark key={key} className="hl"><RichText text={m[6]} raw={raw} /></mark>)
    } else if (m[5]) {
      const { f, label, tpl } = splitFormula(m[5])
      const v = ev(f)
      const filled = conv(worded(v, tpl))
      const parts = comp && !isNaN(v) ? comp.explainF(f) : []
      if (parts.length) out.push(
        <span key={key} className={`calc ${raw ? 'book' : ''}`} tabIndex={0} {...partsTip(label && /[a-z]/i.test(label) ? label.charAt(0).toUpperCase() + label.slice(1) : 'Worked out', v, parts)}>{raw ? (label ?? f) : filled}</span>,
      )
      else out.push(
        <span key={key} className={`calc ${raw ? 'book' : ''}`} tabIndex={0}>
          {raw || isNaN(v) ? (label ?? f) : filled}
          <span className="tip" role="tooltip">
            <strong>{isNaN(v) ? (label ?? f) : filled}</strong>
            {label && <span className="tip-body">Book: “{label}”</span>}
            <span className="tip-src">Worked out: {f} = {isNaN(v) ? '?' : v}</span>
          </span>
        </span>,
      )
    }
  }
  if (last < text.length) out.push(<Fragment key={`t${last}`}>{colorDamage(conv(text.slice(last)), true)}</Fragment>)
  return <>{out}</>
}

/** True when the text has anything that changes between calculated and raw view. */
export const hasFormulas = (text?: string) => !!text && /\{[^}]+\}/.test(text)

export function bookLabel(reg: Registry, book?: string) {
  if (!book) return ''
  return reg.rules.books?.find((b) => b.name === book)?.abbr ?? book
}

/** D&D Beyond-style anchor for a heading: keep letters and digits only ("Level 1: Rage" -> "Level1Rage"). */
export const anchorOf = (heading: string) => heading.replace(/[^A-Za-z0-9]/g, '')

/** D&D Beyond link for a glossary entry: its own `link`, or the PHB Rules Glossary anchor when the entry comes from there. */
export function glossLink(g: { name: string; category?: string; book?: string; page?: number | string; link?: string }) {
  if (g.link) return g.link
  if (!g.book?.startsWith("Player's Handbook")) return undefined
  if (g.page && Number(g.page) < 615) return undefined   // PHB PDF p. 615+ is the Rules Glossary chapter
  return `rules-glossary#${anchorOf(g.name)}${g.category === 'condition' ? 'Condition' : g.category === 'action' ? 'Action' : ''}`
}

/** A feature's link: its own, or its parent's page with a "#Level<N><Name>" anchor (class/subclass features). */
export function featureLink(parentLink: string | undefined, f: { name: string; level?: number; link?: string }, levelled: boolean) {
  if (f.link) return f.link
  if (!parentLink) return undefined
  if (!levelled) return parentLink
  const pageOnly = parentLink.split('#')[0]
  return `${pageOnly}#${anchorOf(`Level ${f.level ?? 1}: ${f.name}`)}`
}

export function refUrl(reg: Registry, book?: string, link?: string) {
  const base = reg.rules.books?.find((b) => b.name === book)?.url
  if (!base || !link) return undefined
  return /^https?:/.test(link) ? link : `${base.replace(/\/$/, '')}/${link.replace(/^\//, '')}`
}

export function SourceSuffix({ book, page, extra, link }: { book?: string; page?: number | string; extra?: string; link?: string }) {
  const ctx = useContext(RichCtx)
  if (!ctx || (!book && !extra)) return null
  const ref = book && `${bookLabel(ctx.reg, book)}${page ? ` p. ${page}` : ''}`
  const url = refUrl(ctx.reg, book, link)
  return (
    <span className="src-suffix" title={book}>
      {extra}{extra && ref ? ' · ' : ''}
      {ref && (url
        ? <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={`Open in ${book} on D&D Beyond`}>{ref} ↗</a>
        : ref)}
    </span>
  )
}

/** Where a character's feature is from: "1st-level Fighter feature · PHB p. 157". */
export const FeatureSource = ({ f }: { f: ResolvedFeature }) => <SourceSuffix book={f.parent?.book} page={f.feature.page} extra={originOf(f)} link={featureLink(f.parent?.link, f.feature, !!f.parent?.levelled)} />

/**
 * Longer text with tables: lines starting with "| " are table rows (cells split by " | "), and the first
 * row of each run is the header. Everything else renders as RichText.
 *   | 1d100 | Effect
 *   | 01–20 | You cast a spell…
 */
export function RichDoc({ text, raw }: { text?: string; raw?: boolean }) {
  if (!text) return null
  const blocks: { table?: string[][]; text?: string; bullet?: boolean; num?: string; head?: boolean; line?: boolean }[] = []
  for (const line of text.split('\n')) {
    const last = blocks[blocks.length - 1]
    if (line.startsWith('| ')) {
      const cells = line.slice(2).split(' | ').map((c) => c.trim())
      if (last?.table) last.table.push(cells)
      else blocks.push({ table: [cells] })
    } else if (!line.trim()) blocks.push({})                       // a blank line ends the paragraph
    else if (/^\s*-{3,}\s*$/.test(line)) blocks.push({ line: true }, {})   // --- a line across
    else if (/^#{1,3} /.test(line)) blocks.push({ text: line.replace(/^#+ /, ''), head: true }, {})
    else if (/^\s*\d+[.)] /.test(line)) blocks.push({ text: line.replace(/^\s*\d+[.)] /, ''), num: line.match(/\d+/)![0] }, {})
    else if (/^\s*• /.test(line)) blocks.push({ text: line.replace(/^\s*• /, ''), bullet: true }, {})
    else if (last && last.text !== undefined && !last.bullet) last.text += '\n' + line
    else blocks.push({ text: line })
  }
  return (
    <>
      {blocks.filter((b) => b.table || b.line || b.text?.trim()).map((b, i) => b.line ? <hr key={i} className="rich-line" /> : b.head ? <h4 key={i} className="rich-head"><RichText text={b.text!} raw={raw} /></h4> : b.table ? (
        <table key={i} className="rich-table">
          {b.table.length > 1 && <thead><tr>{b.table[0].map((c, j) => <th key={j}>{c.replace(/\[(\w+)[^\]]*\]([\s\S]*?)\[\/\1\]/g, "$2")}</th>)}</tr></thead>}
          <tbody>
            {b.table.slice(b.table.length > 1 ? 1 : 0).map((r, k) => (
              <tr key={k}>{r.map((c, j) => <td key={j}><RichText text={c} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div key={i} className={b.bullet ? 'rich-text-block rich-bullet' : b.num ? 'rich-text-block rich-bullet rich-num' : 'rich-text-block'} data-n={b.num}><RichText text={b.text!.replace(/^\n+|\n+$/g, '')} raw={raw} /></div>
      ))}
    </>
  )
}

/** Hover-tip props for a condition chip: "Name · Condition", why it's on, its rule text, and a working PHB link. */
export function conditionTip(reg: Registry, id: string, from?: string[]) {
  const g = reg.glossary[`condition:${id}`]
  const name = g?.name ?? id
  const url = g ? refUrl(reg, g.book, glossLink(g)) : undefined
  return {
    title: [`${name} · Condition`, from?.length ? `From ${from.join(', ')}` : undefined, g?.description].filter(Boolean).join('\n'),
    'data-tip-href': url,
    'data-tip-label': g?.page ? `PHB p. ${g.page} · Rules Glossary` : 'Rules Glossary',
  }
}

/** Hover-tip props for an effect chip (Bloodied, Hasted…): "Name · Effect", why it's on, its text, and its D&D Beyond link. */
export function effectTip(reg: Registry, d: { name: string; description?: string; link?: string; page?: number }, why?: string, extra?: string) {
  const url = d.link ? refUrl(reg, "Player's Handbook (2024)", d.link) : undefined
  return {
    title: [`${d.name} · Effect`, why, d.description, extra].filter(Boolean).join('\n'),
    'data-tip-href': url,
    'data-tip-label': d.page ? `PHB p. ${d.page}` : 'Open on D&D Beyond',
  }
}
