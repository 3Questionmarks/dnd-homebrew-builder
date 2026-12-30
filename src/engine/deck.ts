// The Deck of Many Things and decks like it. How many cards will be drawn is declared first, then they come one at a
// time, and each does what it does before the next. Every card is a magic item too (content/items/cards.yaml): what it
// leaves on whoever draws it is the effect of using that item up, so its time counts down and it's in the history as any
// other. The drawing is on the character (`draw`), so the party can follow it from the character's card (online/draws.ts).
import { because } from './why'
import { costCp } from './coins'
import { compute, itemOf } from './compute'
import { roll } from './dice'
import { effectDef } from './effects'
import { tempAt } from './tempGiven'
import { anotherId, anyId, chosenId, lastsFor, powersOf, rollFor } from './powers'
import { nowOf } from './clock'
import { dayOf } from './calendar'
import { die, unbiased } from './random'
import { cardRest } from './cardRest'
import { damageTaken, defencesOf } from './damageTaken'
import { exhMax } from './exhaustion'
import { settingsOf } from './settings'
import { cardFeature, isLasting } from './cardFeatures'
import { raise, raiseBy } from './study'
import { damageTemp, gainTemp, tempModeOf } from './temphp'
import { endNotices } from './timed'
import type { CardDef, CardDoes, Character, DeckCard, DeckDef, Drawing, DrawnCard, Effect, InventoryEntry, ItemDef, Registry } from './types'

/** Within how long of the last card the next has to be drawn, in seconds. */
export const DRAW_WITHIN = 3600
/** The most cards that can be declared, or be in a deck. */
export const MOST_DRAWS = 50, MOST_CARDS = 100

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
  const i = weights.findIndex((w) => (at -= w) <= 0)
  return comesUp({ ...c, draw: { ...d, left: Math.max(0, d.left - 1), may: d.left > 0 ? d.may : d.may - 1, last: nowOf(c) } }, reg, deck[i], d.drawn.length, pick, flew)
}
/** This card of the deck is drawn, as number `at`, with what it does to the draws themselves. */
function comesUp(c: Character, reg: Registry, { id, own }: DeckCard, at: number, pick: (n: number) => number, flew?: boolean): Character {
  const d = c.draw!, e = entryOf(c), card = cardOf(reg, { id, own }), deck = e?.deck ?? [], offers: DeckCard[] = []
  if (card.offers) {
    const weights = weightsOf(reg, deck)
    for (let n = 0; n < card.offers; n++) {
      const all = weights.reduce((a, b) => a + b, 0)
      if (!all) break
      let k = pick(all)
      const j = weights.findIndex((w) => (k -= w) <= 0)
      weights[j] = 0
      offers.push({ id: deck[j].id, ...(deck[j].own ? { own: deck[j].own } : {}) })
    }
  }
  const one = deck.findIndex((k) => k.id === id && !k.gone), drawn: DrawnCard = { id, ...(own ? { own } : {}), ...(flew ? { flew } : {}), ...(offers.length ? { offers } : {}) }
  return {
    ...c, inventory: card.leaves ? c.inventory.map((x) => (x === e ? { ...x, deck: deck.map((k, j) => (j === one ? { ...k, gone: true } : k)) } : x)) : c.inventory,
    draw: { ...d, left: card.stops ? 0 : d.left + (card.draws ?? 0), may: card.stops ? 0 : d.may + (card.may ?? 0), drawn: [...d.drawn.slice(0, at), drawn, ...d.drawn.slice(at)] },
  }
}
/** Leave the extra draws a card allowed. */
export const leaveExtra = (c: Character): Character => (c.draw ? { ...c, draw: settle({ ...c.draw, may: 0 }) } : c)

/** One card on its own, held up instead of drawn. The item itself has already been used up. */
export const holdUp = (c: Character, it: ItemDef, id: string, when = Date.now()): Character => ({ ...c, draw: { id, when, name: it.name, single: true, declared: 1, left: 0, may: 0, last: nowOf(c), drawn: [{ id: it.id }] } })

// ---------- what a card does ----------

