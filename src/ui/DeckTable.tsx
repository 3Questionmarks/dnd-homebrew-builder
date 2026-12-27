import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { CardEffects } from '../dice3d/cardEffects'
import type { DiceEffect } from '../engine/diceLook'
import type { CardDef } from '../engine/types'
import { audible, fetchEarly, play } from '../sound'
import { effectSound } from '../sound/dice'
import { BACK, CardCampaign, useCardArt, useCardPictures } from './cardArt'
import { Icon, iconPath, type IconName } from './Icon'

// The table cards are drawn on, for whoever draws and for those who watch: the deck, the card that's up, and those before it.

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** How long a shuffle takes, a card on its way from the deck, and one turning over, in milliseconds. */
export const SHUFFLE = 2300
const FLY = 620, TURN = 560
const IN_PILE = 14
/** Someone else's cards are quieter, as their dice are. */
const THEIRS = 0.35

const cardSound = (name: 'card-shuffle' | 'card-draw' | 'card-flip', theirs: boolean) => { if (audible('effects') && (!theirs || audible('others'))) play(name, [{ gain: theirs ? THEIRS : 1, rate: 0.96 + Math.random() * 0.08 }]) }

/** `own`: with the player's own picture, whatever campaign it's in. */
export function Back({ own }: { own?: boolean }) {
  const { src } = useCardArt(BACK, own)
  return <span className={`dk-back ${src ? 'art' : ''}`}>{src ? <img src={src} alt="" draggable={false} /> : <Icon name="deckOwn" />}</span>
}
function Credit({ icon }: { icon: string }) {
  const { credit, link } = useCardArt(icon)
  return credit || link ? <p className="dk-by muted small">Art: {link ? <a href={link} target="_blank" rel="noreferrer">{credit || link}</a> : credit}</p> : null
}
export function Front({ card, own }: { card: CardDef; own?: boolean }) {
  const { src: art } = useCardArt(card.icon, own), style = { '--cc': card.color } as CSSProperties
  return art ? <span className="dk-front art" style={style}><img src={art} alt={card.title} draggable={false} /></span>
    : <span className="dk-front" style={style}><Icon name={(iconPath(card.icon) ? card.icon : 'deckOwn') as IconName} /><b>{card.title}</b></span>
}

