import { SpellMark } from '../spells/SpellMark'
import { useState, type FocusEvent, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { KIND_NAME } from '../../engine/actions'
import { signed } from '../../engine/dice'
import { Icon } from '../Icon'
import { ItemText } from '../ItemText'
import { FeatureSource, PartsText } from '../RichText'
import { useRichTip } from '../RichTip'
import { EntryTip } from './EntryTip'
import { fits, passes, type SpellFilter } from '../../engine/spellFilter'
import type { Registry } from '../../engine/types'
import { DmgLine } from '../DmgText'
import { foundOf } from '../spells/show'
import { SpellGlance } from '../spells/SpellGlance'
import { SpellFilters } from '../spells/SpellFilters'
import { TABS, type Entry, type TabId } from './book'

/** Entries under their headings, in the order they come, with a class's by level. */
function underOf(list: Entry[]): [string, Entry[]][] {
  const out = new Map<string, Entry[]>()
  for (const e of list) out.set(e.under, [...(out.get(e.under) ?? []), e])
  const level = (s: string) => / level (\d+)$/.exec(s), names = [...new Set([...out.keys()].map((k) => k.replace(/ level \d+$/, '')))]
  return [...out].sort(([a], [b]) => names.indexOf(a.replace(/ level \d+$/, '')) - names.indexOf(b.replace(/ level \d+$/, '')) || +(level(a)?.[1] ?? 0) - +(level(b)?.[1] ?? 0))
}

/** The book of actions: a page for each kind of thing, and beside it what the one picked does. Everything in it drags onto the bar. */
export function Book({ reg, spells, book, picked, isNew, placed, grab, pick, details, close }: {
  reg: Registry; /** what's at the top of the Spells page */ spells?: ReactNode; book: Entry[]; picked: Entry | null; isNew: (e: Entry) => boolean; placed: Set<string | undefined>
  grab: (e: Entry) => (ev: ReactPointerEvent<HTMLElement>) => void; pick: (e: Entry) => void; /** open its own panel, where it's customized */ details: (e: Entry) => (() => void) | undefined; close: () => void
}) {
  const [find, setFind] = useState(''), [tab, setTab] = useState<TabId>('attacks'), [over, setOver] = useState<string>(), [filter, setFilter] = useState<SpellFilter>({})
  const q = find.trim().toLowerCase(), found = q ? book.filter((e) => `${e.name} ${e.sub} ${e.under}`.toLowerCase().includes(q) || (e.spell && fits(foundOf(e.spell, reg), q, reg))) : [], tabs = TABS.filter((t) => t.id === 'spells' || book.some((e) => e.tab === t.id)), at = tabs.find((t) => t.id === tab) ?? tabs[0]
  const mine = book.flatMap((e) => (e.spell ? [foundOf(e.spell, reg)] : []))
  const pages = q ? tabs.filter((t) => found.some((e) => e.tab === t.id)) : at ? [at] : []
  const shown = picked ?? book.find((e) => e.id === over) ?? (q ? found[0] : book.find((e) => e.tab === at?.id)), open = shown && details(shown)
  const tips = useRichTip((id) => { const e = book.find((x) => x.id === id); return e && <EntryTip e={e} /> })
  // hovering an entry also shows it on the page beside
  const both = (e: Entry) => { const t = tips.tip(e.id); return { ...t, onPointerEnter: (ev: ReactPointerEvent<HTMLElement>) => { setOver(e.id); t.onPointerEnter(ev) }, onFocus: (ev: FocusEvent<HTMLElement>) => { setOver(e.id); t.onFocus(ev) } } }
  return (
    <aside className="hot-book" aria-label="Book of actions">
      <nav role="tablist" aria-label="Kinds of action">{tabs.map((t) => <button key={t.id} role="tab" aria-selected={!q && t === at} className={!q && t === at ? 'on' : ''} title={t.name} aria-label={t.name} onClick={() => { setTab(t.id); setFind('') }}>
        <Icon name={t.icon} tint={t.tint} />{book.some((e) => e.tab === t.id && isNew(e)) && <span className="hot-dot" />}</button>)}</nav>
      <div className="hot-page">
        <header><h2>{q ? 'Search' : at?.name}</h2><input type="search" value={find} placeholder="Search" aria-label="Search" onChange={(e) => setFind(e.target.value)} /></header>
        <div className="hot-pages">
          {pages.map((t) => <div key={t.id}>{q ? <h3>{t.name}</h3> : t.id === 'spells' && <>{spells}{mine.length > 0 && <SpellFilters reg={reg} list={mine} value={filter} onChange={setFilter} clsName="Source" nameOf={(x) => x} />}</>}{underOf((q ? found : book).filter((e) => e.tab === t.id && (q || !e.spell || passes(foundOf(e.spell, reg), filter)))).map(([name, own]) => <section key={name}><h4>{name}</h4><div className="hot-entries">{own.map((e) => (
            <button key={e.id} className={`hot-entry ${picked?.id === e.id ? 'on' : ''} ${placed.has(e.id) ? 'has' : ''}`} aria-pressed={picked?.id === e.id} onPointerDown={grab(e)} {...both(e)} onClick={() => pick(e)}>
              <span className={`hot-sq ${e.kind ?? 'free'}`}>{e.spell ? <SpellMark def={e.spell.def} tint={e.tint} /> : <Icon name={e.icon} tint={e.tint} />}{e.mark && <i>{e.mark}</i>}{e.test && <b className="mod">{signed(e.test.mod)}</b>}{isNew(e) && <span className="hot-dot" title="New" />}</span>
              <span className="hot-entry-name">{e.tab === 'items' ? <ItemText text={e.name} /> : e.name}</span>
            </button>))}</div></section>)}</div>)}
          {!pages.length && <p className="muted">Nothing found.</p>}
        </div>
      </div>
      <div className="hot-page hot-about">
        <button className="linkish hot-shut" aria-label="Close the book" onClick={close}>✕</button>
        {shown && <>
          <div className="hot-about-head"><span className={`hot-sq ${shown.kind ?? 'free'}`}>{shown.spell ? <SpellMark def={shown.spell.def} tint={shown.tint} /> : <Icon name={shown.icon} tint={shown.tint} />}</span><div><strong><ItemText text={shown.name} /></strong><small className="muted">{[shown.kind && KIND_NAME[shown.kind], !shown.feature && shown.under].filter(Boolean).join(' · ')}</small></div></div>
          {shown.glance && <SpellGlance list={shown.glance} />}
          {(shown.attack?.name || shown.test) && <div className="hot-hit"><DmgLine text={shown.sub} />{shown.test && ' to the roll'}</div>}
          {shown.why && <small className="hot-why">Can't: {shown.why}</small>}
          {shown.text && <div className="hot-about-text"><PartsText parts={shown.text} damage={shown.damage} /></div>}
          {shown.spell?.source && <small className="muted">{shown.spell.source}</small>}
          {shown.feature && <small className="muted"><FeatureSource f={shown.feature} /></small>}
          <div className="row wrap">{picked && <small>Click a square to put it there.</small>}{open && <button className="small" onClick={open}>Details</button>}</div>
        </>}
      </div>
      {tips.layer}
    </aside>
  )
}
