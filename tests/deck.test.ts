import { describe, expect, it } from 'vitest'
import { compute, itemOf } from '../src/engine/compute'
import { advanceClock, passTime, putClock } from '../src/engine/clock'
import { allCards, applyCard, canRaise, canUndo, cardOf, declare, drawCard, holdUp, leaveExtra, openDeck, undecided, undoCard, waiting, weightsOf, type CardChoice } from '../src/engine/deck'
import { heal } from '../src/engine/casts'
import { effectDef } from '../src/engine/effects'
import { buildRegistry } from '../src/engine/loader'
import { isLasting, settleCards } from '../src/engine/cardFeatures'
import { raise } from '../src/engine/study'
import { inShort } from '../src/ui/OwnFeature'
import { powersOf, powerStop, stackId, usedId, usePower } from '../src/engine/powers'
import type { CardDef, Character, DeckCard, InventoryEntry } from '../src/engine/types'
import { EFFECTS } from '../src/engine/diceLook'
import { cardOf as partyCard } from '../src/online/campaigns'
import { tagsOf } from '../src/online/cardTags'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), many = reg.items.deck_of_many_things, few = reg.items.deck_of_a_few_things
const deckEntry = (deck?: DeckCard[], itemId = many.id): InventoryEntry => ({ uid: 'deck', itemId, qty: 1, ...(deck ? { deck } : {}) })
const make = (more: Partial<Character> = {}): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), id: 'me', ownRules: true, level: 5, classId: 'fighter', speciesId: 'human', inventory: [deckEntry()], clock: { day: 0, sec: 12 * 3600 }, ...more })
const only = (...ids: string[]) => ids.map((id) => ({ id }))
const go = (c: Character, n: number) => declare(c, reg, 'deck', n, 'd1')
const first = () => 1
/** draw one from a deck with only this card in it, and let it happen */
const play = (id: string, k: CardChoice = {}, more: Partial<Character> = {}) => { const c = drawCard(go(make({ ...more, inventory: [deckEntry(only(id)), ...(more.inventory ?? [])] }), 1), reg, first); return applyCard(c, reg, 0, k, 'new1') }
const comp = (c: Character) => compute(c, reg)
const score = (c: Character, a: string) => comp(c).stat(`score.${a}`)
const ANY: CardChoice = { up: 'str', down: 'dex', which: 0, skill: 'history' }
const choice = (card: CardDef): CardChoice => (card.offers ? { keep: 0 } : card.does?.pick || card.does?.saves ? { pick: (card.does.pick ?? card.does.saves)![0] } : card.does?.skills ? { skills: ['arcana', 'history', 'nature'].slice(0, card.does.skills) } : card.does?.lower ? { down: 'wis' } : card.does?.raise && !card.does.raise.lower ? { up: 'str' } : ANY)

describe('the decks', () => {
  it('have the cards of the book, and as many small ones', () => {
    expect(many.deck!.sets.map((s) => s.cards.length)).toEqual([13, 22]); expect(few.deck!.sets.map((s) => s.cards.length)).toEqual([22])
    for (const s of [...many.deck!.sets, ...few.deck!.sets]) for (const id of s.cards) expect(reg.items[id]?.card, id).toBeTruthy()
    expect(allCards(reg)).toHaveLength(154)
    for (const c of allCards(reg)) { for (const f of c.card!.fx) expect(EFFECTS, c.name).toContain(f); expect(c.description).toContain(c.card!.text) }
  })
  it('come up as often as in the book', () => {
    const odds = (set: number) => weightsOf(reg, only(...many.deck!.sets[set].cards))
    expect(odds(0)).toEqual([...Array(12).fill(8), 4]); expect(odds(1).reduce((a, b) => a + b)).toBe(100)
  })
  it('are the smaller one three times in four', () => {
    expect(openDeck(many.deck!, () => 75)).toHaveLength(13); expect(openDeck(many.deck!, () => 76)).toHaveLength(22)
  })
})

