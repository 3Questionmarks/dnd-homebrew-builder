// The Deck of Many Things and decks like it. How many cards will be drawn is declared first, then they come one at a
// time, and each does what it does before the next. Every card is a magic item too (content/items/cards.yaml): what it
// leaves on whoever draws it is the effect of using that item up, so its time counts down and it's in the history as any
// other. The drawing is on the character (`draw`), so the party can follow it from the character's card (online/draws.ts).
import { costCp } from './coins'
import { compute, itemOf } from './compute'
import { roll } from './dice'
import { effectDef } from './effects'
import { anyId, anyLeft, chosenId, lastsFor, powersOf, rollFor } from './powers'
import { nowOf } from './clock'
import { dayOf } from './calendar'
import { die, unbiased } from './random'
import { settingsOf } from './settings'
import { raise } from './study'
import { gainTemp, tempModeOf } from './temphp'
import { endNotices } from './timed'
import type { CardDef, Character, DeckCard, DeckDef, Drawing, DrawnCard, InventoryEntry, ItemDef, Registry } from './types'

/** Within how long of the last card the next has to be drawn, in seconds. */
export const DRAW_WITHIN = 3600
/** The most cards that can be declared, or be in a deck. */
export const MOST_DRAWS = 50, MOST_CARDS = 60

/** What's on a card, whether it's an item or one the DM made up. */
export function cardOf(reg: Registry, c: Pick<DeckCard, 'id' | 'own'>): CardDef {
  if (c.own) return { ...c.own, icon: 'deckOwn', color: '#d9b45b', fx: ['runes'] }
  return reg.items[c.id]?.card ?? { title: 'Unknown card', text: "This card isn't in your books or homebrew.", icon: 'deckOwn', color: '#8a8f9c', fx: [] }
}
/** Every card there is to put in a deck: those that are on, and those of decks that are. */
export function allCards(reg: Registry): ItemDef[] {
  const items = Object.values(reg.items), used = new Set(items.flatMap((i) => (i.deck && !i.switchedOff ? i.deck.sets.flatMap((s) => s.cards) : [])))
  return items.filter((i) => i.card && (!i.switchedOff || used.has(i.id)))
}
export const deckOf = (def: DeckDef, set: number): DeckCard[] => def.sets[set].cards.map((id) => ({ id }))
/** Which kind of deck an unopened one turns out to be. */
export function openDeck(def: DeckDef, pick = (n: number) => unbiased(() => die(n))): DeckCard[] {
  let at = pick(def.sets.reduce((n, s) => n + s.chance, 0))
  return deckOf(def, Math.max(0, def.sets.findIndex((s) => (at -= s.chance) <= 0)))
}
/** The cards that can still come up. */
export const inDeck = (deck: DeckCard[]) => deck.filter((c) => !c.gone)

/** How likely each card is next to the others. The book's thirteen and twenty-two cards have odds of their own. */
export function weightsOf(reg: Registry, deck: DeckCard[]): number[] {
  const odds = deck.map((c) => (c.own ? undefined : reg.items[c.id]?.card?.odds)), small = odds.every((o) => !o || o[0] > 0)
  return deck.map((c, i) => (c.gone ? 0 : odds[i]?.[small ? 0 : 1] ?? (small ? 8 : 5)))
}

const entryOf = (c: Character) => c.inventory.find((e) => e.uid === c.draw?.deck)
/** Something has been drawn whose magic hasn't happened yet. */
export const waiting = (d: Drawing | undefined): number => d?.drawn.findIndex((x) => !x.done) ?? -1
const settle = (d: Drawing): Drawing => (!d.over && d.left <= 0 && d.may <= 0 && waiting(d) < 0 ? { ...d, over: true } : d)

