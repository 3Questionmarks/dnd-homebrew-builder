import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, ann: string, bob: string
const CODE = 'dragons-in-the-attic'
const newId = () => crypto.randomUUID()
const make = async (uid: string, data: object = { name: 'Vex', level: 1 }) => {
  const p_id = newId()
  await rpc(db, uid, 'create_character', { p_id, p_data: data, p_history: {}, p_pictures: {}, p_format: 1 })
  return p_id
}
const save = (uid: string, p_id: string, p_base: number, p_data: object, more = {}) =>
  rpc(db, uid, 'save_character', { p_id, p_base, p_data, p_history: {}, p_pictures: {}, p_format: 1, ...more })
const addFile = (uid: string, name: string, size: number) =>
  as(db, uid, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, $2)`, [name, JSON.stringify({ size })])

beforeAll(async () => {
  db = await makeDb()
  await db.query(`select private.set_signup_code($1)`, [CODE])
  ann = await signUp(db, 'Ann', CODE)
  bob = await signUp(db, 'bob', CODE)
}, 60000)

describe('sign-up', () => {
  it('needs the code, a plain username and no real email', async () => {
    await expect(signUp(db, 'eve', 'guess')).rejects.toThrow('bad_code')
    await expect(signUp(db, 'e v', CODE)).rejects.toThrow('bad_username')
    const real = await db.query<{ r: object }>(`select private.before_user_created($1) as r`, [JSON.stringify({ user: { email: 'eve@gmail.com', user_metadata: { username: 'eve', code: CODE } } })])
    expect(real.rows[0].r).toHaveProperty('error')
  })
  it('treats Bob and bob as the same name', async () => {
    await expect(signUp(db, 'BOB', CODE)).rejects.toThrow()
  })
  it('can be closed', async () => {
    await db.query(`select private.set_signup_code(null)`)
    await expect(signUp(db, 'late', CODE)).rejects.toThrow('bad_code')
    await db.query(`select private.set_signup_code($1)`, [CODE])
  })
})

describe('privacy', () => {
  it('shows a player only their own characters', async () => {
    const id = await make(ann, { name: 'Secret', details: { backstory: 'hidden' } })
    expect(await rpc(db, bob, 'get_character', { p_id: id })).toBeNull()
    expect(JSON.stringify(await rpc(db, bob, 'sync_state'))).not.toContain(id)
    expect(await save(bob, id, 1, { name: 'Stolen' })).toEqual({ missing: true })
    await rpc(db, bob, 'delete_character', { p_id: id })
    expect((await rpc(db, ann, 'get_character', { p_id: id })).data.name).toBe('Secret')
    await expect(rpc(db, bob, 'create_character', { p_id: id, p_data: {}, p_history: {}, p_pictures: {}, p_format: 1 })).rejects.toThrow('not_found')
    await expect(rpc(db, bob, 'keep_version', { p_id: id, p_data: {}, p_pictures: {}, p_format: 1 })).rejects.toThrow('not_found')
  })
  it('gives strangers nothing', async () => {
    for (const fn of ['sync_state', 'get_account', 'delete_my_account']) await expect(rpc(db, null, fn)).rejects.toThrow('permission denied')
  })
  it('keeps the tables and owner tools out of reach', async () => {
    for (const t of ['profiles', 'characters', 'character_versions', 'accounts', 'signup_code']) await expect(as(db, ann, `select * from private.${t}`)).rejects.toThrow('permission denied')
    await expect(as(db, ann, `select private.reset_player_password('bob')`)).rejects.toThrow('permission denied')
    await expect(as(db, ann, `select private.set_signup_code('aaaaaaaaaa')`)).rejects.toThrow('permission denied')
  })
})

describe('saving', () => {
  it('refuses a save that started from an older copy, and returns the newer one', async () => {
    const id = await make(ann)
    expect(await save(ann, id, 1, { name: 'Vex', level: 2 })).toEqual({ version: 2 })
    const r = await save(ann, id, 1, { name: 'Vex', level: 3 })
    expect(r.conflict).toBe(true)
    expect(r.current).toMatchObject({ version: 2, data: { level: 2 } })
  })
  it('sending a new character twice makes one', async () => {
    const id = await make(ann)
    const again = await rpc(db, ann, 'create_character', { p_id: id, p_data: { name: 'x' }, p_history: {}, p_pictures: {}, p_format: 1 })
    expect(again).toMatchObject({ conflict: true, current: { version: 1 } })
  })
  it('an out-of-date app cannot overwrite a newer save', async () => {
    const id = await make(ann)
    await save(ann, id, 1, { name: 'Vex', level: 2 }, { p_format: 2 })
    expect(await save(ann, id, 2, { name: 'Old' })).toEqual({ newer_format: true })
  })
  it('keeps an older version once an hour, ten at most', async () => {
    const id = await make(ann)
    for (let v = 1; v < 6; v++) await save(ann, id, v, { name: 'Vex', level: v + 1 })
    expect(await rpc(db, ann, 'list_versions', { p_id: id })).toHaveLength(1)
    for (let v = 6; v < 20; v++) {
      await db.query(`update private.character_versions set saved_at = saved_at - interval '2 hours' where character_id = $1`, [id])
      await save(ann, id, v, { name: 'Vex', level: v + 1 })
    }
    const vs = await rpc(db, ann, 'list_versions', { p_id: id })
    expect(vs).toHaveLength(10)
    expect((await rpc(db, ann, 'get_version', { p_id: id, p_version_id: vs[0].id })).data.level).toBe(19)
    expect(await rpc(db, bob, 'get_version', { p_id: id, p_version_id: vs[0].id })).toBeNull()
  })
  it('manual backups have their own limit and leave the automatic ones alone', async () => {
    const id = await make(ann), other = await make(ann)
    const list = async () => (await rpc(db, ann, 'list_versions', { p_id: id })) as { id: number; reason: string }[]
    const count = async (manual: boolean) => (await list()).filter((v) => (v.reason === 'manual') === manual).length
    for (let i = 0; i < 10; i++) expect(await rpc(db, ann, 'make_backup', { p_id: id })).toEqual({ full: false })
    expect(await rpc(db, ann, 'make_backup', { p_id: id })).toEqual({ full: true })
    // the hour's automatic one is still made, and ten of those don't push the manual ones out
    for (let v = 1; v < 15; v++) {
      await save(ann, id, v, { name: 'Vex', level: v + 1 })
      expect(await count(false)).toBe(Math.min(v, 10))
      await db.query(`update private.character_versions set saved_at = saved_at - interval '2 hours' where character_id = $1 and reason <> 'manual'`, [id])
    }
    expect(await count(true)).toBe(10)

    const vs = await list(), mine = vs.find((v) => v.reason === 'manual')!, auto = vs.find((v) => v.reason !== 'manual')!
    expect((await rpc(db, ann, 'get_version', { p_id: id, p_version_id: mine.id })).data.level).toBe(1)
    await expect(rpc(db, bob, 'make_backup', { p_id: id })).rejects.toThrow('not_found')
    await rpc(db, bob, 'delete_backup', { p_id: id, p_version_id: mine.id })
    await rpc(db, ann, 'delete_backup', { p_id: other, p_version_id: mine.id })
    await rpc(db, ann, 'delete_backup', { p_id: id, p_version_id: auto.id })
    expect(await list()).toHaveLength(20)
    await rpc(db, ann, 'delete_backup', { p_id: id, p_version_id: mine.id })
    expect(await count(true)).toBe(9)
    expect(await rpc(db, ann, 'make_backup', { p_id: id })).toEqual({ full: false })
    for (const [fn, args] of [['make_backup', { p_id: id }], ['delete_backup', { p_id: id, p_version_id: 1 }]] as const) await expect(rpc(db, null, fn, args)).rejects.toThrow('permission denied')
  })
  it('stores account settings the same way', async () => {
    expect(await rpc(db, bob, 'get_account')).toMatchObject({ username: 'bob', version: null })
    const s = (p_base: number, p_data: object) => rpc(db, bob, 'save_account', { p_base, p_data, p_pictures: {}, p_format: 1 })
    expect(await s(0, { homebrew: [] })).toEqual({ version: 1 })
    expect(await s(0, { homebrew: [1] })).toMatchObject({ conflict: true })
    expect(await s(1, { homebrew: [2] })).toEqual({ version: 2 })
  })
})

describe('pictures', () => {
  it('only go in your own folder, up to 20 MB a character', async () => {
    const id = await make(ann), MB = 1048576
    await expect(addFile(bob, `${ann}/${id}/a`, 1)).rejects.toThrow('row-level security')
    await expect(addFile(bob, `${bob}/${id}/a`, 1)).rejects.toThrow('row-level security')
    await expect(addFile(ann, `${ann}/${newId()}/a`, 1)).rejects.toThrow('row-level security')
    for (let i = 0; i < 4; i++) await addFile(ann, `${ann}/${id}/f${i}`, 5 * MB)
    await expect(addFile(ann, `${ann}/${id}/f5`, 1)).rejects.toThrow('row-level security')
    expect(await as(db, bob, `select * from storage.objects`)).toHaveLength(0)
    await as(db, bob, `delete from storage.objects`)
    expect(await as(db, ann, `select * from storage.objects`)).toHaveLength(4)
  })
})

describe('accounts', () => {
  it('the owner can reset a password: it changes, and every device is signed out', async () => {
    await db.query(`insert into auth.sessions (user_id) values ($1)`, [bob])
    const { rows } = await db.query<{ p: string }>(`select private.reset_player_password('BOB') as p`)
    expect(rows[0].p).toMatch(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/)
    const ok = await db.query<{ ok: boolean }>(`select encrypted_password = extensions.crypt($1, encrypted_password) as ok from auth.users where id = $2`, [rows[0].p, bob])
    expect(ok.rows[0].ok).toBe(true)
    expect((await db.query(`select * from auth.sessions where user_id = $1`, [bob])).rows).toHaveLength(0)
  })
  it('deleting an account removes everything of theirs and nothing else', async () => {
    const cat = await signUp(db, 'cat', CODE), id = await make(cat)
    await addFile(cat, `${cat}/${id}/a`, 1)
    await expect(rpc(db, cat, 'delete_my_account')).rejects.toThrow('pictures_left')
    await as(db, cat, `delete from storage.objects`)
    await rpc(db, cat, 'delete_my_account')
    expect((await db.query(`select 1 from private.characters where owner = $1`, [cat])).rows).toHaveLength(0)
    expect((await db.query(`select 1 from auth.users where id = $1`, [cat])).rows).toHaveLength(0)
    expect((await rpc(db, ann, 'sync_state')).characters.length).toBeGreaterThan(0)
  })
})