describe('drawing', () => {
  it('takes as many as were declared, one at a time', () => {
    let c = go(make({ inventory: [deckEntry(only('card_key', 'card_rogue'))] }), 2)
    c = drawCard(c, reg, first); expect(c.draw).toMatchObject({ left: 1, drawn: [{ id: 'card_key' }] })
    expect(drawCard(c, reg, first)).toBe(c) // its magic comes first
    c = applyCard(c, reg, 0, {}, 'x'); c = drawCard(c, reg, () => 9); c = applyCard(c, reg, 1, {}, 'y')
    expect(c.draw).toMatchObject({ over: true, left: 0 }); expect(c.draw!.drawn.map((d) => d.id)).toEqual(['card_key', 'card_rogue'])
    expect(drawCard(c, reg, first)).toBe(c); expect(comp(c).errors).toEqual([])
  })
  it('puts cards back, but not the Fool, whose extra draw is free', () => {
    let c = go(make({ inventory: [deckEntry(only('card_fool', 'card_key'))] }), 1)
    c = applyCard(drawCard(c, reg, first), reg, 0, {}, 'x')
    expect(c.draw).toMatchObject({ left: 1 }); expect(c.draw!.over).toBeUndefined()
    expect(c.inventory[0].deck).toEqual([{ id: 'card_fool', gone: true }, { id: 'card_key' }])
    c = applyCard(drawCard(c, reg, first), reg, 1, {}, 'x')
    expect(c.draw!.drawn[1].id).toBe('card_key'); expect(c.draw!.over).toBe(true); expect(c.inventory[0].deck![1].gone).toBeUndefined()
  })
  it('lets the Jester give Advantage or two more draws, which can be left', () => {
    const adv = play('card_jester'); expect(comp(adv).activeEffects).toContain('used:use_card:card_jester'); expect(adv.draw!.over).toBe(true)
    const more = play('card_jester', { draw: true }); expect(more.activeEffects ?? []).toEqual([]); expect(more.draw).toMatchObject({ may: 2, left: 0 }); expect(more.draw!.over).toBeUndefined()
    expect(leaveExtra(more).draw!.over).toBe(true)
  })
  it('ends with the Donjon and the Void', () => {
    const c = applyCard(drawCard(go(make({ inventory: [deckEntry(only('card_void'))] }), 5), reg, first), reg, 0, {}, 'x')
    expect(c.draw).toMatchObject({ over: true, left: 0 }); expect(comp(c).conditions.map((x) => x.id)).toContain('incapacitated')
  })
  it('ends when the deck is gone or empty', () => {
    const c = go(make(), 3); expect(drawCard({ ...c, inventory: [] }, reg).draw!.over).toBe(true)
    expect(go(make({ inventory: [deckEntry([{ id: 'card_fool', gone: true }])] }), 1).draw).toBeUndefined()
  })
  it("doesn't start over one that's going on", () => { const c = go(make(), 3); expect(go(c, 1)).toBe(c) })
  it('has cards the DM made up', () => {
    const own = { title: 'Goose', text: 'A goose.', leaves: true }, c = applyCard(drawCard(go(make({ inventory: [deckEntry([{ id: 'own1', own }])] }), 1), reg, first), reg, 0, {}, 'x')
    expect(cardOf(reg, c.draw!.drawn[0]).title).toBe('Goose'); expect(c.draw!.over).toBe(true); expect(c.inventory[0].deck![0].gone).toBe(true)
  })
})

describe('an hour', () => {
  const c = go(make({ inventory: [deckEntry(only('card_key', 'card_rogue', 'card_moon'))] }), 3)
  it('is enough to wait', () => expect(passTime(c, 3594, reg).draw!.drawn).toEqual([]))
  it('later the rest fly out by themselves, the same everywhere', () => {
    const a = passTime(c, 3600, reg), b = passTime(passTime(c, 1800, reg), 1800, reg)
    expect(a.draw!.drawn).toHaveLength(3); expect(a.draw!.drawn.every((x) => x.flew)).toBe(true); expect(a.draw!.left).toBe(0); expect(b.draw!.drawn).toEqual(a.draw!.drawn)
    const done = [0, 1, 2].reduce((x, i) => applyCard(x, reg, i, {}, `n${i}`), a); expect(waiting(done.draw)).toBe(-1); expect(done.draw!.over).toBe(true)
  })
  it('counts from the last card, and not when the clock is put right', () => {
    const one = applyCard(drawCard(passTime(c, 3000, reg), reg, first), reg, 0, {}, 'x')
    expect(passTime(one, 3000, reg).draw!.drawn).toHaveLength(1)
    expect(advanceClock(putClock(one, 40 * 3600), 60, undefined, reg).draw!.drawn).toHaveLength(1)
  })
  it('stops when one of them ends the drawing', () => {
    const d = passTime(go(make({ inventory: [deckEntry(only('card_donjon'))] }), 9), 3600, reg); expect(d.draw!.drawn).toHaveLength(1)
  })
  it('takes away extra draws nobody made', () => expect(passTime(play('card_jester', { draw: true }), 3600, reg).draw!.over).toBe(true))
})

