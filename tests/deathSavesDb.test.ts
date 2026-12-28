import { beforeAll, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { makeDb, rpc, signUp } from './support/db'

// Private death saves: the other players don't see them, or their history lines, until three failures. The DM does.
let db: PGlite, dm: string, ann: string, bob: string, camp: string
const id = crypto.randomUUID()
beforeAll(async () => {
  db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`)
  dm = await signUp(db, 'ds_dm', 'long-enough'); camp = await rpc(db, dm, 'create_campaign', { p_name: 'D' })
  const code = (await rpc(db, dm, 'party_state'))[0].invite
  ann = await signUp(db, 'ds_ann', 'long-enough'); bob = await signUp(db, 'ds_bob', 'long-enough')
  const other = crypto.randomUUID()
  await rpc(db, ann, 'create_character', { p_id: id, p_data: { name: 'Ann' }, p_history: {}, p_pictures: {}, p_format: 1 })
  await rpc(db, bob, 'create_character', { p_id: other, p_data: { name: 'Bob' }, p_history: {}, p_pictures: {}, p_format: 1 })
  await rpc(db, ann, 'join_campaign', { p_code: code, p_character: id }); await rpc(db, bob, 'join_campaign', { p_code: code, p_character: other })
}, 60000)

const save = async (data: object) => { const v = (await rpc(db, ann, 'get_character', { p_id: id })).version; await rpc(db, ann, 'save_character', { p_id: id, p_base: v, p_data: { name: 'Ann', ...data }, p_history: {}, p_pictures: {}, p_format: 1 }) }
const seen = async (user: string) => (await rpc(db, user, 'get_party_sheet', { p_character: id })).data.deathSaves

it('keeps them from the other players while they are private', async () => {
  await save({ deathSaves: { success: 2, fail: 1 }, settings: { deathSavesHidden: true } })
  expect(await seen(bob)).toEqual({ success: 0, fail: 0 })
  expect(await seen(dm)).toEqual({ success: 2, fail: 1 })
  await save({ deathSaves: { success: 2, fail: 1 } })
  expect(await seen(bob)).toEqual({ success: 2, fail: 1 })
})
it('shows them once the character is dead', async () => {
  await save({ deathSaves: { success: 1, fail: 3 }, settings: { deathSavesHidden: true } })
  expect(await seen(bob)).toEqual({ success: 1, fail: 3 })
})
it('lets a death save line go to the DM only', async () => {
  await rpc(db, ann, 'add_events', { p_campaign: camp, p_character: id, p_events: [{ kind: 'death', text: 'Death save failure (2/3)', time: Date.now(), to: [] }] })
  const has = async (u: string) => (await rpc(db, u, 'party_state'))[0].events.some((e: { text: string }) => e.text === 'Death save failure (2/3)')
  expect([await has(dm), await has(ann), await has(bob)]).toEqual([true, true, false])
})
