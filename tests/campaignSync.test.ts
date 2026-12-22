import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { homebrewEntries } from '../src/engine/homebrew'
import { buildRegistry } from '../src/engine/loader'
import type { Character } from '../src/engine/types'
import { merge, same } from '../src/online/merge'
import { changes } from '../src/online/sections'
import { newCharacter } from '../src/state'
import { Computer } from './support/computer'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite
beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60000)

describe("the DM's changes reach the player's own computer", () => {
  const setup = async (n: string) => {
    const dm = await signUp(db, `dm_${n}`, 'long-enough'), ann = await signUp(db, `ann_${n}`, 'long-enough')
    const pc = new Computer(db, ann)
    pc.list = [{ ...newCharacter(['str']), id: 'a', name: 'Vex', hp: { current: 20, temp: 0 }, notes: 'mine' }]
    await pc.engine.start('a')
    const id = pc.l.chars.a.id, camp = await rpc(db, dm, 'create_campaign', { p_name: 'C' })
    const code = (await rpc(db, dm, 'party_state'))[0].invite
    await rpc(db, ann, 'join_campaign', { p_code: code, p_character: id })
    const edit = async (set: object) => as(db, dm, `select public.edit_party_sheet($1, $2, $3, '{}', 'x', 1)`, [id, (await rpc(db, dm, 'get_party_sheet', { p_character: id })).version, JSON.stringify(set)])
    return { pc, edit, id, camp }
  }
  it('damage from both adds up, without a question', async () => {
    const { pc, edit } = await setup('one')
    await edit({ hp: { current: 13, temp: 0 } })
    pc.edit({ hp: { current: 15, temp: 0 }, notes: 'still mine' })
    await pc.engine.run()
    expect(pc.list[0]).toMatchObject({ hp: { current: 8 }, notes: 'still mine' })
    expect(pc.asked).toEqual([])
  })
  it("for anything else the DM's wins and the player's is kept", async () => {
    const { pc, edit } = await setup('two')
    await edit({ level: 5 })
    pc.edit({ level: 3 })
    await pc.engine.run()
    expect(pc.list[0].level).toBe(5); expect(pc.asked).toEqual([])
    const versions = await rpc(db, pc.user, 'list_versions', { p_id: pc.l.chars.a.id })
    expect(versions.map((v: { reason: string; level: number }) => `${v.reason} ${v.level}`).sort()).toEqual(['conflict 3', 'dm 1'])
    await pc.engine.restore('a', versions.find((v: { reason: string }) => v.reason === 'dm').id)
    expect(pc.list[0].level).toBe(1)
  })
  it('two of your own computers still ask', async () => {
    const { pc } = await setup('three'), other = new Computer(db, pc.user)
    await other.engine.run(); other.edit({ hp: { current: 9, temp: 0 } }); await other.engine.run()
    pc.edit({ hp: { current: 4, temp: 0 } }); await pc.engine.run()
    expect(pc.asked).toEqual([['hp.current']])
  })
})

it('hit points add up within 0 and the maximum', () => {
  const hp = (b: number | null, h: number, o: number) => merge({ hp: { current: b } }, { hp: { current: h } }, { hp: { current: o } }, 'online', 25).value.hp.current
  expect([hp(20, 15, 13), hp(5, 1, 2), hp(20, 24, 23), hp(null, 20, 18)]).toEqual([8, 0, 25, 13])
})

it("the DM's changes are sent field by field", () => {
  const c = { ...newCharacter(['str']), details: { age: '3', hair: 'red' }, settings: { xp: 1 } } as unknown as Character
  expect(changes(c, { ...c, level: 2, details: { age: '4' }, settings: { xp: 2 } }, same)).toEqual({ set: { level: 2, 'details.age': '4', 'settings.xp': 2 }, unset: ['details.hair'] })
})

it('homebrew files split into entries that load the same on their own', () => {
  const files = [{ name: 'a.yaml', text: 'defaults: { book: Mine }\n---\nkind: feat\nname: Sky Step\ndescription: "Fly: 10 ft"\n---\nkind: rules\nformulas: { proficiencyBonus: "3" }\n---\nkind: nonsense\nname: x' }, { name: 'bad.yaml', text: 'a: [' }]
  const list = homebrewEntries(files)
  expect(list.map((e) => [e.key, e.name])).toEqual([['feat:sky_step', 'Sky Step'], ['rules:formulas(proficiencyBonus)', 'Core rules: formulas']])
  const whole = buildRegistry([files[0]]), parts = buildRegistry(list.map((e) => ({ name: e.name, text: e.text })))
  expect(parts.feats.sky_step).toEqual(whole.feats.sky_step)
  expect(parts.rules.formulas.proficiencyBonus).toBe('3')
})