describe('a single card', () => {
  const have = (id: string, more: Partial<Character> = {}) => make({ inventory: [{ uid: 'a', itemId: id, qty: 1 }], ...more }), power = (c: Character) => comp(c).powers
  it('has a property of its own once a day, and not what it does in a deck', () => {
    for (const it of allCards(reg).filter((i) => i.id.startsWith('card_'))) {
      const list = power(have(it.id)).filter((x) => !x.p.during); expect(list, it.name).toHaveLength(1)
      expect(list[0].p, it.name).toMatchObject({ uses: it.id === 'card_key' ? 5 : 1, carried: true }); expect(list[0].p.consumes, it.name).toBeFalsy()
      const after = usePower(have(it.id), comp(have(it.id)), list[0]); expect(after.inventory, it.name).toHaveLength(1); const over = { ...after, activeEffects: [] }; expect(powerStop(over, comp(over), power(over)[0]) === '', it.name).toBe(it.id === 'card_key')
    }
  })
  it('gives what it says for as long as it says', () => {
    const c = have('card_star'), on = usePower(c, comp(c), power(c)[0])
    expect(comp(on).activeEffects).toHaveLength(1); expect(passTime(on, 600, reg).activeEffects ?? []).toEqual([])
    const w = have('card_moon'), wolf = usePower(w, comp(w), power(w)[0]); expect(comp(wolf).attacks[0].damage).toContain('1d6 force')
  })
  it('stays in its deck when its book is off', () => {
    const off = buildRegistry([], ['@The Book of Many Things/*'])
    expect(allCards(off)).toHaveLength(88); expect(off.items.card_sun.switchedOff).toBe(true)
  })
})

describe('taking back', () => {
  it('puts things back as they were, unless they have changed since', () => {
    const c = drawCard(go(make({ inventory: [deckEntry(only('card_ruin')), { uid: 'r', itemId: 'rope', qty: 1 }], currency: { cp: 0, sp: 0, gp: 9, pp: 0 } }), 2), reg, first), after = applyCard(c, reg, 0, {}, 'x'), u = { index: 0, before: c, after }
    expect(after.currency.gp).toBe(0)
    const back = undoCard(after, u); expect(back.currency.gp).toBe(9); expect(back.inventory).toHaveLength(2); expect(back.draw).toMatchObject({ left: 1, drawn: [{ done: true, said: 'Undone' }] })
    const spent = { ...after, currency: { ...after.currency, gp: 3 } }; expect(canUndo(spent, u)).toBe(false); expect(undoCard(spent, u)).toBe(spent)
  })
  it('does nothing when there is nothing to choose', () => {
    const c = drawCard(go(make({ inventory: [deckEntry(only('card_star'))] }), 1), reg, first), n = applyCard(c, reg, 0, { none: true }, 'x')
    expect(n.draw).toMatchObject({ over: true, drawn: [{ said: 'No effect' }] })
  })
})

describe('every card', () => {
  it('does something without an error, from a deck and on its own', () => {
    for (const it of allCards(reg)) {
      const k = choice(it.card!), a = play(it.id, k)
      expect(a.draw!.drawn[0].done, it.name).toBe(true); expect(comp(a).errors, it.name).toEqual([])
      for (const e of a.activeEffects ?? []) { expect(e.length, e).toBeLessThanOrEqual(60); expect(effectDef(reg, e)?.name, e).toContain(it.name); expect(JSON.stringify(effectDef(reg, e)), e).not.toContain('{pick') }
      const b = applyCard(holdUp(make(), it, 's'), reg, 0, k, 'n'); expect(b.draw!.over, it.name).toBe(true); const kinds = (c: Character) => (c.activeEffects ?? []).map((x) => x.replace(/([~,])\d+(,\w+)?:/, '$1:')); expect(kinds(b), it.name).toEqual(kinds(a)) // dice aside
    }
  })
  it('asks first where the player decides', () => {
    const ask = (id: string, k: CardChoice) => !!undecided(reg.items[id].card!, k)
    expect(ask('card_star', {})).toBe(true); expect(ask('card_balance', {})).toBe(false); expect(ask('card_balance', { up: 'str' })).toBe(true); expect(ask('card_balance', { up: 'str', down: 'str' })).toBe(true)
    expect(ask('card_gem', {})).toBe(true); expect(ask('card_throne', {})).toBe(true); expect(ask('card_puzzle', {})).toBe(true); expect(ask('card_jester', { draw: true })).toBe(false)
  })
})