/** One card that comes from the deck and turns over. `still`: it's already lying there. */
function Reveal({ card, still, theirs, pile, stage, onShown }: { card: CardDef; still: boolean; theirs: boolean; pile: React.RefObject<HTMLElement | null>; stage: (card: DOMRect) => void; onShown: () => void }) {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLSpanElement>(null), [up, setUp] = useState(still)
  const latest = useRef({ stage, onShown })
  useEffect(() => { latest.current = { stage, onShown } })
  useLayoutEffect(() => {
    const el = box.current!, shown = () => { setUp(true); latest.current.onShown() }
    if (still) { shown(); return }
    if (calm()) {
      cardSound('card-flip', theirs)
      const t = setTimeout(() => { latest.current.stage(el.getBoundingClientRect()); shown() }, 250)
      return () => clearTimeout(t)
    }
    const to = el.getBoundingClientRect(), from = pile.current?.getBoundingClientRect(), dx = from ? from.left + from.width / 2 - to.left - to.width / 2 : 0, dy = from ? from.top + from.height / 2 - to.top - to.height / 2 : -200, size = from ? from.width / to.width : 0.7
    cardSound('card-draw', theirs)
    const fly = el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${size})` }, { transform: `translate(${dx / 3}px, ${dy / 3 - 40}px) scale(1.06) rotate(-4deg)`, offset: 0.6 }, { transform: 'none' }], { duration: FLY, easing: 'cubic-bezier(.3,.1,.2,1)' })
    const turn = inner.current!.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(80deg) scale(1.12)', offset: 0.5 }, { transform: 'rotateY(0)' }], { duration: TURN, delay: FLY + 140, fill: 'backwards', easing: 'ease-in-out' })
    const a = setTimeout(() => cardSound('card-flip', theirs), FLY + 160), b = setTimeout(() => latest.current.stage(el.getBoundingClientRect()), FLY + 140 + TURN * 0.6), c = setTimeout(shown, FLY + 140 + TURN)
    return () => { fly.cancel(); turn.cancel(); for (const t of [a, b, c]) clearTimeout(t) }
    // a card is only shown once: another has another key
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box} className={`dk-card ${up ? 'up' : ''}`} style={{ '--cc': card.color } as CSSProperties}><span ref={inner} className="dk-inner"><Back /><Front card={card} /></span></div>
}

export function DeckTable({ campaign, title, cards, at, live, shuffled, onDeck, deckLabel, single, theirs = false, onPick, onShown, onClose, children }: {
  /** whose pictures the cards have */ campaign?: string; title: ReactNode; cards: { card: CardDef; said?: string }[]
  /** which card is up, and whether it's being drawn now rather than looked back at */ at: number; live: boolean
  /** a new number shuffles the deck. 0: not yet */ shuffled: number
  /** pressing the deck */ onDeck?: () => void; deckLabel?: string
  /** there's no deck, only a card */ single?: boolean; theirs?: boolean
  onPick?: (i: number) => void; onShown?: (i: number) => void; onClose: () => void; children?: ReactNode
}) {
  const pile = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), drawing = useRef<Promise<CardEffects> | null>(null)
  useCardPictures(campaign)
  const [mixing, setMixing] = useState(false), [glow, setGlow] = useState(0), up = cards[at]
  useEffect(() => {
    fetchEarly(['card-shuffle', 'card-draw', 'card-flip'])
    const back = document.activeElement as HTMLElement | null
    box.current?.focus()
    return () => { void drawing.current?.then((d) => d.close()).catch(() => {}); drawing.current = null; back?.focus?.() }
  }, [])
  // the drawing is big, so it's only fetched for those who draw cards
  const effects = () => (drawing.current ??= import('../dice3d/cardEffects').then(({ CardEffects }) => new CardEffects(box.current!)))
  useEffect(() => { void effects().catch(() => {}) }, [])
  useEffect(() => {
    if (!shuffled) return
    cardSound('card-shuffle', theirs)
    if (calm()) return
    setMixing(true)
    const t = setTimeout(() => setMixing(false), SHUFFLE)
    return () => clearTimeout(t)
  }, [shuffled, theirs])
  const stage = (card: CardDef) => (rect: DOMRect) => {
    const all = card.fx as DiceEffect[], shown = calm() ? all.filter((f) => f === 'glow') : all
    effectSound(all, theirs)
    setGlow((n) => n + 1)
    if (shown.length) void effects().then((d) => d.go(shown, card.color, rect)).catch(() => {})
  }
  return createPortal(
    <CardCampaign value={campaign}><div ref={box} className="deck-screen" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'A deck of cards'} tabIndex={-1} style={{ '--cc': up?.card.color ?? '#7d6bb0' } as CSSProperties}
      onKeyDown={(e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.stopPropagation(); onClose() } }}>
      {glow > 0 && <span key={glow} className="dk-flash" />}
      <header><h2>{title}</h2><button className="linkish" aria-label="Close" onClick={onClose}>✕</button></header>
      <div className={`dk-area ${up ? 'has' : ''} ${single ? 'single' : ''}`}>
        {!single && <button ref={pile} className={`dk-pile ${mixing ? 'mixing' : ''} ${onDeck && !mixing ? 'ready' : ''}`} disabled={!onDeck || mixing} aria-label={deckLabel ?? 'The deck'} onClick={onDeck}>
          {Array.from({ length: IN_PILE }, (_, i) => <span key={i} className="dk-one" style={{ '--i': i, '--s': i % 2 ? 1 : -1 } as CSSProperties}><Back /></span>)}</button>}
        {(up || single) && <div className="dk-spot">{up && <Reveal key={`${at} ${live}`} card={up.card} still={!live} {...{ theirs, pile }} stage={stage(up.card)} onShown={() => onShown?.(at)} />}</div>}
        <div className="dk-side">{children}{up && <Credit key={up.card.icon} icon={up.card.icon} />}</div>
      </div>
      {cards.length > 1 && <ol className="dk-strip" aria-label="Cards drawn">{cards.map(({ card, said }, i) => <li key={i}><button className={i === at ? 'on' : ''} disabled={!onPick || i === at} title={said ? `${card.title}: ${said}` : card.title} onClick={() => onPick?.(i)}><Front card={card} /></button></li>)}</ol>}
    </div></CardCampaign>, document.body)
}
