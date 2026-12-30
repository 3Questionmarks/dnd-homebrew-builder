// Pieces the homebrew editor's forms are made of, the same for every kind of homebrew.
import { AddMenu, type MenuItem } from './AddMenu'
import { useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { slug } from '../../engine/compute'
import { tagOf } from '../../engine/brew/tooltip'
import type { GlossaryEntry, Registry } from '../../engine/types'
import { FORMATS, lookupGlossary, RichCtx, RichDoc } from '../RichText'

const MARK = /\[(\w+)(?:=([^\]]+))?\]([\s\S]*?)\[\/\1\]/g
/** the tooltip marks in some text, including those inside formatting ([i][c]Prone[/c][/i]) */
const marks = (t: string): RegExpMatchArray[] => [...t.matchAll(MARK)].flatMap((m) => (FORMATS.has(m[1].toLowerCase()) ? marks(m[3]) : [m]))

export function Section({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return <section className="brew-sec"><header><h3>{title}</h3>{sub && <small className="muted">{sub}</small>}</header>{children}</section>
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`brew-field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}</label>
}

/** One of a few, as buttons. */
export function Segments<T extends string>({ value, options, onChange, label }: { value: T | undefined; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="brew-seg" role="radiogroup" aria-label={label}>{options.map(([v, name]) => <button type="button" key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{name}</button>)}</div>
}

/** Any number of these, as chips that switch on and off. */
export function Chips({ value, options, onChange, label }: { value: string[]; options: [string, string][]; onChange: (v: string[]) => void; label: string }) {
  const on = new Set(value)
  return <div className="brew-chips" role="group" aria-label={label}>{options.map(([v, name]) => <button type="button" key={v} aria-pressed={on.has(v)} className={`chip ${on.has(v) ? 'on' : ''}`} onClick={() => onChange(on.has(v) ? value.filter((x) => x !== v) : [...value, v])}>{name}</button>)}</div>
}

const COLORS = ['#e0b440', '#d9534f', '#5fae5f', '#4a90d9', '#a66bd6', '#9a8f80']
const STYLES: [ReactNode, string, string, string][] = [
  [<b>B</b>, 'Bold', '**', '**'], [<i>I</i>, 'Italic', '[i]', '[/i]'], [<u>U</u>, 'Underline', '[u]', '[/u]'], [<s>S</s>, 'Strikethrough', '[strike]', '[/strike]'],
]
/** the tooltip menus: what the button says, the tooltips' category, and what it's for */
const TIPS: [string, string, string][] = [
  ['Rule', 'rule', 'A rule, with its tooltip: Initiative, Reaction…'],
  ['Condition', 'condition', 'A condition, with its tooltip: Prone, Frightened…'],
  ['Action', 'action', 'An action, with its tooltip: Dash, Help…'],
]
/** numbers worked out for the character, as the Number menu has them */
const NUMBERS: MenuItem[] = [
  ['prof', 'Proficiency Bonus', 'Character'], ['level', 'Level in this class', 'Character'], ['level.total', 'Character level', 'Character'],
  ['hp', 'Hit Point maximum', 'Character'], ['ac', 'Armor Class', 'Character'], ['speed', 'Speed', 'Character'], ['initiative', 'Initiative', 'Character'],
  ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map((a): [string, string, string] => [a, `${{ str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }[a]} modifier`, 'Abilities']),
  ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map((a): [string, string, string] => [`score.${a}`, `${{ str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }[a]} score`, 'Abilities']),
  ['floor(level / 2)', 'Half the class level, rounded down', 'Worked out'], ['prof * 2', 'Twice Proficiency Bonus', 'Worked out'],
  ['max(1, cha)', 'Charisma modifier, at least 1', 'Worked out'], ['level * 5', '5 times the class level', 'Worked out'],
  ['', 'Your own formula', 'Your own'],
].map(([id, name, group]) => ({ id: id || '*', name, group, hint: id ? `{${id}}` : 'Type it between { }' }))
/** a long list of tooltips in groups by first letter, so it can be gone through */
const lettered = (names: string[]) => {
  if (names.length <= 24) return () => 'All'
  const ranges = [['A', 'C'], ['D', 'F'], ['G', 'I'], ['J', 'L'], ['M', 'O'], ['P', 'R'], ['S', 'U'], ['V', 'Z']]
  return (n: string) => { const c = n[0]?.toUpperCase() ?? 'A', r = ranges.find(([a, b]) => c >= a && c <= b); return r ? `${r[0]}–${r[1]}` : 'Other' }
}

/** A description, with buttons for the markup and a preview of how it reads. */
export function TextBox({ value, onChange, rows = 6, label, placeholder }: { value: string; onChange: (v: string) => void; rows?: number; label: string; placeholder?: string }) {
  const area = useRef<HTMLTextAreaElement>(null), [preview, setPreview] = useState(false), [finding, setFinding] = useState(false)
  const reg = useContext(RichCtx)?.reg
  // marked words with no tooltip to show
  const missing = useMemo(() => !reg ? [] : [...new Set(marks(value).filter((m) => m[1] !== 'use' && !lookupGlossary(reg, m[1], m[3], m[2])).map((m) => m[2] ?? m[3]))], [value, reg])
  const insert = (text: string) => {
    const t = area.current, [s, e] = t ? [t.selectionStart, t.selectionEnd] : [value.length, value.length]
    onChange(value.slice(0, s) + text + value.slice(e))
    setFinding(false)
    requestAnimationFrame(() => { if (t) { t.focus(); t.setSelectionRange(s + text.length, s + text.length) } })
  }
  const selected = () => { const t = area.current; return t ? value.slice(t.selectionStart, t.selectionEnd).trim() : '' }
  /** put something at the start of each line picked (a list), or on lines of its own (a line across) */
  const lines = (each: (i: number) => string) => {
    const t = area.current
    if (!t) return
    const s = value.lastIndexOf('\n', t.selectionStart - 1) + 1, e0 = value.indexOf('\n', t.selectionEnd), e = e0 < 0 ? value.length : e0
    const out = value.slice(s, e).split('\n').map((l, i) => each(i) + l.replace(/^(\s*• |\s*\d+[.)] |#{1,3} )/, '')).join('\n')
    onChange(value.slice(0, s) + out + value.slice(e))
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(s, s + out.length) })
  }
  const block = (text: string) => {
    const t = area.current, at = t ? t.selectionEnd : value.length
    const before = value.slice(0, at), after = value.slice(at)
    insert(`${before && !before.endsWith('\n') ? '\n' : ''}${text}${after.startsWith('\n') ? '' : '\n'}`)
  }
  /** a tooltip around the words picked, or its own name */
  const tip1 = (g: GlossaryEntry) => {
    if (!reg) return
    const tag = tagOf(g.category), words = selected()
    insert(!words ? `[${tag}]${g.name}[/${tag}]` : lookupGlossary(reg, tag, words) === g ? `[${tag}]${words}[/${tag}]` : `[${tag}=${slug(g.name)}]${words}[/${tag}]`)
  }
  const [linking, setLinking] = useState<string | null>(null), [colouring, setColouring] = useState(false)
  const wrap = (a: string, b: string) => {
    const t = area.current
    if (!t) return
    const [s, e] = [t.selectionStart, t.selectionEnd], picked = value.slice(s, e) || (a === '{' ? 'prof' : '')
    onChange(value.slice(0, s) + a + picked + b + value.slice(e))
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(s + a.length, s + a.length + picked.length) })
  }
  return <div className="brew-text">
    <div className="brew-text-bar" role="toolbar" aria-label={`${label} markup`}>
      {STYLES.map(([face, tip, a, b]) => <button type="button" key={tip} title={tip} aria-label={tip} disabled={preview} onClick={() => wrap(a, b)}>{face}</button>)}
      <button type="button" title="Colour" aria-label="Colour" aria-expanded={colouring} disabled={preview} onClick={() => setColouring(!colouring)}><span className="brew-text-a">A</span></button>
      <select aria-label="Size" title="Size" value="" disabled={preview} onChange={(e) => { const v = e.target.value; if (v === 'h') lines(() => '### '); else if (v) wrap(`[${v}]`, `[/${v}]`) }}>
        <option value="">Size</option><option value="h">Heading</option><option value="big">Bigger</option><option value="small">Smaller</option></select>
      <span className="brew-text-sep" />
      <button type="button" title="Bulleted list" disabled={preview} onClick={() => lines(() => '• ')}>• List</button>
      <button type="button" title="Numbered list" disabled={preview} onClick={() => lines((i) => `${i + 1}. `)}>1. List</button>
      <button type="button" title="A line across, like the one under a feat's prerequisite" disabled={preview} onClick={() => block('---')}>Line</button>
      <button type="button" title="Hidden until it's clicked" disabled={preview} onClick={() => wrap('[spoiler]', '[/spoiler]')}>Spoiler</button>
      <button type="button" title="A link to a web page" disabled={preview} aria-expanded={linking !== null} onClick={() => setLinking(linking === null ? '' : null)}>Link</button>
      <span className="brew-text-sep" />
      {reg && TIPS.map(([name, cat, tip]) => {
        const all = Object.values(reg.glossary).filter((g) => g.category === cat && !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name)), by = lettered(all.map((g) => g.name))
        return <AddMenu key={name} label={name} title={tip} disabled={preview} items={all.map((g) => ({ id: `${g.category}:${slug(g.name)}`, name: g.name, group: by(g.name) }))}
          onPick={(id) => { const g = all.find((x) => `${x.category}:${slug(x.name)}` === id); if (g) tip1(g) }} />
      })}
      <AddMenu label="Formula" title="A number worked out for the character, e.g. Proficiency Bonus" disabled={preview} items={NUMBERS}
        onPick={(f) => { const w = selected(); if (f === '*') wrap('{', '}'); else insert(w ? `{${f}|${w}}` : `{${f}}`) }}
        footer={<>Any formula works between {'{ }'}: <code>{'{level + prof}'}</code>, <code>{'{max(1, cha)}'}</code>. Words after <code>|</code> are shown when numbers aren't filled in: <code>{'{level + prof|your level plus your Proficiency Bonus}'}</code>. The names it can use are listed under a prerequisite's Formula.</>} />
      {reg && <button type="button" title="Insert one of the tooltips there are, around the words picked" disabled={preview} aria-expanded={finding} onClick={() => setFinding(!finding)}>Tooltip…</button>}
      <span className="spacer" />
      <button type="button" className={preview ? 'on' : ''} aria-pressed={preview} onClick={() => setPreview(!preview)}>Preview</button>
    </div>
    {colouring && !preview && <div className="brew-text-colours">{COLORS.map((c) => <button key={c} type="button" className="jr-color" style={{ background: c }} aria-label={`Colour ${c}`}
      onClick={() => { setColouring(false); wrap(`[color=${c}]`, '[/color]') }} />)}
      <label className="jr-color jr-pick" title="Any colour"><input type="color" onChange={(e) => { setColouring(false); wrap(`[color=${e.target.value}]`, '[/color]') }} />+</label></div>}
    {linking !== null && !preview && <form className="brew-text-link" onSubmit={(e) => { e.preventDefault(); const u = linking.trim(); if (!/^https?:\/\//i.test(u)) return; setLinking(null); const w = selected(); if (w) wrap(`[link=${u}]`, '[/link]'); else insert(`[link=${u}]${u}[/link]`) }}>
      <input autoFocus type="url" aria-label="Web address" placeholder="https://…" value={linking} onChange={(e) => setLinking(e.target.value)} />
      <button type="submit" disabled={!/^https?:\/\/\S+/i.test(linking.trim())}>Add link</button><button type="button" className="linkish" onClick={() => setLinking(null)}>Cancel</button></form>}
    {finding && reg && <TipFinder reg={reg} words={selected()} pick={tip1} close={() => setFinding(false)} />}
    {preview ? <div className="brew-text-preview entry-desc">{value.trim() ? <RichDoc text={value} /> : <span className="muted">Nothing yet</span>}</div>
      : <textarea ref={area} aria-label={label} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    {missing.length > 0 && <small className="brew-warn">No tooltip for {missing.join(', ')}. Make one on the Homebrew page, under Tooltip.</small>}
  </div>
}

/** Search the tooltips there are, and pick one. */
function TipFinder({ reg, words, pick, close }: { reg: Registry; words: string; pick: (g: GlossaryEntry) => void; close: () => void }) {
  const [find, setFind] = useState(words), w = find.toLowerCase().split(/\s+/).filter(Boolean)
  const all = useMemo(() => Object.values(reg.glossary).filter((g) => !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name)), [reg])
  const hits = all.filter((g) => w.every((x) => `${g.name} ${(g.aliases ?? []).join(' ')} ${g.category}`.toLowerCase().includes(x))).slice(0, 40)
  return <div className="brew-tipfind">
    <input autoFocus type="search" aria-label="Find a tooltip" placeholder="Find a tooltip" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && hits[0]) { e.preventDefault(); pick(hits[0]) } }} />
    <div className="brew-tipfind-list">{hits.map((g) => <button type="button" key={g.id} title={g.short ?? g.description} onClick={() => pick(g)}>
      <strong>{g.name}</strong> <span className="tip-cat">{g.category}</span></button>)}
      {!hits.length && <small className="muted">None by that name</small>}</div>
  </div>
}