describe('the Deck of Many Things', () => {
  it('raises and lowers scores for good, as far as they go', () => {
    const c = make(); expect(score(play('card_star', { up: 'str' }), 'str')).toBe(score(c, 'str') + 2)
    const b = play('card_balance', { up: 'str', down: 'dex' }); expect([score(b, 'str'), score(b, 'dex')]).toEqual([score(c, 'str') + 2, score(c, 'dex') - 2])
    const p = play('card_puzzle', { down: 'int' }); expect(score(c, 'int') - score(p, 'int')).toBeGreaterThanOrEqual(2); expect(score(c, 'int') - score(p, 'int')).toBeLessThanOrEqual(5); expect(p.draw!.may).toBe(1)
    const high = make({ abilityAdjust: { override: { str: 23 } } }); expect(score(play('card_star', { up: 'str' }, { abilityAdjust: high.abilityAdjust }), 'str')).toBe(24)
    expect(canRaise(make({ abilityAdjust: { override: { str: 22 } } }), reg, reg.items.card_balance.card!)).not.toContain('str')
  })
  it("doesn't touch anything when the Balance is left alone", () => { const c = play('card_balance'); expect(c.abilityAdjust).toBeUndefined(); expect(c.draw!.drawn[0].said).toBe('No effect') })
  it('takes wealth and ordinary things with Ruin, and magic with Talons, but never the deck', () => {
    const inventory: InventoryEntry[] = [{ uid: 'bag', itemId: 'backpack', qty: 1 }, { uid: 'ring', itemId: Object.values(reg.items).find((i) => i.name === 'Ring of Protection')!.id, qty: 1, in: 'bag' }]
    const ruin = play('card_ruin', {}, { inventory, currency: { gp: 500, sp: 3 } }); expect(ruin.currency).toEqual({ gp: 0, sp: 0 }); expect(ruin.inventory.map((e) => [e.uid, e.in])).toEqual([['deck', undefined], ['ring', undefined]])
    expect(play('card_talons', {}, { inventory }).inventory.map((e) => e.uid)).toEqual(['deck', 'bag'])
  })
  it('gives gems and Expertise', () => {
    const g = play('card_gem', { which: 1 }).inventory[1]; expect(g.qty).toBe(50); expect(itemOf(reg, g)!.cost).toBe('1,000 gp'); expect(itemOf(reg, play('card_gem', { which: 0 }).inventory[1])!.cost).toBe('2,000 gp')
    const t = play('card_throne', { skill: 'history' }); expect(comp(t).stat('skill.history')).toBe(comp(make()).stat('int') + 2 * comp(t).stat('prof'))
  })
  it('counts Wishes, and adds those of a second Moon', () => {
    const wishes = (c: Character) => comp(c).powers.filter((p) => p.p.name === 'Cast Wish'), count = (c: Character) => wishes(c).reduce((n, p) => n + p.p.uses!, 0)
    let c = play('card_moon'); const n = count(c); expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(3)
    c = applyCard({ ...c, draw: { ...c.draw!, over: undefined, drawn: [{ id: 'card_moon' }] } }, reg, 0, {}, 'z'); const all = count(c); expect(all).toBeGreaterThan(n)
    for (let i = 0; i < all; i++) c = usePower({ ...c, turnUsed: {} }, comp({ ...c, turnUsed: {} }), wishes(c)[0])
    expect(wishes(c)).toEqual([])
  })
  it('gives the Sun\'s Temporary Hit Points at every dawn', () => { const c = play('card_sun'); expect(c.hp.temp).toBe(0); expect(passTime(c, 24 * 3600, reg).hp.temp).toBe(10) })
  it('lasts 72 hours for the Fool, and the Comet leaves a year of Advantage', () => {
    const f = play('card_fool'); expect(f.effectRounds!['used:use_card:card_fool']).toBe(43200)
    const c = play('card_comet'), x = comp(c).powers.find((p) => p.p.name === 'Defeat Your Foe')!, after = usePower(c, comp(c), x)
    expect(after.activeEffects).toEqual(['used:defeat_your_foe:card_comet']); expect(comp(after).errors).toEqual([]); expect(effectDef(reg, after.activeEffects![0])!.effects![0].advantage).toEqual(['deathSave'])
  })
})

