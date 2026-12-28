import { because } from '../engine/why'
import { useEffect, useRef, useState } from 'react'
import { applyCard, canDrawMore, canLower, canRaise, canUndo, cardOf, declare, DRAW_WITHIN, drawCard, inDeck, leaveExtra, mostDraws, restLeft, undecided, undoCard, waiting, type CardChoice, type CardUndo } from '../engine/deck'
import { dicePools } from '../engine/classes'
import { compute, itemOf } from '../engine/compute'
import { dayOf } from '../engine/calendar'
import { nowOf } from '../engine/clock'
import type { CardDef, Character, DeckCard, Registry } from '../engine/types'
import { syncNow } from '../online/session'
import { uid } from '../state'
import type { TabProps } from './common'
import { closeDraw, openDraw, useOpenDraw } from './deckOpen'
import { CardWords } from './CardWords'
import { Icon, type IconName } from './Icon'
import { DeckTable, SHUFFLE } from './DeckTable'

// Drawing from a deck: how many cards, the shuffle, and then one card after another. Each does what it does as soon as
// it's turned over, or once the player has chosen what it leaves to them.

type Props = Pick<TabProps, 'char' | 'reg' | 'update'> & { say: (text: string) => void; /** others can watch */ online: boolean }

/** On the sheet of whoever draws. */
export function OwnDeck(props: Props) {
  const { char } = props, open = useOpenDraw(), d = char.draw, w = waiting(d), flew = !!d && w >= 0 && !!d.drawn[w].flew
  // cards that flew out by themselves don't wait to be asked for
  useEffect(() => { if (flew) openDraw(char.id) }, [flew, char.id, d?.id])
  return open && 'char' in open && open.char === char.id ? <Drawing key={open.deck} {...props} deck={open.deck} /> : null
}

const plain = (text: string) => text.replace(/\[\/?\w+\]/g, '')
/** Whether nothing about it is left to the player. */
export const auto = (card: CardDef, more: boolean) => { const d = card.does; return !d || !(d.raise || d.lower || d.expertise || (!d.allValuables && (d.valuables?.length ?? 0) > 1) || d.pick || d.skills || d.saves || d.rest === 'short' || ((d.orDraw || d.fewer || d.halts) && more)) }
/** A moment to see the card before its magic happens. */
const PAUSE = 900

