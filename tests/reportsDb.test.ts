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
const put = (who: string, name: string, size = 1000) => as(db, who, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, $2)`, [name, JSON.stringify({ size })])
const seen = async (who: string, name: string) => (await as(db, who, `select 1 from storage.objects where name = $1`, [name])).length === 1

it('sends a report with a picture that only the sender and the owner can see', async () => {
  const r = id(), pic = `${ann}/reports/${r}-abc`
  await put(ann, pic)
  await send(ann, r, { p_pictures: [pic] }); await send(ann, r, { p_pictures: [pic] })
  const list = await rpc(db, owner, 'list_reports')
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({ id: r, from: 'ann', text: 'It broke', pictures: [pic], seen: false, done: false })
  expect([await seen(owner, pic), await seen(ann, pic), await seen(bob, pic)]).toEqual([true, true, false])
  await as(db, bob, `delete from storage.objects where name = $1`, [pic])
  expect(await seen(owner, pic)).toBe(true)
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
  for (const t of ['reports', 'site_owners']) await expect(as(db, ann, `select * from private.${t}`)).rejects.toThrow('permission denied')
  await expect(as(db, ann, `select private.set_site_owner('ann')`)).rejects.toThrow('permission denied')
  await rpc(db, owner, 'mark_report', { p_id: r, p_seen: true })
  expect(await rpc(db, owner, 'new_reports')).toBe(0)
  await rpc(db, owner, 'mark_report', { p_id: r, p_done: true })
  expect((await rpc(db, owner, 'list_reports'))[0]).toMatchObject({ seen: true, done: true })
})
it('lets the owner delete a report and its picture', async () => {
  const [{ id: r, pictures: [pic] }] = await rpc(db, owner, 'list_reports')
  await as(db, owner, `delete from storage.objects where name = $1`, [pic]); await rpc(db, owner, 'delete_report', { p_id: r })
  expect(await seen(ann, pic)).toBe(false)
  expect(await rpc(db, owner, 'list_reports')).toEqual([])
})
it("doesn't open anyone's other pictures to the owner", async () => {
  await put(ann, `${ann}/account/mine`)
  expect(await seen(owner, `${ann}/account/mine`)).toBe(false)
})
it("refuses empty reports and other people's pictures, and limits how much is sent", async () => {
  const r = id()
  for (const bad of [{ p_text: ' ' }, { p_kind: 'spam' }, { p_text: 'x'.repeat(5001) }, { p_pictures: [`${bob}/reports/${r}-a`] }, { p_pictures: [`${ann}/account/mine`] }, { p_pictures: [null] }]) await expect(send(ann, r, bad)).rejects.toThrow('bad_data')
  await expect(put(ann, `${bob}/reports/x`)).rejects.toThrow('row-level security')
  await put(bob, `${bob}/reports/big`, 11e6)
  await expect(put(bob, `${bob}/reports/more`)).rejects.toThrow('row-level security')
  for (let i = 0; i < 30; i++) await send(bob, id())
  await expect(send(bob, id())).rejects.toThrow('too_many_reports')
})
it('goes when the account is deleted, and an owner can be taken off', async () => {
  await as(db, bob, `delete from storage.objects where name like $1`, [`${bob}/%`]); await rpc(db, bob, 'delete_my_account')
  expect(await rpc(db, owner, 'list_reports')).toEqual([])
  await db.query(`select private.set_site_owner('Boss', false)`)
  await expect(rpc(db, owner, 'list_reports')).rejects.toThrow('not_owner')
})