describe('the Deck of a Few Things', () => {
  it('changes scores only for a while', () => {
    const c = make(), s = play('lesser_star', { up: 'str' }); expect(s.abilityAdjust).toBeUndefined(); expect(score(s, 'str')).toBe(score(c, 'str') + 2); expect(effectDef(reg, s.activeEffects![0])!.rest).toBe('ends')
    const b = play('lesser_balance', { up: 'wis', down: 'dex' }); expect([score(b, 'wis'), score(b, 'dex')]).toEqual([score(c, 'wis') + 2, score(c, 'dex') - 2])
    const p = play('lesser_puzzle', { down: 'int' }), n = score(c, 'int') - score(p, 'int'); expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(4)
  })
  it('takes at most 25 GP a level', () => { const { level } = make(); expect(play('lesser_ruin', {}, { currency: { gp: 10000 } }).currency.gp).toBe(10000 - 25 * level); expect(play('lesser_ruin', {}, { currency: { gp: 20 } }).currency.gp).toBe(10) })
  it('lets you use 1d3 different favors of the Moon', () => {
    const favors = (c: Character) => comp(c).powers.filter((p) => p.uid === 'used:use_card:lesser_moon')
    let c = play('lesser_moon'); const n = c.usesGiven!['used:use_card:lesser_moon/any']; expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(3); expect(favors(c)).toHaveLength(7)
    for (let i = 0; i < n; i++) { expect(favors(c)).toHaveLength(7 - i); c = usePower(c, comp(c), favors(c)[0]) }
    expect(favors(c)).toEqual([]); expect(c.activeEffects).toEqual([]); expect(c.resourcesUsed).toEqual({})
  })
  it('gives the Throne\'s Expertise for a day and its deed for a week', () => {
    const c = play('lesser_throne', { skill: 'insight' }), more = comp(c).stat('skill.insight') - comp(make()).stat('skill.insight'); expect(more).toBeGreaterThan(0); expect(c.inventory[1].custom!.name).toBe('Deed of Nobility')
    const day = passTime(c, 24 * 3600, reg); expect(comp(day).stat('skill.insight')).toBe(comp(make()).stat('skill.insight')); expect(day.inventory).toHaveLength(2); expect(passTime(day, 6 * 24 * 3600, reg).inventory).toHaveLength(1)
  })
  it('gives both the Jester\'s Advantage and its draws', () => { const c = play('lesser_jester'); expect(c.activeEffects).toHaveLength(1); expect(c.draw!.may).toBe(2) })
  it('allows three cards, and then rests for 7 days', () => {
    const c = declare({ ...make(), inventory: [{ uid: 'deck', itemId: few.id, qty: 1 }] }, reg, 'deck', 9, 'a'); expect(c.draw!.declared).toBe(3)
    const over = { ...c, draw: { ...c.draw!, over: true } }; expect(declare(over, reg, 'deck', 1, 'b')).toBe(over)
    expect(declare(passTime(over, 7 * 24 * 3600, reg), reg, 'deck', 1, 'b').draw!.id).toBe('b')
  })
  it('says the same on the deck as on its cards', () => { for (const id of few.deck!.sets[0].cards) expect(few.description).toContain(`**${reg.items[id].card!.title}.** ${reg.items[id].card!.text}`) })
  it('puts one magic item to sleep until dawn', () => {
    const inventory: InventoryEntry[] = [{ uid: 'ring', itemId: Object.values(reg.items).find((i) => i.name === 'Ring of Protection')!.id, qty: 1, equipped: true, attuned: true }]
    const before = comp(make({ inventory })).stat('ac'), c = play('lesser_talons', {}, { inventory }); expect(comp(c).stat('ac')).toBe(before - 1)
    expect(comp(passTime(c, 24 * 3600, reg)).stat('ac')).toBe(before)
  })
})