/** How long a deck still has to rest before it can be drawn from, in seconds. */
export const restLeft = (c: Character, e?: InventoryEntry): number => Math.max(0, (e?.restsUntil ?? 0) - nowOf(c))
/** The most cards that can be declared. */
export const mostDraws = (it?: ItemDef): number => Math.min(MOST_DRAWS, it?.deck?.most ?? MOST_DRAWS)
/** Shuffle a deck and say how many cards will be drawn. */
export function declare(c: Character, reg: Registry, uid: string, n: number, id: string, when = Date.now()): Character {
  const e = c.inventory.find((x) => x.uid === uid), it = e && itemOf(reg, e)
  if (!it?.deck || (c.draw && !c.draw.over) || restLeft(c, e)) return c
  const deck = e!.deck ?? openDeck(it.deck), many = Math.min(mostDraws(it), Math.max(1, Math.floor(n)))
  if (!inDeck(deck).length) return c
  return { ...c, inventory: c.inventory.map((x) => (x === e ? { ...x, deck, ...(it.deck!.wait ? { restsUntil: nowOf(c) + it.deck!.wait * dayOf(c) } : {}) } : x)), draw: { id, when, name: it.name, deck: uid, declared: many, left: many, may: 0, last: nowOf(c), drawn: [] } }
}

/** The next card. `pick`: a number from 1 to n. `flew`: nobody drew it. */
export function drawCard(c: Character, reg: Registry, pick = (n: number) => unbiased(() => die(n)), flew = false): Character {
  const d = c.draw, e = entryOf(c)
  if (!d || d.over || (d.left <= 0 && d.may <= 0) || (!flew && waiting(d) >= 0)) return c
  const deck = e?.deck ?? [], weights = weightsOf(reg, deck), all = weights.reduce((a, b) => a + b, 0)
  if (!all) return { ...c, draw: settle({ ...d, left: 0, may: 0 }) } // the deck is gone, or empty
  let at = pick(all)
  const i = weights.findIndex((w) => (at -= w) <= 0), { id, own } = deck[i], card = cardOf(reg, deck[i])
  const left = Math.max(0, d.left - 1) + (card.draws ?? 0), may = (d.left > 0 ? d.may : d.may - 1) + (card.may ?? 0)
  return {
    ...c, inventory: card.leaves ? c.inventory.map((x) => (x === e ? { ...x, deck: deck.map((k, j) => (j === i ? { ...k, gone: true } : k)) } : x)) : c.inventory,
    draw: { ...d, left: card.stops ? 0 : left, may: card.stops ? 0 : may, last: nowOf(c), drawn: [...d.drawn, { id, ...(own ? { own } : {}), ...(flew ? { flew } : {}) }] },
  }
}
/** Leave the extra draws a card allowed. */
export const leaveExtra = (c: Character): Character => (c.draw ? { ...c, draw: settle({ ...c.draw, may: 0 }) } : c)

/** One card on its own, held up instead of drawn. The item itself has already been used up. */
export const holdUp = (c: Character, it: ItemDef, id: string, when = Date.now()): Character => ({ ...c, draw: { id, when, name: it.name, single: true, declared: 1, left: 0, may: 0, last: nowOf(c), drawn: [{ id: it.id }] } })

// ---------- what a card does ----------

/** What the player decides about a card. */
export interface CardChoice { up?: string; down?: string; /** draw more instead */ draw?: boolean; /** which of the valuables */ which?: number; skill?: string; /** nothing can be chosen, so it does nothing */ none?: boolean }
const lowest = 5
/** The abilities that can go up or down for a card. */
export function canRaise(c: Character, reg: Registry, card: CardDef): string[] {
  const r = card.does?.raise, comp = compute(c, reg)
  return r ? reg.rules.abilities.map((a) => a.id).filter((a) => !r.max || comp.stat(`score.${a}`) < r.max) : []
}
export const canLower = (c: Character, reg: Registry): string[] => { const comp = compute(c, reg); return reg.rules.abilities.map((a) => a.id).filter((a) => comp.stat(`score.${a}`) > lowest) }
/** What still has to be decided before its magic can happen, or ''. */
export function undecided(card: CardDef, k: CardChoice): string {
  const d = card.does
  if (!d || k.none || (d.orDraw && k.draw)) return ''
  if (d.raise?.lower ? !!k.up !== !!k.down || (!!k.up && k.up === k.down) : d.raise && !k.up) return d.raise!.lower ? 'Choose both abilities, or neither' : 'Choose an ability'
  if (d.lower && !k.down) return 'Choose an ability'
  if (d.expertise && !k.skill) return 'Choose a skill'
  if ((d.valuables?.length ?? 0) > 1 && k.which === undefined) return 'Choose one'
  return ''
}