function Drawing({ char, reg, update, say, online, deck }: Props & { deck?: string }) {
  const [on, setOn] = useState(() => !!char.draw && (!char.draw.over || !deck)), [n, setN] = useState(1), [shuffled, setShuffled] = useState(0), [mixing, setMixing] = useState(false)
  const d = on ? char.draw : undefined, w = waiting(d), [at, setAt] = useState(() => (w >= 0 ? w : (d?.drawn.length ?? 0) - 1))
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set(d?.drawn.flatMap((x, i) => (x.done ? [i] : [])))), [live, setLive] = useState(w >= 0), [undo, setUndo] = useState<CardUndo>()
  const e = char.inventory.find((x) => x.uid === deck), name = d?.name ?? (e && itemOf(reg, e)?.name) ?? 'Deck'
  const x = d?.drawn[at], card = x && cardOf(reg, x), more = !!d && canDrawMore(reg, d), pending = !!x && !x.done && at === w, ready = pending && seen.has(at)
  const most = mostDraws(e && itemOf(reg, e)), rest = restLeft(char, e)
  const send = () => { if (online) void syncNow() }

  const apply = (k: CardChoice) => {
    const id = uid()
    let before: Character | undefined, after: Character | undefined
    update((c) => { before = c; return (after = applyCard(c, reg, at, k, id)) })
    if (!before || !after || after === before) return
    setUndo({ index: at, before, after })
    const said = after.draw!.drawn[at].said
    say(`${card!.title}${d!.single ? '' : ` from the ${d!.name}`}${said ? `: ${said}` : ''}`)
    send()
  }
  const now = useRef(apply)
  useEffect(() => { now.current = apply })
  const alone = ready && !x.offers && auto(card!, more)
  useEffect(() => { if (!alone) return; const t = setTimeout(() => now.current({}), PAUSE); return () => clearTimeout(t) }, [alone, at])

  const start = () => {
    const id = uid()
    update((c) => declare(c, reg, deck!, n, id))
    setOn(true); setAt(-1); setSeen(new Set()); setShuffled((k) => k + 1); setMixing(true); setTimeout(() => setMixing(false), SHUFFLE); send()
  }
  const show = (i: number, fresh: boolean) => { setLive(fresh); setAt(i) }
  const draw = () => {
    let i = -1
    update((c) => { const next = drawCard(c, reg); if (next !== c && next.draw!.drawn.length > c.draw!.drawn.length) i = c.draw!.drawn.length; return next })
    if (i >= 0) { show(i, true); send() }
  }
  const close = () => {
    // it's drawn, so its magic doesn't wait for the table to be looked at
    if (pending && !x.offers && auto(card!, more)) apply({})
    closeDraw()
  }
  const can = !!d && !d.over && w < 0 && (d.left > 0 || d.may > 0) && !mixing, late = d && !d.over && d.left > 0 ? Math.ceil((DRAW_WITHIN - (nowOf(char) - d.last)) / 60) : 60
  const empty = !!e?.deck && !inDeck(e.deck).length
  return (
    <DeckTable title={name} single={d?.single} at={at} live={live} shuffled={shuffled} cards={(d?.drawn.slice(0, w >= 0 ? Math.max(w, at) + 1 : undefined) ?? []).map((y) => ({ card: cardOf(reg, y), said: y.said }))}
      onDeck={can ? draw : undefined} deckLabel="Draw a card" onPick={w < 0 ? (i) => show(i, false) : undefined} onShown={(i) => setSeen((s) => new Set([...s, i]))} onClose={close}>
      {!d ? <form className="dk-declare" onSubmit={(ev) => { ev.preventDefault(); start() }}>
        {empty ? <p>There are no cards left in it.</p> : !e ? <p>The deck is gone.</p> : rest ? <p>It can be drawn from again in {rest > dayOf(char) ? `${Math.ceil(rest / dayOf(char))} days` : `${Math.ceil(rest / 3600)} hr`}.</p> : <>
          <label htmlFor="dk-n">How many cards will you draw?</label>
          <span className="dk-count"><button type="button" aria-label="One fewer" disabled={n <= 1} onClick={() => setN(n - 1)}>−</button>
            <input id="dk-n" type="number" min={1} max={most} value={n} onChange={(ev) => setN(Math.min(most, Math.max(1, Math.floor(+ev.target.value) || 1)))} />
            <button type="button" aria-label="One more" disabled={n >= most} onClick={() => setN(n + 1)}>+</button></span>
          <button className="on dk-go">Shuffle</button></>}
      </form> : <>
        {card && <CardText key={at} still={!live} card={card} said={x.said} shown={seen.has(at)} flew={x.flew} />}
        {ready && !alone && <Choices key={at} {...{ card: card!, char, reg, more, apply }} offers={x.offers} />}
        {!pending && w >= 0 && <button className="on dk-go" onClick={() => show(w, true)}>Next card</button>}
        {can && <div className="row wrap"><button className="on dk-go" autoFocus onClick={draw}>{d.left > 0 ? 'Draw a card' : 'Draw another'}</button>{d.left <= 0 && <button onClick={() => { update(leaveExtra); send() }}>Stop here</button>}</div>}
        {!d.over && !mixing && (d.left > 0 || d.may > 0) && <p className="muted">{d.left > 0 ? `${d.left} left to draw` : `Up to ${d.may} more`}{late < 60 && `. They fly out in ${Math.max(1, late)} minute${late > 1 ? 's' : ''}`}</p>}
        {undo && undo.index === at && x?.done && canUndo(char, undo) && <button className="linkish small" onClick={() => { update((c) => because(c, undoCard(c, undo), `${card!.title} undone`)); say(`${card!.title}: undone`); setUndo(undefined); send() }}>Undo what it did</button>}
        {d.over && <button className={x?.done ? 'on dk-go' : ''} onClick={close}>Done</button>}
      </>}
    </DeckTable>
  )
}

/** What the card that's up says, and what came of it. */
export function CardText({ card, said, shown, flew, still }: { card: CardDef; said?: string; shown: boolean; flew?: boolean; /** looked back at */ still?: boolean }) {
  return <div className={`dk-text ${shown ? 'shown' : ''}`} aria-live="polite">{shown && <><h3>{card.title}</h3>{flew && <p className="muted small">It flew from the deck.</p>}<CardWords text={card.text} still={still} after={said && <p className="dk-said">{said}</p>} /></>}</div>
}