describe('the Deck of Many More Things, its milder one and the Deck of Wonder', () => {
  const at = (hp: number | null, more: Partial<Character> = {}): Partial<Character> => ({ hp: { current: hp, temp: 0 }, ...more })
  const ids = ['deck_of_many_more_things', 'deck_of_a_few_more_things', 'deck_of_wonder']
  it('has every card, and says on the deck what they do', () => {
    expect(ids.map((id) => reg.items[id].deck!.sets.map((s) => new Set(s.cards).size))).toEqual([[44, 66], [44, 66], [13, 22]])
    for (const id of ids) for (const c of reg.items[id].deck!.sets.flatMap((s) => s.cards)) { const card = reg.items[c]?.card; expect(card, c).toBeDefined(); if (!/^(card|lesser)_/.test(c)) expect(reg.items[id].description).toContain(card!.text.replaceAll('\n', '\n\n')) }
  })
  it('raises scores for good, up to their limit', () => {
    const c = make(); expect(score(play('more_expert'), 'dex')).toBe(score(c, 'dex') + 2); expect(score(play('more_mage', {}, { abilityAdjust: { override: { int: 21 } } }), 'int')).toBe(22)
    const l = play('more_lance', {}, { abilityAdjust: { override: { str: 20 } } }); expect(score(l, 'str')).toBe(20); expect(score(l, 'wis')).toBe(score(c, 'wis') + 1)
  })
  it('hurts, and takes Hit Points away', () => {
    const p = play('fewer_pit'); expect(p.hp.current).toBeLessThan(comp(p).stat('hp')); expect(effectDef(reg, p.activeEffects![0])!.conditions).toEqual(['prone'])
    const most = comp(make()).stat('hp'), e = play('wonder_end'), cut = most - comp(e).stat('hp'); expect(comp(e).stat('hp')).toBeGreaterThanOrEqual(Math.min(most, 10)); expect(cut).toBeGreaterThanOrEqual(0); expect(e.hp.current).toBeLessThanOrEqual(comp(e).stat('hp'))
    const x = play('fewer_corpse'); expect(x.hp.current).toBe(0); expect(comp(x).deathSaveAgain).toBe(true); const up = heal(x, 5, most, reg); expect(up.hp.current).toBe(5); expect(comp(up).deathSaveAgain).toBe(false)
  })
  it('adds Hit Points to those you have', () => { const c = play('more_giant', {}, at(3)); expect(c.hp.current).toBe(23); expect(comp(c).stat('hp')).toBe(comp(make()).stat('hp') + 20) })
  it('rests without time going by', () => {
    const tired = at(1, { exhaustion: 2, hitDiceUsed: 1 }), c = play('more_campfire', {}, tired); expect([c.hp.current, c.exhaustion, c.hitDiceUsed ?? 0]).toEqual([null, 1, 0]); expect(c.clock).toEqual(make().clock)
    const s = play('fewer_campfire', { dice: 1 }, at(1)); expect(s.hitDiceUsed).toBe(1); expect(s.hp.current ?? 99).toBeGreaterThan(1)
  })
  it('gives proficiency in skills and a saving throw', () => {
    const c = play('more_ship', { skills: ['arcana', 'history', 'nature'] }); expect(['arcana', 'history', 'nature'].every((s) => comp(c).proficiencies.has(`skill.${s}`))).toBe(true); expect(comp(play('wonder_student', { pick: 'wis' })).proficiencies.has('save.wis')).toBe(true)
  })
  const deckOf3 = (...cards: string[]) => ({ ...make(), inventory: [{ uid: 'deck', itemId: 'deck_of_many_more_things', qty: 1, deck: cards.map((id) => ({ id })) }] })
  const topOf = (c: Character, n: number) => drawCard(declare(c, reg, 'deck', n, 'd'), reg, first)
  it('stops with the Humanoid, and draws fewer with the Stairway', () => {
    const c = topOf(deckOf3('more_humanoid', 'more_path'), 5); expect(applyCard(c, reg, 0, { draw: true }, 'm').draw).toMatchObject({ left: 0, over: true }); expect(applyCard(c, reg, 0, { draw: false }, 'm').draw!.left).toBe(4)
    const s = topOf(deckOf3('more_stairway'), 5), fewer = applyCard(s, reg, 0, { draw: true }, 'm'); expect(fewer.draw!.left).toBe(2); expect(fewer.activeEffects ?? []).toEqual([]); expect(applyCard(s, reg, 0, { draw: false }, 'm').customFeatures).toHaveLength(1)
  })
  it('lets the Tower keep one of two, which then does what it does', () => {
    const c = topOf(deckOf3('more_tower', 'more_path', 'more_prisoner'), 3), offers = c.draw!.drawn[0].offers!; expect(new Set(offers.map((o) => o.id)).size).toBe(2); expect(c.draw!.left).toBe(2)
    expect(applyCard(c, reg, 0, {}, 'm')).toBe(c)
    const kept = applyCard(c, reg, 0, { keep: 1 }, 'm'); expect(kept.draw!.drawn.map((x) => [x.id, !!x.done])).toEqual([['more_tower', true], [offers[1].id, false]]); expect(kept.draw!.over).toBeUndefined()
    expect(applyCard(kept, reg, 1, {}, 'n').draw!.drawn[1].done).toBe(offers[1].id === 'more_tower' ? undefined : true)
  })
})

