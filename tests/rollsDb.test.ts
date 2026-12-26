import { beforeAll, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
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

const rolls = async (user: string) => (await rpc(db, user, 'party_state'))[0].events.filter((e: { kind: string }) => e.kind === 'roll').map((e: { text: string }) => e.text)
const seenBy = async (text: string) => { const out: string[] = []; for (const [n, u] of [['dm', dm], ...Object.entries(who).map(([n, w]) => [n, w.user])]) if ((await rolls(u)).includes(text)) out.push(n); return out }
const send = (from: string, text: string, more: object = {}) => rpc(db, from === 'dm' ? dm : who[from].user, 'add_events', { p_campaign: camp, p_character: from === 'dm' ? null : who[from].char, p_events: [{ kind: 'roll', text, time: Date.now(), result: 17, detail: 'd20+2\nd20[15] + 2', natural: 15, ...more }] })

it('reaches everyone, only the DM, or the players picked and always the DM', async () => {
  await send('ann', 'open'); await send('ann', 'secret', { to: [] }); await send('ann', 'some', { to: [who.bob.user] })
  expect(await seenBy('open')).toEqual(['dm', 'ann', 'bob', 'cat'])
  expect(await seenBy('secret')).toEqual(['dm', 'ann'])
  expect(await seenBy('some')).toEqual(['dm', 'ann', 'bob'])
  const e = (await rpc(db, who.bob.user, 'party_state'))[0].events[0]
  expect(e).toMatchObject({ text: 'some', name: 'ANN', private: true, shown_to: [who.bob.user], data: { result: 17, natural: 15 } })
})
it("keeps the DM's to who they pick", async () => {
  await send('dm', 'behind the screen', { to: [who.cat.user] })
  expect(await seenBy('behind the screen')).toEqual(['dm', 'cat'])
})
it('ignores people outside the campaign, and only rolls can be kept to some', async () => {
  const eve = await signUp(db, 'eve', 'long-enough')
  await send('ann', 'stranger', { to: [eve, 'nonsense'] })
  expect(await seenBy('stranger')).toEqual(['dm', 'ann'])
  await expect(send('ann', 'x', { to: 'all' })).rejects.toThrow('bad_data')
  await expect(send('ann', 'x', { kind: 'damage', to: [] })).rejects.toThrow('bad_data')
})
it('carries the dice, unless they are too big or not dice', async () => {
  const dice = { dice: [[20, 15, 0]], look: { pips: true } }
  const got = async (text: string) => (await rpc(db, who.bob.user, 'party_state'))[0].events.find((e: { text: string }) => e.text === text).data
  await send('ann', 'with dice', { dice }); await send('ann', 'huge', { dice: { x: 'x'.repeat(7000) } }); await send('ann', 'odd', { dice: 'x' })
  expect((await got('with dice')).dice).toEqual(dice)
  expect((await got('huge')).dice).toBeUndefined(); expect((await got('odd')).dice).toBeUndefined()
})