function Choices({ card, char, reg, more, offers, apply }: { card: CardDef; char: Character; reg: Registry; more: boolean; /** the cards one of which is kept */ offers?: DeckCard[]; apply: (k: CardChoice) => void }) {
  const [k, setK] = useState<CardChoice>({}), d = card.does ?? {}, why = undecided(card, k, offers), ups = canRaise(char, reg, card), downs = d.lower ? d.lower.abilities : canLower(char, reg)
  const pick = (list: string[], key: 'up' | 'down', label: string, not?: string) => <fieldset><legend>{label}</legend><div className="opt-chips">{reg.rules.abilities.filter((a) => list.includes(a.id) && a.id !== not).map((a) => {
    const on = k[key] === a.id
    return <button key={a.id} type="button" className={`opt-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setK({ ...k, [key]: on ? undefined : a.id })}>{a.name}</button>
  })}</div></fieldset>
  const chip = (on: boolean, text: string, set: () => void) => <button key={text} type="button" className={`opt-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={set}>{text}</button>
  const none = !!d.raise && !ups.length, comp = d.skills || d.saves || d.rest ? compute(char, reg) : undefined
  const saves = d.saves?.filter((a) => !comp!.proficiencies.has(`save.${a}`)), first = saves?.[0] === d.saves?.[0] ? saves?.slice(0, 1) : saves
  const dice = d.rest === 'short' ? dicePools(char, reg).reduce((n, p) => n + p.max - p.spent, 0) : 0
  const instead = (label: string, other: string) => <div className="opt-chips">{chip(k.draw === false, label, () => setK({ ...k, draw: false }))}{chip(!!k.draw, other, () => setK({ ...k, draw: true }))}</div>
  return (
    <form className="dk-choose" onSubmit={(e) => { e.preventDefault(); if (!why) apply(k) }}>
      {d.raise && !none && pick(ups, 'up', `+${d.raise.by}`, k.down)}
      {d.raise?.lower && !none && pick(downs, 'down', `−${d.raise.lower}`, k.up)}
      {d.lower && pick(downs, 'down', `−${d.lower.dice}`)}
      {d.expertise && <div className="opt-chips">{reg.rules.skills.filter((s) => d.expertise!.includes(s.id)).map((s) => chip(k.skill === s.id, s.name, () => setK({ ...k, skill: s.id })))}</div>}
      {(d.valuables?.length ?? 0) > 1 && !d.allValuables && <div className="opt-chips">{d.valuables!.map((v, i) => chip(k.which === i, `${v.n} ${v.tag === 'art' ? 'pieces of jewelry' : 'gems'}`, () => setK({ ...k, which: i })))}</div>}
      {offers && <><p>Keep one:</p><div className="opt-chips">{offers.map((o, i) => { const c = cardOf(reg, o); return <button key={i} type="button" title={plain(c.text)} className={`opt-chip ${k.keep === i ? 'on' : ''}`} aria-pressed={k.keep === i} onClick={() => setK({ ...k, keep: i })}><Icon name={c.icon as IconName} /> {c.title}</button> })}</div>
        {offers[k.keep ?? -1] && <p className="small">{plain(cardOf(reg, offers[k.keep!]).text)}</p>}</>}
      {d.pick && <div className="opt-chips">{d.pick.map((p) => chip(k.pick === p, p[0].toUpperCase() + p.slice(1), () => setK({ ...k, pick: p })))}</div>}
      {d.saves && <div className="opt-chips">{(first?.length ? first : d.saves).map((a) => chip(k.pick === a, `${reg.rules.abilities.find((x) => x.id === a)?.name} saving throws`, () => setK({ ...k, pick: a })))}</div>}
      {d.skills && <div className="opt-chips">{reg.rules.skills.map((s) => { const on = !!k.skills?.includes(s.id), had = comp!.proficiencies.has(`skill.${s.id}`); return !had && chip(on, s.name, () => setK({ ...k, skills: on ? k.skills!.filter((x) => x !== s.id) : [...(k.skills ?? []), s.id].slice(-d.skills!) })) })}</div>}
      {dice > 0 && <label className="row">Hit Point Dice to spend<input type="number" className="qty-in" min={0} max={dice} value={k.dice ?? 0} onChange={(e) => setK({ ...k, dice: Math.min(dice, Math.max(0, Math.floor(+e.target.value) || 0)) })} /></label>}
      {d.orDraw && more && instead('Take its effect', `Draw ${d.orDraw} more`)}
      {d.fewer && more && instead('Take the item', `Draw ${d.fewer} fewer`)}
      {d.halts && more && instead('Go on', 'Stop drawing')}
      {none ? <button type="button" className="on dk-go" onClick={() => apply({ none: true })}>No effect</button>
        : <button className="on dk-go" title={why || undefined} disabled={!!why || (!!(d.orDraw || d.fewer || d.halts) && more && k.draw === undefined)}>{d.raise?.lower && !k.up && !k.down ? 'Change nothing' : 'Confirm'}</button>}
    </form>
  )
}