describe('the same card again', () => {
  /** draw a card this often, with hours in between */
  const times = (id: string, n: number, hours = 0, k: CardChoice = {}) => {
    let c = make({ inventory: [deckEntry(only(id, id, id))] })
    for (let i = 0; i < n; i++) { c = applyCard(drawCard(declare({ ...c, draw: undefined }, reg, 'deck', 1, `d${i}`), reg, first), reg, 0, k, `n${i}`); if (hours) c = passTime(c, hours * 3600, reg) }
    return c
  }
  const tags = (c: Character) => tagsOf(partyCard(c, reg), reg).filter((t) => !t.condition)
  it('runs beside the first, each for its own time', () => {
    const c = times('card_jester', 2, 24); expect(c.activeEffects).toEqual(['used:use_card:card_jester', 'used:use_card:card_jester#2'])
    expect(tags(c)).toMatchObject([{ name: 'Jester Card', times: 2, each: [24 * 600, 48 * 600] }])
    const later = passTime(c, 24 * 3600, reg); expect(tags(later)).toHaveLength(1); expect(tags(later)[0]).toMatchObject({ rounds: 24 * 600 }); expect(tags(later)[0].times).toBeUndefined()
    expect(comp(later).errors).toEqual([]); expect(passTime(later, 24 * 3600, reg).activeEffects).toEqual([])
  })
  it('adds up numbers', () => {
    const speed = (n: number) => comp(times('more_path', n)).stat('speed'); expect(speed(2) - speed(1)).toBe(10); expect(speed(3) - speed(1)).toBe(20)
  })
  it('gives its uses again, spent one by one', () => {
    let c = times('fewer_celestial', 2); const wings = () => comp(c).powers.filter((x) => x.p.name === 'Sprout Wings'); expect(wings()).toHaveLength(2)
    c = usePower(c, comp(c), wings()[0]); expect(wings()).toHaveLength(1); expect(c.activeEffects).toContain('used:sprout_wings:fewer_celestial')
    c = usePower(c, comp(c), wings()[0]); expect(wings()).toHaveLength(0); expect(tags(c)).toMatchObject([{ times: 2 }])
  })
  it('keeps what was chosen apart, but not what was rolled', () => {
    expect(new Set(['used:use_card~fire:more_elemental', 'used:use_card~cold:more_elemental', 'used:use_card~3:wonder_end', 'used:use_card~8:wonder_end#2'].map(stackId)).size).toBe(3)
  })
  it('works for every card', () => {
    for (const it of allCards(reg)) { const c = times(it.id, 2, 0, choice(it.card!)); expect(comp(c).errors, it.id).toEqual([]); for (const id of c.activeEffects ?? []) { expect(effectDef(reg, id), id).toBeTruthy(); expect(id.length).toBeLessThanOrEqual(60) } }
  })
})

