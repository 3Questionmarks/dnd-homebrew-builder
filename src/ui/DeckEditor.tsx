import { useEffect, useRef, useState } from 'react'
import { allCards, cardOf, deckOf, MOST_CARDS } from '../engine/deck'
import type { DeckCard, ItemDef, Registry } from '../engine/types'
import { uid } from '../state'
import { useCardPictures } from './cardArt'
import { CardPictures } from './CardPictures'
import { Front } from './DeckTable'

// Which cards are in a deck. It's behind a button on the deck itself, so whoever is about to draw doesn't see them by
// looking at the item.

export function EditDeck({ reg, it, deck, save, busy }: { reg: Registry; it: ItemDef; deck?: DeckCard[]; save: (deck?: DeckCard[]) => void; busy?: boolean }) {
  const [open, setOpen] = useState(false)
  return <div className="row"><button disabled={busy} onClick={() => setOpen(true)}>Edit the deck</button>{open && <Editor {...{ reg, it, deck }} close={() => setOpen(false)} save={(d) => { save(d); setOpen(false) }} />}</div>
}

const same = (a: DeckCard[], ids: string[]) => a.length === ids.length && a.every((c) => !c.own && !c.gone) && a.map((c) => c.id).toSorted().join() === ids.toSorted().join()

function Editor({ reg, it, deck: was, save, close }: { reg: Registry; it: ItemDef; deck?: DeckCard[]; save: (deck?: DeckCard[]) => void; close: () => void }) {
  useCardPictures()
  const box = useRef<HTMLDialogElement>(null), [deck, setDeck] = useState(was), [title, setTitle] = useState(''), [text, setText] = useState(''), [leaves, setLeaves] = useState(false), [look, setLook] = useState<string>()
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close() }, [])
  const sets = it.deck!.sets, usual = new Set(sets.flatMap((s) => s.cards)), cards = allCards(reg), have = deck ?? [], full = have.length >= MOST_CARDS
  const set = (next: DeckCard[]) => setDeck(next)
  const tile = (i: ItemDef) => {
    const n = have.filter((c) => c.id === i.id && !c.own).length, gone = have.filter((c) => c.id === i.id && c.gone).length, card = i.card!
    return (
      <li key={i.id} className={`${n ? 'in' : ''} ${gone && gone === n ? 'gone' : ''}`}>
        <button type="button" className={`opt-chip dk-tile ${n ? 'on' : ''}`} aria-pressed={n > 0} disabled={!n && full} title={card.text} onClick={() => { setLook(i.id); set(n ? have.filter((c) => c.id !== i.id || c.own) : [...have, { id: i.id }]) }}><Front card={card} />{n > 1 && <b className="notice-count">{n}</b>}</button>
        {n > 0 && <span className="dk-tile-acts">{gone > 0 ? <button type="button" className="linkish small" onClick={() => set(have.map((c) => (c.id === i.id && c.gone ? { id: c.id } : c)))}>Put back</button>
          : <><button type="button" aria-label={`One ${card.title} fewer`} onClick={() => { const at = have.findIndex((c) => c.id === i.id && !c.own); set(have.filter((_, j) => j !== at)) }}>−</button><button type="button" aria-label={`Another ${card.title}`} disabled={full} onClick={() => set([...have, { id: i.id }])}>+</button></>}</span>}
      </li>)
  }
  const others = cards.filter((i) => !usual.has(i.id)), own = have.filter((c) => c.own), seen = look ? reg.items[look]?.card : undefined
  return (
    <dialog ref={box} className="deck-edit" aria-label={`The cards in ${it.name}`} onCancel={(e) => { e.preventDefault(); close() }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}>
      <header><h3>{it.name}</h3><span className="muted">{deck ? `${have.filter((c) => !c.gone).length} cards` : 'Decided by chance'}</span></header>
      <div className="dk-edit-body">
        <div className="opt-chips">
          {sets.map((s, i) => { const on = !!deck && same(deck, s.cards); return <button key={s.name} type="button" className={`opt-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(deckOf(it.deck!, i))}>{s.name}</button> })}
          {sets.length > 1 && <button type="button" className={`opt-chip ${deck ? '' : 'on'}`} aria-pressed={!deck} title={sets.map((s) => `${s.chance}%: ${s.name}`).join('\n')} onClick={() => setDeck(undefined)}>By chance</button>}
          <button type="button" className={`opt-chip ${deck && !deck.length ? 'on' : ''}`} aria-pressed={!!deck && !deck.length} onClick={() => set([])}>Empty</button>
        </div>
        <ul className="dk-tiles">{cards.filter((i) => usual.has(i.id)).map(tile)}</ul>
        {seen && <p className="small"><b>{seen.title}.</b> {seen.text.replace(/\[\/?\w+\]/g, '')}</p>}
        {own.length > 0 && <ul className="dk-own">{own.map((c) => <li key={c.id}><span><b>{cardOf(reg, c).title}</b> <span className="muted small">{c.own!.text}</span></span>
          {c.gone && <button type="button" onClick={() => set(have.map((x) => (x === c ? { id: c.id, own: c.own } : x)))}>Put back</button>}<button type="button" onClick={() => set(have.filter((x) => x !== c))}>Remove</button></li>)}</ul>}
        <details><summary>Your own card</summary>
          <div className="dk-new"><label>Name<input maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} /></label><label>What it does<textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <div className="row"><button type="button" className={`opt-chip ${leaves ? 'on' : ''}`} aria-pressed={leaves} onClick={() => setLeaves(!leaves)}>Leaves the deck once drawn</button><span className="spacer" />
              <button type="button" disabled={!title.trim() || full} onClick={() => { set([...have, { id: `own_${uid()}`, own: { title: title.trim(), text: text.trim(), ...(leaves ? { leaves } : {}) } }]); setTitle(''); setText(''); setLeaves(false) }}>Add card</button></div></div></details>
        {others.length > 0 && <details open={others.some((i) => have.some((c) => c.id === i.id)) || undefined}><summary>Cards of other decks</summary><ul className="dk-tiles">{others.map(tile)}</ul></details>}
      </div>
      <footer className="ask-acts"><CardPictures reg={reg} /><span className="spacer" /><button type="button" onClick={close}>Cancel</button><button type="button" className="on" onClick={() => save(deck)}>Save</button></footer>
    </dialog>
  )
}