/** What the player decides about a card. */
export interface CardChoice { up?: string; down?: string; /** draw more or fewer instead, or stop */ draw?: boolean; /** one of `pick`, or a saving throw */ pick?: string; skills?: string[]; /** which of the cards offered */ keep?: number; /** Hit Point Dice spent */ dice?: number; /** which of the valuables */ which?: number; skill?: string; /** nothing can be chosen, so it does nothing */ none?: boolean }
const lowest = 5
/** The abilities that can go up or down for a card. */
export function canRaise(c: Character, reg: Registry, card: CardDef): string[] {
  const r = card.does?.raise, comp = compute(c, reg)
  return r ? reg.rules.abilities.map((a) => a.id).filter((a) => !r.max || comp.stat(`score.${a}`) < r.max) : []
}
export const canLower = (c: Character, reg: Registry): string[] => { const comp = compute(c, reg); return reg.rules.abilities.map((a) => a.id).filter((a) => comp.stat(`score.${a}`) > lowest) }
/** What still has to be decided before its magic can happen, or ''. */
export function undecided(card: CardDef, k: CardChoice, offers?: DeckCard[]): string {
  const d = card.does
  if (offers?.length && !offers[k.keep ?? -1]) return 'Choose a card'
  if (!d || k.none || ((d.orDraw || d.fewer) && k.draw)) return ''
  if ((d.pick || d.saves) && !(d.pick ?? d.saves)!.includes(k.pick ?? '')) return 'Choose one'
  if (d.skills && new Set(k.skills).size !== d.skills) return d.skills > 1 ? `Choose ${d.skills} skills` : 'Choose a skill'
  if (d.raise?.lower ? !!k.up !== !!k.down || (!!k.up && k.up === k.down) : d.raise && !k.up) return d.raise!.lower ? 'Choose both abilities, or neither' : 'Choose an ability'
  if (d.lower && !k.down) return 'Choose an ability'
  if (d.expertise && !k.skill) return 'Choose a skill'
  if ((d.valuables?.length ?? 0) > 1 && !d.allValuables && k.which === undefined) return 'Choose one'
  return ''
}

const isMagic = (it?: ItemDef) => !!it && (!!it.rarity || !!it.tags?.includes('magic') || !!it.bonus)
const nameOf = (reg: Registry, a: string) => reg.rules.abilities.find((x) => x.id === a)?.name ?? a
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const GEM = { gem: 'gemstone', art: 'piece of jewelry', ore: 'chunk of precious ore' }

function valuables(c: Character, reg: Registry, v: NonNullable<CardDoes['valuables']>[number], uid: string): { char: Character; said: string } {
  const n = typeof v.n === 'number' ? v.n : roll(v.n, '').total
  const all = v.tag === 'gem' ? Object.values(reg.items).filter((i) => i.tags?.includes('treasure') && i.tags.includes(v.tag) && costCp(i.cost) === v.gp * 100) : [], it = all.length ? all[unbiased(() => die(all.length)) - 1] : undefined
  const one = GEM[v.tag], entry: InventoryEntry = it ? { uid, itemId: it.id, qty: n }
    : { uid, qty: n, custom: { id: `own_${uid}`, name: one[0].toUpperCase() + one.slice(1), type: 'gear', cost: `${v.gp.toLocaleString('en-US')} gp`, tags: ['treasure', v.tag] } }
  return { char: { ...c, inventory: [...c.inventory, entry] }, said: `${n} ${it ? it.name.toLowerCase() : one.replace(/^\w+/, (w) => (n === 1 || v.tag === 'gem' ? w : `${w}s`)) + (n !== 1 && v.tag === 'gem' ? 's' : '')} worth ${v.gp.toLocaleString('en-US')} GP each` }
}

/** Whether a card that offers extra draws can still give them: not once one that ends the drawing has come up. */
export const canDrawMore = (reg: Registry, d: Drawing) => !d.single && !d.drawn.some((x) => cardOf(reg, x).stops)

