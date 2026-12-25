import { beforeAll, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, owner: string, ann: string, bob: string
beforeAll(async () => {
  db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`)
  ;[owner, ann, bob] = [await signUp(db, 'Boss', 'long-enough'), await signUp(db, 'ann', 'long-enough'), await signUp(db, 'bob', 'long-enough')]
  await db.query(`select private.set_site_owner('boss')`)
}, 60000)

const id = () => crypto.randomUUID()
const send = (who: string | null, p_id: string, more: object = {}) => rpc(db, who, 'send_report', { p_id, p_kind: 'bug', p_text: 'It broke', p_info: { page: '#/' }, p_pictures: [], ...more })
const PIC = 'data:image/webp;base64,AAAA'

it('sends a report once, with a picture only the owner can open', async () => {
  const r = id()
  await send(ann, r, { p_pictures: [PIC] }); await send(ann, r, { p_pictures: [PIC] })
  const list = await rpc(db, owner, 'list_reports')
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({ id: r, from: 'ann', text: 'It broke', pictures: [expect.any(Number)], seen: false, done: false })
  expect(await rpc(db, owner, 'report_picture', { p_id: list[0].pictures[0] })).toBe(PIC)
  await expect(rpc(db, ann, 'report_picture', { p_id: list[0].pictures[0] })).rejects.toThrow('not_owner')
})
it("tells only the owner how many are new, and keeps everyone else out", async () => {
  expect(await rpc(db, owner, 'new_reports')).toBe(1)
  expect(await rpc(db, ann, 'new_reports')).toBeNull()
  const [{ id: r }] = await rpc(db, owner, 'list_reports')
  for (const [fn, args] of [['list_reports', {}], ['mark_report', { p_id: r, p_done: true }], ['delete_report', { p_id: r }]] as const) {
    await expect(rpc(db, ann, fn, args)).rejects.toThrow('not_owner')
    await expect(rpc(db, null, fn, args)).rejects.toThrow('permission denied')
  }
  await expect(send(null, id())).rejects.toThrow('permission denied')
  for (const t of ['reports', 'report_pictures', 'site_owners']) await expect(as(db, ann, `select * from private.${t}`)).rejects.toThrow('permission denied')
  await expect(as(db, ann, `select private.set_site_owner('ann')`)).rejects.toThrow('permission denied')
  await rpc(db, owner, 'mark_report', { p_id: r, p_seen: true })
  expect(await rpc(db, owner, 'new_reports')).toBe(0)
  await rpc(db, owner, 'mark_report', { p_id: r, p_done: true })
  expect((await rpc(db, owner, 'list_reports'))[0]).toMatchObject({ seen: true, done: true })
})
const left = async () => (await db.query<{ n: number }>(`select count(*)::int as n from private.report_pictures`)).rows[0].n
it('deletes the pictures with the report', async () => {
  const [{ id: r }] = await rpc(db, owner, 'list_reports')
  await rpc(db, owner, 'delete_report', { p_id: r })
  expect(await rpc(db, owner, 'list_reports')).toEqual([])
  expect(await left()).toBe(0)
})
it('refuses empty reports and anything but pictures, and limits how much is sent', async () => {
  for (const bad of [{ p_text: ' ' }, { p_kind: 'spam' }, { p_text: 'x'.repeat(5001) }, { p_pictures: ['https://example.com/x.png'] }, { p_pictures: ['data:image/svg+xml;base64,AAAA'] }, { p_pictures: [`${PIC}"`] }, { p_pictures: [null] },
    { p_pictures: Array(5).fill(PIC) }, { p_pictures: [PIC + 'A'.repeat(1_500_000)] }]) await expect(send(ann, id(), bad)).rejects.toThrow('bad_data')
  const big = Array(4).fill(PIC + 'A'.repeat(1_400_000))
  await send(bob, id(), { p_pictures: big })
  await expect(send(bob, id(), { p_pictures: big })).rejects.toThrow('pictures_full')
  for (let i = 0; i < 29; i++) await send(bob, id())
  await expect(send(bob, id())).rejects.toThrow('too_many_reports')
})
it('goes when the account is deleted, and an owner can be taken off', async () => {
  await rpc(db, bob, 'delete_my_account')
  expect(await rpc(db, owner, 'list_reports')).toEqual([])
  expect(await left()).toBe(0)
  await db.query(`select private.set_site_owner('Boss', false)`)
  await expect(rpc(db, owner, 'list_reports')).rejects.toThrow('not_owner')
})
