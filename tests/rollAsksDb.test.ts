import { beforeAll, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { Campaign, RollAsk } from '../src/online/campaigns'
import { seenBy } from '../src/online/view'
import { newCharacter } from '../src/state'
import { Computer } from './support/computer'
import { makeDb, rpc, signUp } from './support/db'

let db: PGlite, dm: string, camp: string
const who: Record<string, { user: string; char: string }> = {}
beforeAll(async () => {
  db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`)
  dm = await signUp(db, 'the_dm', 'long-enough'); camp = await rpc(db, dm, 'create_campaign', { p_name: 'C' })
  const code = (await rpc(db, dm, 'party_state'))[0].invite
  for (const n of ['ann', 'bob', 'cat']) {
    const user = await signUp(db, n, 'long-enough'), pc = new Computer(db, user)
    pc.list = [{ ...newCharacter(['str']), id: 'a', name: n.toUpperCase() }]
    await pc.engine.start('a')
    await rpc(db, user, 'join_campaign', { p_code: code, p_character: pc.l.chars.a.id })
    who[n] = { user, char: pc.l.chars.a.id }
  }
}, 60000)

const FIREBALL = { kind: 'save', what: [{ key: 'save.dex', name: 'Dexterity save' }], note: 'Fireball', mode: 'normal', dc: 15, show_dc: false, damage: [{ amount: 28, type: 'fire' }], half: true }
const ask = async (p: object = {}, to = ['ann', 'bob'], by = dm) => { const id = crypto.randomUUID(); await rpc(db, by, 'ask_roll', { p_campaign: camp, p_id: id, p_ask: { ...FIREBALL, ...p }, p_to: to.map((n) => who[n].char) }); return id }
const seen = async (user: string, id: string): Promise<RollAsk | undefined> => (await rpc(db, user, 'party_state'))[0].checks.find((k: RollAsk) => k.id === id)
const answer = (n: string, id: string, total: number, more: object = {}, by = who[n].user) => rpc(db, by, 'answer_roll', { p_ask: id, p_character: who[n].char, p_answer: { state: 'rolled', what: 'save.dex', total, ...more } })
const settle = (n: string, id: string, took: number, by = who[n].user) => rpc(db, by, 'settle_roll', { p_ask: id, p_character: who[n].char, p_took: took })

it('asks only who was picked, without telling them a hidden DC or that there is damage', async () => {
  const id = await ask(), a = (await seen(who.ann.user, id))!
  expect(a).toMatchObject({ kind: 'save', note: 'Fireball', show_dc: false, answers: [{ character: who.ann.char, state: 'asked', took: null }] })
  expect(JSON.stringify(a)).not.toMatch(/"(dc|due|half|damage|passed)"/)
  expect(await seen(who.cat.user, id)).toBeUndefined()
  expect(await seen(dm, id)).toMatchObject({ dc: 15, damage: [{ amount: 28, type: 'fire' }], half: true, answers: [{ character: who.ann.char }, { character: who.bob.char }] })
  expect((await seen(who.ann.user, await ask({ show_dc: true, damage: null })))!.dc).toBe(15)
})
it('says who passed, and what those who are due damage take', async () => {
  const id = await ask()
  await answer('ann', id, 15, { natural: 12 }); await answer('bob', id, 14)
  expect((await seen(dm, id))!.answers).toMatchObject([{ total: 15, natural: 12, passed: true, due: [{ amount: 28 }], half: true }, { total: 14, passed: false, due: [{ amount: 28 }] }])
  expect((await seen(who.bob.user, id))!.answers).toMatchObject([{ total: 14, passed: false, due: [{ amount: 28, type: 'fire' }] }])
  const none = await ask({ half: false })
  await answer('ann', none, 20); await answer('bob', none, 30, { fails: true })
  const [ann, bob] = (await seen(dm, none))!.answers
  expect(ann).toMatchObject({ passed: true }); expect(ann.due).toBeUndefined()
  expect(bob).toMatchObject({ passed: false, due: [{ amount: 28 }] })
})
it('keeps a hidden DC with no damage to the DM', async () => {
  const id = await ask({ damage: null })
  await answer('ann', id, 9)
  expect((await seen(who.ann.user, id))!.answers[0].passed).toBeUndefined()
  expect((await seen(dm, id))!.answers[0].passed).toBe(false)
})
it('lets a roll change until its damage is settled, which counts once', async () => {
  const id = await ask()
  expect(await settle('ann', id, 5)).toBe(false) // nothing rolled yet
  await answer('ann', id, 9); await answer('ann', id, 19)
  expect(await settle('ann', id, 14, who.bob.user)).toBe(false)
  expect(await settle('ann', id, 14)).toBe(true)
  expect(await settle('ann', id, 14)).toBe(false)
  await expect(answer('ann', id, 20)).rejects.toThrow('roll_settled')
  expect((await seen(dm, id))!.answers[0]).toMatchObject({ total: 19, took: 14 })
})
it('gives a condition to those who fail, and says so only then', async () => {
  const id = await ask({ damage: null, half: false, conditions: [{ id: 'poisoned', name: 'Poisoned', extra: 1 }] })
  expect(JSON.stringify(await seen(who.ann.user, id))).not.toMatch(/oisoned|conditions/)
  await answer('ann', id, 15); await answer('bob', id, 14)
  const [ann] = (await seen(who.ann.user, id))!.answers, [bob] = (await seen(who.bob.user, id))!.answers
  expect(ann.passed).toBe(true); expect(ann.conditions).toBeUndefined()
  expect(bob).toMatchObject({ passed: false, conditions: [{ id: 'poisoned', name: 'Poisoned' }], took: null })
  expect(await rpc(db, who.bob.user, 'settle_roll', { p_ask: id, p_character: who.bob.char, p_took: 0, p_got: 'Poisoned' })).toBe(true)
  expect((await seen(dm, id))!.answers[1]).toMatchObject({ took: 0, got: 'Poisoned' })
  await expect(ask({ dc: null, damage: null, conditions: [{ id: 'prone', name: 'Prone' }] })).rejects.toThrow('bad_data')
})
it('is asked and cleared by the DM, who can put in a total; players only answer for themselves', async () => {
  await expect(ask({}, ['bob'], who.ann.user)).rejects.toThrow()
  const id = await ask()
  await expect(answer('bob', id, 20, {}, who.ann.user)).rejects.toThrow('not_found')
  await answer('bob', id, 11, {}, dm)
  expect((await seen(who.bob.user, id))!.answers[0]).toMatchObject({ total: 11, passed: false })
  await rpc(db, who.ann.user, 'answer_roll', { p_ask: id, p_character: who.ann.char, p_answer: { state: 'skipped' } })
  await expect(rpc(db, who.ann.user, 'clear_roll', { p_ask: id })).rejects.toThrow()
  await rpc(db, dm, 'clear_roll', { p_ask: id })
  expect(await seen(dm, id)).toBeUndefined()
})
it('refuses what makes no sense, and asks once however often it is sent', async () => {
  await expect(ask({ dc: null })).rejects.toThrow('bad_data') // damage without a DC
  await expect(ask({ what: [] })).rejects.toThrow('bad_data')
  await expect(ask({ what: [{ key: 'nonsense', name: 'x' }] })).rejects.toThrow('bad_data')
  await expect(ask({}, [])).rejects.toThrow('not_found')
  const id = await ask()
  await expect(answer('ann', id, 12, { what: 'save.str' })).rejects.toThrow('bad_data')
  await rpc(db, dm, 'ask_roll', { p_campaign: camp, p_id: id, p_ask: FIREBALL, p_to: [who.cat.char] })
  expect((await seen(dm, id))!.answers).toHaveLength(2)
})
it('keeps the newest 20', async () => {
  const first = await ask()
  for (let i = 0; i < 20; i++) await ask()
  const state = (await rpc(db, dm, 'party_state'))[0]
  expect(state.checks).toHaveLength(20); expect(await seen(dm, first)).toBeUndefined()
})
it('hides the DM\'s side while viewing as a player', async () => {
  const id = await ask({}, ['ann', 'bob']), c: Campaign = { ...(await rpc(db, dm, 'party_state'))[0], seen: 0 }
  // the DM's own character is one with `mine`; Ann stands in for it
  const own = { ...c, members: c.members.map((m) => ({ ...m, mine: m.character === who.ann.char })) }
  const k = seenBy(own, { player: who.ann.user, sees: {} }).checks!.find((x) => x.id === id)!
  expect(k.answers.map((a) => a.character)).toEqual([who.ann.char]); expect(JSON.stringify(k)).not.toMatch(/"(dc|half|damage)"/)
  expect(seenBy(c, { player: who.ann.user, sees: {} }).checks).toBeUndefined()
})
