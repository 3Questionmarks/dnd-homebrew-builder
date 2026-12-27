import { useEffect, useRef, useState } from 'react'
import type { Character } from '../engine/types'
import { useCampaigns, type Campaign } from '../online/campaigns'
import { othersDraws, shownCard, type ShownDraw } from '../online/draws'
import { useStored } from '../state'
import { closeDraw, closeNotices, openDraw, useClosedDraws, useOpenDraw, watchDraw } from './deckOpen'
import { auto, CardText } from './DeckScreen'
import { calm, DeckTable, SHUFFLE } from './DeckTable'
import { NoticeCard } from './Notices'
import { useCampaignView } from './PartyStash'

/** One that's over is still news for this long: a single card can be drawn before the others hear of it. */
const NEWS = 10 * 60_000
const counted = (n: number, one = 'card') => `${n} ${one}${n === 1 ? '' : 's'}`

/** Someone in the party is drawing cards, or the player has draws left, on any page. */
export function DrawNotice({ openSheet }: { openSheet: (char: string) => void }) {
  const { campaigns, byChar } = useCampaigns(), [chars] = useStored<Character[]>('chars', []), closed = useClosedDraws(), open = useOpenDraw()
  const all = campaigns.flatMap((c) => othersDraws(c).map((x) => ({ ...x, c })))
  const mine = open ? [] : chars.filter((c) => c.draw && !c.draw.over && (c.draw.left > 0 || c.draw.may > 0 || c.draw.drawn.some((x) => !x.done)))
  const watching = open && 'character' in open ? open.character : undefined
  return <>
    {mine.map((c) => <NoticeCard key={c.id} kind="deck" head={c.draw!.name} onOpen={() => { openSheet(c.id); openDraw(c.id) }}><span>{(byChar[c.id] || chars.length > 1) && <b>{c.name}: </b>}{c.draw!.left > 0 ? `${counted(c.draw!.left)} left to draw` : c.draw!.may > 0 ? `You can draw ${c.draw!.may} more` : 'A card is waiting'}</span></NoticeCard>)}
    {all.filter(({ d, m }) => !closed.has(d.id) && (!d.over || Date.now() - d.when < NEWS) && m.character !== watching).map(({ c, m, d }) => (
      <NoticeCard key={d.id} kind="deck" head={d.name} onOpen={() => { watchDraw(c.id, m.character); closeNotices([d.id]) }} onClose={() => closeNotices([d.id])}>
        <span><b>{m.name}</b> {d.single ? 'uses a card' : d.over ? `drew ${counted(d.n)}` : `is drawing ${counted(d.declared)}`}</span></NoticeCard>))}
  </>
}

/** Watching someone else draw. */
export function DrawWatch() {
  const open = useOpenDraw(), { campaigns } = useCampaigns(), c = open && 'character' in open ? campaigns.find((x) => x.id === open.campaign) : undefined
  const m = c?.members.find((x) => open && 'character' in open && x.character === open.character), d = m?.card?.draw
  return c && m && d ? <Watching key={d.id} {...{ c, d }} name={m.name} /> : null
}

/** How long a card is left up before the next one takes its place, when several came at once. */
const EACH = 4500
function Watching({ c, d, name }: { c: Campaign; d: ShownDraw; name: string }) {
  const reg = useCampaignView(c).reg, from = d.n - d.cards.length
  // it opens on the last card, and then follows
  const [at, setAt] = useState(d.n - 1), [live, setLive] = useState(true), [shown, setShown] = useState(-1), [shuffled] = useState(d.n || d.single ? 0 : 1), opened = useRef(0), last = d.n - 1
  const [next, setNext] = useState(d.n - 1) // the newest one that has been put up
  useEffect(() => { opened.current = Date.now() }, [next])
  useEffect(() => {
    if (next >= last) return
    const first = next < 0, wait = first ? (calm() || !shuffled ? 0 : Math.max(0, SHUFFLE - (Date.now() - opened.current))) : Math.max(0, EACH - (Date.now() - opened.current)), to = Math.max(next + 1, from)
    const t = setTimeout(() => { setNext(to); setAt(to); setLive(true) }, wait)
    return () => clearTimeout(t)
  }, [next, last, from, shuffled])
  const cards = d.cards.slice(0, Math.max(0, next - from + 1)).map((x) => ({ card: shownCard(reg, x), said: x.said })), x = d.cards[at - from], up = at >= 0 && x ? shownCard(reg, x) : undefined
  return (
    <DeckTable theirs title={`${name}: ${d.name}`} single={d.single} at={at - from} live={live} shuffled={shuffled} cards={cards} onPick={(i) => { setLive(false); setAt(i + from) }} onShown={(i) => setShown(i + from)} onClose={closeDraw}>
      {up && <CardText key={at} still={!live} card={up} said={x!.said} shown={shown === at} flew={x!.flew} />}
      {next >= last && <p className="muted">{d.over ? (d.single ? '' : 'All drawn') : x && up && !x.done && !auto(up, !d.single) && shown === at ? `${name} is choosing` : d.left > 0 ? `${d.left} left to draw` : d.may > 0 ? `Up to ${d.may} more` : ''}</p>}
    </DeckTable>
  )
}