const isMagic = (it?: ItemDef) => !!it && (!!it.rarity || !!it.tags?.includes('magic') || !!it.bonus)
const nameOf = (reg: Registry, a: string) => reg.rules.abilities.find((x) => x.id === a)?.name ?? a
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const GEM = { gem: 'gemstone', art: 'piece of jewelry' }

function valuables(c: Character, reg: Registry, v: { n: number; gp: number; tag: 'gem' | 'art' }, uid: string): { char: Character; said: string } {
  const all = v.tag === 'gem' ? Object.values(reg.items).filter((i) => i.tags?.includes('treasure') && i.tags.includes(v.tag) && costCp(i.cost) === v.gp * 100) : [], it = all.length ? all[unbiased(() => die(all.length)) - 1] : undefined
  const one = GEM[v.tag], entry: InventoryEntry = it ? { uid, itemId: it.id, qty: v.n }
    : { uid, qty: v.n, custom: { id: `own_${uid}`, name: one[0].toUpperCase() + one.slice(1), type: 'gear', cost: `${v.gp.toLocaleString('en-US')} gp`, tags: ['treasure', v.tag] } }
  return { char: { ...c, inventory: [...c.inventory, entry] }, said: `${v.n} ${it ? it.name.toLowerCase() : v.tag === 'art' ? 'pieces of jewelry' : 'gemstones'} worth ${v.gp.toLocaleString('en-US')} GP each` }
}

/** Whether a card that offers extra draws can still give them: not once one that ends the drawing has come up. */
export const canDrawMore = (reg: Registry, d: Drawing) => !d.single && !d.drawn.some((x) => cardOf(reg, x).stops)