/** A drawn card's magic happens. `made`: for ids of new things. */
export function applyCard(c: Character, reg: Registry, index: number, k: CardChoice, made: string): Character {
  const x = c.draw?.drawn[index]
  return x ? because(c, playCard(c, reg, index, k, made), cardOf(reg, x).title) : c
}
function playCard(c0: Character, reg: Registry, index: number, k: CardChoice, made: string): Character {
  const d0 = c0.draw, x = d0?.drawn[index]
  if (!d0 || !x || x.done) return c0
  const it = x.own ? undefined : reg.items[x.id], card = cardOf(reg, x), does = k.none ? {} : card.does ?? {}, said: string[] = []
  if (undecided(card, k, x.offers)) return c0
  let c = c0, chosen: string[] = [], more = 0
  // what's for good is a feature, so it can be seen and taken back
  const lasting: Effect[] = []
  const score = (a: string, by: number, limit: number) => {
    if (c.abilityAdjust?.override?.[a] != null) { c = raise(c, reg, a, by, limit, it!.name); return }
    const up = raiseBy(c, reg, a, by, limit)
    if (up.by) lasting.push({ add: { [`score.${a}`]: up.by, ...(up.max ? { [`max.${a}`]: up.max } : {}) } })
  }
  const comp = compute(c0, reg), most = comp.stat('hp'), instead = (!!does.orDraw || !!does.fewer) && !!k.draw, power = instead ? undefined : powersOf(it).find((p) => p.consumes)
  // nothing chosen where that's allowed: the card does nothing
  const nothing = !!k.none || (!!does.raise?.lower && !k.up)
  if (instead && does.fewer) said.push(plural(Math.min(does.fewer, d0.left), 'draw').replace(' ', ' fewer '))
  else if (instead) { more = does.orDraw!; said.push(`${more} more draws`) }
  if (does.halts) said.push(k.draw ? 'Stops drawing' : 'Goes on')
  if (does.scores) {
    const { abilities, by, max } = does.scores, up = abilities.filter((a) => comp.stat(`score.${a}`) < max)
    for (const a of up) score(a, by, max)
    said.push(up.length ? up.map((a) => `${nameOf(reg, a)} +${by}`).join(', ') : 'No effect')
  }
  if (does.pick) { chosen = [k.pick!]; said.push(k.pick![0].toUpperCase() + k.pick!.slice(1)) }
  if (does.skills || does.saves) {
    const keys = does.saves ? [`save.${k.pick}`] : k.skills!.map((s) => `skill.${s}`)
    if (does.until) chosen = keys
    else lasting.push({ proficiency: keys })
    said.push(`Proficiency in ${does.saves ? `${nameOf(reg, k.pick!)} saving throws` : k.skills!.map((s) => reg.rules.skills.find((y) => y.id === s)?.name ?? s).join(', ')}`)
  }
  if (does.count) { const n = roll(does.count.dice, '').total; chosen = [String(n)]; said.push(`${n} ${does.count.name}`) }
  if (does.ages) { const n = roll(does.ages, '').total, older = unbiased(() => die(20)) % 2 === 0; chosen = [String(n), older ? 'older' : 'younger']; said.push(`${plural(n, 'year')} ${chosen[1]}`) }
  if (does.hp && !instead) { const n = does.hp === 'count' ? +chosen[0] : does.hp; if (c.hp.current != null && c.hp.current > 0) c = { ...c, hp: { ...c.hp, current: c.hp.current + n } } }
  if (does.damage) {
    // a fall: as many d6 as it's tens of feet
    const fell = does.damage.match(/^\((\w+)\)/), dice = fell ? roll(fell[1], '').total : 0, r = roll(fell ? does.damage.replace(fell[0], String(dice)) : does.damage, ''), type = does.damage.split(' ')[1], took = damageTaken([{ amount: r.total, type }], { from: 'other' }, [], (t) => defencesOf(comp, t)).total
    const { hp, left } = damageTemp(c.hp, tempModeOf(settingsOf(c, reg).options), took), cut = does.drains ? Math.max(0, Math.min(took, most - does.drains)) : 0, current = Math.max(0, Math.min((c.hp.current ?? most) - left, most - cut))
    if (does.drains) chosen = [String(cut)]
    c = { ...c, hp: { ...hp, current }, ...(current ? {} : { deathSaves: c.hp.current === 0 ? { success: c.deathSaves?.success ?? 0, fail: Math.min(3, (c.deathSaves?.fail ?? 0) + 1) } : { success: 0, fail: 0 } }) }
    said.push(`${dice ? `Fell ${dice * 10} feet, ` : ''}${took} ${type} damage`)
  }
  if (does.down) c = { ...c, hp: { ...c.hp, current: 0, temp: 0, tempSources: c.hp.tempSources && [] }, deathSaves: { success: 0, fail: 0 }, activeEffects: (c.activeEffects ?? []).filter((i) => i !== 'stable') }
  if (does.exhaustion) { const n = roll(does.exhaustion, '').total; c = { ...c, exhaustion: Math.min(exhMax(settingsOf(c, reg).options), (c.exhaustion ?? 0) + n) }; said.push(plural(n, 'Exhaustion level')) }
  if (does.rest) { const r = cardRest(c, reg, does.rest, k.dice ?? 0); c = r.char; said.push(...r.said) }
  if (does.raise && k.up) {
    const r = does.raise
    if (r.until) chosen = [k.up, ...(k.down ? [k.down] : [])]
    else {
      score(k.up, r.by, r.max ?? 30)
      if (r.lower && k.down) score(k.down, -r.lower, 1)
    }
    said.push(`${nameOf(reg, k.up)} +${r.by}`); if (r.lower && k.down) said.push(`${nameOf(reg, k.down)} −${r.lower}`)
  } else if (nothing) said.push('No effect')
  if (does.lower && k.down) {
    const n = roll(does.lower.dice, '').total
    if (does.lower.until) chosen = [k.down, String(n)]; else score(k.down, -n, 1)
    said.push(`${nameOf(reg, k.down)} −${n}`)
  }
  if (does.valuables) for (const [i, one] of (does.allValuables ? does.valuables : [does.valuables[k.which ?? 0] ?? does.valuables[0]]).entries()) { const v = valuables(c, reg, one, i ? `${made}${i}` : made); c = v.char; said.push(v.said) }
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
    else lasting.push({ proficiency: [`skill.${k.skill}`], expertise: [`skill.${k.skill}`] })
    said.push(`Expertise in ${name}`)
  }
  if (does.item) {
    const { name, description, days } = does.item
    c = { ...c, inventory: [...c.inventory, { uid: made, qty: 1, custom: { id: `own_${made}`, name, type: 'gear', description }, fades: days * dayOf(c) }] }
    said.push(name)
  }
  if (does.temp) { c = { ...c, hp: gainTemp(c.hp, tempModeOf(settingsOf(c, reg).options), does.temp, it!.name) }; said.push(`${does.temp} Temporary Hit Points`) }
  let on: string | undefined
  if (power && !nothing && (power.effects || power.note || power.lasts || power.conditions)) {
    const plain = `used:${power.id}:${it!.id}`, id = anotherId(c, chosen.length ? chosenId(plain, chosen) : plain), rounds = lastsFor(c, { uid: made, p: power })
    const effectRounds = { ...c.effectRounds }, used = Object.fromEntries(Object.entries(c.resourcesUsed).filter(([r]) => !r.startsWith(`${id}/`))), given = { ...c.usesGiven }
    if (rounds) effectRounds[id] = rounds; else delete effectRounds[id]
    if (does.uses && !does.uses.power) {
      const n = roll(does.uses.dice, '').total
      given[anyId(id)] = n
      said.push(`${n} to use`)
    } else for (const p of powersOf(it)) if (p.during === power.id && p.uses) {
      const r = does.uses?.power === p.id ? roll(does.uses.dice, '').total : p.uses, key = `${id}/${p.id}`
      given[key] = r
      if (does.uses?.power === p.id) said.push(`${p.name}: ${plural(r, 'time')}`)
    }
    c = { ...c, resourcesUsed: used, ...(Object.keys(given).length ? { usesGiven: given } : {}) }
    if (isLasting(it!, power)) on = id
    else c = { ...c, activeEffects: [...(c.activeEffects ?? []), id], effectsOff: (c.effectsOff ?? []).filter((i) => i !== id), effectRounds }
  }
  if (on || lasting.length) c = { ...c, customFeatures: [...c.customFeatures, cardFeature(reg, it!, made, on, lasting)] }
  const drawn: DrawnCard[] = d0.drawn.map((y, i) => (i === index ? { ...y, done: true, ...(said.length ? { said: said.join(', ').slice(0, 300) } : {}) } : y))
  const stop = does.halts && k.draw, next: Character = { ...c, draw: { ...d0, left: stop ? 0 : Math.max(0, d0.left - (instead ? does.fewer ?? 0 : 0)), may: stop ? 0 : d0.may + (canDrawMore(reg, d0) ? more : 0), drawn } }
  const kept = x.offers?.[k.keep ?? -1]
  if (!kept) return { ...next, draw: settle(next.draw!) }
  drawn[index] = { ...drawn[index], said: `Kept the ${cardOf(reg, kept).title}` }
  return comesUp(next, reg, kept, index + 1, (n) => unbiased(() => die(n)), x.flew)
}

/** What applying a card changed, to take it back as long as nothing has touched it since. */
export interface CardUndo { index: number; before: Character; after: Character }
const changed = ({ before, after }: CardUndo) => (Object.keys({ ...before, ...after }) as (keyof Character)[]).filter((k) => k !== 'draw' && k !== 'why' && before[k] !== after[k])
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
  for (const x of [...(c.activeEffects ?? []).flatMap((id) => (id.startsWith('used:') ? effectDef(reg, id) ?? [] : [])), ...c.customFeatures]) for (const f of x.effects ?? []) if (f.dawnTemp)
    c = because(c, { ...c, hp: gainTemp(c.hp, tempModeOf(settingsOf(c, reg).options), f.dawnTemp, x.name) }, x.name)
  return tempAt(c, reg, 'dawn')
}