describe('what a card does for good', () => {
  const lasting = allCards(reg).flatMap((it) => powersOf(it).filter((p) => isLasting(it, p)).map((p) => ({ it, p })))
  it('is a feature, and never an effect', () => {
    for (const { it: card } of lasting) {
      const c = play(card.id, choice(card.card!)); expect(c.activeEffects ?? [], card.id).toEqual([]); expect(c.customFeatures, card.id).toHaveLength(1); expect(comp(c).errors, card.id).toEqual([])
    }
    // what's left without an end is a condition, or soon over
    const tags = allCards(reg).filter((x) => !x.card!.offers).flatMap((x) => { const c = play(x.id, choice(x.card!)); return (c.activeEffects ?? []).filter((id) => effectDef(reg, id)!.rest === 'outlasts' && !c.effectRounds?.[id]).map(() => x.id) })
    expect(tags.sort()).toEqual(['card_comet', 'card_donjon', 'card_skull', 'card_void', 'fewer_pit', 'lesser_comet', 'lesser_skull', 'more_fey', 'more_fiend', 'more_monstrosity', 'more_ooze', 'more_pit', 'more_prisoner', 'more_statue'])
  })
  it('says what was chosen, and goes when it is removed', () => {
    const base = make(), star = play('card_star', { up: 'str' }), throne = play('card_throne', { skill: 'history' })
    expect(star.abilityAdjust).toBeUndefined(); expect(inShort(star.customFeatures[0], reg)).toBe('Strength +2'); expect(inShort(throne.customFeatures[0], reg)).toBe('Expertise in History')
    expect(inShort(play('card_euryale').customFeatures[0], reg)).toBe('Saving throws −2'); expect(inShort(play('more_elemental', { pick: 'fire' }).customFeatures[0], reg)).toBe('Immunity to Fire')
    expect(score({ ...star, customFeatures: [] }, 'str')).toBe(score(base, 'str'))
  })
  it('can go past the usual maximum', () => {
    const high = make({ baseScores: { ...make().baseScores, str: 20 } }), now = score(high, 'str'), c = play('card_star', { up: 'str' }, { baseScores: high.baseScores }); expect(score(c, 'str')).toBe(Math.min(24, now + 2))
  })
  it('is gone with its last use', () => {
    let c = play('card_fates'); expect(c.customFeatures).toHaveLength(1); const x = comp(c).powers.find((y) => y.p.during)!
    c = usePower(c, comp(c), x); expect(c.customFeatures).toEqual([]); expect(comp(c).powers.filter((y) => y.p.during)).toEqual([])
  })
  it('is carried over from characters who drew it before', () => {
    const stats = (c: Character) => { const k = comp(c); return [...reg.rules.abilities.map((a) => k.stat(`score.${a.id}`)), k.stat('ac'), k.stat('hp'), k.stat('speed'), k.stat('speed.fly'), k.stat('speed.climb'), k.stat('save.wis'), [...k.notes].map((n) => JSON.stringify(n)).length] }
    for (const { it: card, p } of lasting) {
      const ids = [usedId(card, p), `${usedId(card, p)}#2`], old = make({ activeEffects: ids }), next = settleCards(old, reg)
      expect(next.activeEffects, card.id).toEqual([]); expect(next.customFeatures.map((f) => f.card)).toEqual(ids); expect(stats(next), card.id).toEqual(stats(old)); expect(settleCards(next, reg)).toBe(next)
      expect(comp(next).powers.map((x) => x.id).sort()).toEqual(comp(old).powers.map((x) => x.id).sort())
    }
    let old = make({ baseScores: { ...make().baseScores, str: 20 } })
    for (const [a, n, max, name] of [['str', 2, 24, 'Star Card'], ['str', 2, 24, 'Star Card'], ['dex', 2, 22, 'Balance Card'], ['con', -2, 1, 'Balance Card'], ['wis', 2, 24, 'Tome of Understanding']] as const) old = raise(old, reg, a, n, max, name)
    const next = settleCards(old, reg); expect(stats(next)).toEqual(stats(old)); expect(next.customFeatures.map((f) => f.name).sort()).toEqual(['Balance Card', 'Star Card', 'Star Card'])
    expect(next.abilityAdjust!.others!.wis).toHaveLength(1); expect(settleCards(next, reg)).toBe(next)
    // the Throne's skill was a feature already, and its keep an effect
    const card = reg.items.card_throne, was = make({ activeEffects: ['used:use_card:card_throne'], customFeatures: [{ id: 'k', name: card.name, description: card.card!.text, effects: [{ proficiency: ['skill.history'], expertise: ['skill.history'] }] }] })
    const t = settleCards(was, reg); expect(t.customFeatures).toHaveLength(1); expect(t.customFeatures[0]).toMatchObject({ id: 'k', card: 'used:use_card:card_throne' }); expect(inShort(t.customFeatures[0], reg)).toBe('Expertise in History')
  })
})