/** A drawn card's magic happens. `made`: for ids of new things. */
export function applyCard(c0: Character, reg: Registry, index: number, k: CardChoice, made: string): Character {
  const d0 = c0.draw, x = d0?.drawn[index]
  if (!d0 || !x || x.done) return c0
  const it = x.own ? undefined : reg.items[x.id], card = cardOf(reg, x), does = k.none ? {} : card.does ?? {}, said: string[] = []
  if (undecided(card, k)) return c0
  let c = c0, chosen: string[] = [], more = 0
  const instead = !!does.orDraw && !!k.draw, power = instead ? undefined : powersOf(it).find((p) => p.consumes)
  // nothing chosen where that's allowed: the card does nothing
  const nothing = !!k.none || (!!does.raise?.lower && !k.up)
  if (instead) { more = does.orDraw!; said.push(`${more} more draws`) }
  if (does.raise && k.up) {
    const r = does.raise, name = it!.name
    if (r.until) chosen = [k.up, ...(k.down ? [k.down] : [])]
    else {
      c = raise(c, reg, k.up, r.by, r.max ?? 30, name)
      if (r.lower && k.down) c = raise(c, reg, k.down, -r.lower, 1, name)
    }
    said.push(`${nameOf(reg, k.up)} +${r.by}`); if (r.lower && k.down) said.push(`${nameOf(reg, k.down)} −${r.lower}`)
  } else if (nothing) said.push('No effect')
  if (does.lower && k.down) {
    const n = roll(does.lower.dice, '').total
    if (does.lower.until) chosen = [k.down, String(n)]; else c = raise(c, reg, k.down, -n, 1, it!.name)
    said.push(`${nameOf(reg, k.down)} −${n}`)
  }
  if (does.valuables) { const v = valuables(c, reg, does.valuables[k.which ?? 0] ?? does.valuables[0], made); c = v.char; said.push(v.said) }
  if (does.ruin === 'all') {
    const keep = (e: InventoryEntry) => e.uid === d0.deck || !!e.unid || isMagic(itemOf(reg, e)), lost = c.inventory.filter((e) => !keep(e)), gone = new Set(lost.map((e) => e.uid))
    c = { ...c, currency: Object.fromEntries(Object.keys(c.currency).map((id) => [id, 0])), inventory: c.inventory.filter(keep).map((e) => (e.in && gone.has(e.in) ? { ...e, in: undefined } : e)) }
    said.push(lost.length ? `Lost every coin and ${plural(lost.length, 'ordinary item')}` : 'Lost every coin')
  } else if (does.ruin) {
    // whole coins of each kind, never worth more than the limit
    const share = does.ruin.share, wallet = c.currency, next = { ...wallet }
    let room = does.ruin.perLevel * c.level * 100, lost = 0
    for (const id of Object.keys(wallet)) { const cp = costCp(`1 ${id}`) ?? 0, n = cp ? Math.min(Math.ceil((wallet[id] ?? 0) * share), Math.floor(room / cp)) : 0; next[id] = (wallet[id] ?? 0) - n; room -= n * cp; lost += n * cp }
    c = { ...c, currency: next }; said.push(`Lost ${(lost / 100).toLocaleString('en-US')} GP in coins`)
  }
  if (does.talons) {
    const magic = c.inventory.filter((e) => e.uid !== d0.deck && e.dormant === undefined && (e.unid || isMagic(itemOf(reg, e))))
    if (does.talons === 'all') {
      const gone = new Set(magic.map((e) => e.uid))
      c = { ...c, inventory: c.inventory.filter((e) => !gone.has(e.uid)).map((e) => (e.in && gone.has(e.in) ? { ...e, in: undefined } : e)) }
      said.push(magic.length ? `Lost ${magic.map((e) => itemOf(reg, e)?.name ?? 'a magic item').join(', ')}` : 'No magic items to lose')
    } else if (magic.length) {
      const e = magic[unbiased(() => die(magic.length)) - 1]
      said.push(`${itemOf(reg, e)?.name} stops working until dawn`)
      c = { ...c, inventory: c.inventory.map((y) => (y === e ? { ...y, dormant: nowOf(c) } : y)) }
    } else said.push('No magic items to stop')
  }
  if (does.expertise && k.skill) {
    const name = reg.rules.skills.find((s) => s.id === k.skill)?.name ?? k.skill
    if (does.until) chosen = [`skill.${k.skill}`]
    else c = { ...c, customFeatures: [...c.customFeatures, { id: made, name: it!.name, description: card.text, effects: [{ proficiency: [`skill.${k.skill}`], expertise: [`skill.${k.skill}`] }] }] }
    said.push(`Expertise in ${name}`)
  }
  if (does.item) {
    const { name, description, days } = does.item
    c = { ...c, inventory: [...c.inventory, { uid: made, qty: 1, custom: { id: `own_${made}`, name, type: 'gear', description }, fades: days * dayOf(c) }] }
    said.push(name)
  }
  if (does.temp) { c = { ...c, hp: gainTemp(c.hp, tempModeOf(settingsOf(c, reg).options), does.temp, it!.name) }; said.push(`${does.temp} Temporary Hit Points`) }
  if (power && !nothing && (power.effects || power.note || power.lasts || power.conditions)) {
    const plain = `used:${power.id}:${it!.id}`, id = chosen.length ? chosenId(plain, chosen) : plain, was = (c.activeEffects ?? []).includes(id), rounds = lastsFor(c, { uid: made, p: power })
    const effectRounds = { ...c.effectRounds }, used = Object.fromEntries(Object.entries(c.resourcesUsed).filter(([r]) => !r.startsWith(`${id}/`))), given = { ...c.usesGiven }
    if (rounds) effectRounds[id] = rounds; else delete effectRounds[id]
    if (does.uses && !does.uses.power) {
      const n = roll(does.uses.dice, '').total
      given[anyId(id)] = (was ? anyLeft(c, id) ?? 0 : 0) + n
      said.push(`${n} to use`)
    } else for (const p of powersOf(it)) if (p.during === power.id && p.uses) {
      const r = does.uses?.power === p.id ? roll(does.uses.dice, '').total : p.uses, key = `${id}/${p.id}`
      // drawn again before it was used up: what's left of the first isn't lost
      const had = was ? (c.usesGiven?.[key] ?? p.uses) - (c.resourcesUsed[key] ?? 0) : 0
      given[key] = Math.max(0, had) + r
      if (does.uses?.power === p.id) said.push(`${p.name}: ${plural(r, 'time')}`)
    }
    c = { ...c, activeEffects: [...(c.activeEffects ?? []).filter((i) => i !== id), id], effectsOff: (c.effectsOff ?? []).filter((i) => i !== id), effectRounds, resourcesUsed: used, ...(Object.keys(given).length ? { usesGiven: given } : {}) }
  }
  const drawn: DrawnCard[] = d0.drawn.map((y, i) => (i === index ? { ...y, done: true, ...(said.length ? { said: said.join(', ').slice(0, 300) } : {}) } : y))
  return { ...c, draw: settle({ ...d0, may: d0.may + (canDrawMore(reg, d0) ? more : 0), drawn }) }
}

/** What applying a card changed, to take it back as long as nothing has touched it since. */
export interface CardUndo { index: number; before: Character; after: Character }
const changed = ({ before, after }: CardUndo) => (Object.keys({ ...before, ...after }) as (keyof Character)[]).filter((k) => k !== 'draw' && before[k] !== after[k])
export const canUndo = (c: Character, u: CardUndo) => c.draw?.id === u.after.draw?.id && c.draw?.drawn.length === u.after.draw?.drawn.length && changed(u).every((k) => JSON.stringify(c[k]) === JSON.stringify(u.after[k]))
/** As if its magic had never happened. The card is still drawn. */
export function undoCard(c: Character, u: CardUndo): Character {
  if (!canUndo(c, u)) return c
  const back = { ...c } as unknown as Record<string, unknown>
  for (const k of changed(u)) back[k] = u.before[k]
  const d = u.before.draw!
  return { ...(back as unknown as Character), draw: settle({ ...d, drawn: d.drawn.map((x, i) => (i === u.index ? { ...x, done: true, said: 'Undone' } : x)) }) }
}

// ---------- time ----------

/** Time has gone by: cards nobody drew in time fly from the deck, dormant items wake at dawn, and the Sun shines. */
export function tickDeck(c0: Character, from: number, seconds: number, reg: Registry, dawn: (day: number) => number): Character {
  let c = c0
  const d = c.draw
  if (d && !d.over && d.left > 0 && nowOf(c) - d.last >= DRAW_WITHIN) {
    const n = d.drawn.length
    // the same on every device that goes through this hour
    for (let i = 0; i < 200 && c.draw!.left > 0 && !c.draw!.over; i++) { const seed = `${d.id}${c.draw!.drawn.length}`; c = drawCard(c, reg, (most) => rollFor(seed, `1d${most}`), true) }
    const flew = c.draw!.drawn.length - n
    if (flew) endNotices.say.add(`An hour went by: ${plural(flew, 'card')} flew from the ${d.name}`)
  } else if (d && !d.over && d.left <= 0 && d.may > 0 && nowOf(c) - d.last >= DRAW_WITHIN) c = leaveExtra(c)
  if (seconds <= 0) return c
  const len = dayOf(c), day = (s: number) => { const n = Math.floor(s / len); return s - n * len < dawn(n) ? n - 1 : n }
  if (day(from + seconds) <= day(from)) return c
  if (c.inventory.some((e) => e.dormant !== undefined)) c = { ...c, inventory: c.inventory.map((e) => { if (e.dormant === undefined) return e; const { dormant: _was, ...rest } = e; void _was; return rest }) }
  for (const id of c.activeEffects ?? []) if (id.startsWith('used:')) for (const f of effectDef(reg, id)?.effects ?? []) if (f.dawnTemp)
    c = { ...c, hp: gainTemp(c.hp, tempModeOf(settingsOf(c, reg).options), f.dawnTemp, effectDef(reg, id)!.name) }
  return c
}
