import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { pieces, readGuide } from '../src/guide'
import { setupSql } from '../src/setupSql'
import { basePath, configProblems } from '../src/site'
import { makeDb, signUp } from './support/db'

const good = { name: 'Ours', database: { url: 'https://abc.supabase.co', key: 'sb_publishable_x' }, domain: '' }
const withDb = (url: string, key: string) => configProblems({ ...good, database: { url, key } })

it('accepts a database, no database, and a web address of your own', () => {
  expect(configProblems(good)).toEqual([])
  expect(withDb('', '')).toEqual([])
  expect(configProblems({ ...good, domain: 'dnd.example.com' })).toEqual([])
})

it('explains mistakes in the settings', () => {
  expect(withDb('https://abc.supabase.co', '')[0]).toMatch('both')
  expect(withDb('https://abc.supabase.co/rest/v1/', 'k')[0]).toMatch('nothing after it')
  expect(withDb('https://supabase.com', 'k')[0]).toMatch('.supabase.co')
  expect(configProblems({ ...good, domain: 'https://dnd.example.com/' })[0]).toMatch('without https://')
})

it('refuses secret keys, new and old', () => {
  const token = (role: string) => `x.${btoa(JSON.stringify({ role }))}.y`
  expect(withDb('https://abc.supabase.co', 'sb_secret_x')[0]).toMatch('SECRET')
  expect(withDb('https://abc.supabase.co', token('service_role'))[0]).toMatch('SECRET')
  expect(withDb('https://abc.supabase.co', token('anon'))).toEqual([])
})

it('works out where the site is from the repository', () => {
  expect(basePath('', 'Ann/my-dnd')).toBe('/my-dnd/')
  expect(basePath('', 'Ann/ann.github.io')).toBe('/')
  expect(basePath('dnd.example.com', 'Ann/my-dnd')).toBe('/')
  expect(basePath('')).toBe('')
})

it('sets up an empty database in one go, with the sign-up code checked', async () => {
  const db = await makeDb('0')
  await db.exec(await setupSql())
  await expect(signUp(db, 'ann', 'dragon-club')).rejects.toThrow('bad_code')
  await db.query(`select private.set_signup_code('dragon-club')`)
  await signUp(db, 'ann', 'dragon-club')
}, 60000)

it('reads the whole guide', () => {
  const guide = readGuide(readFileSync(new URL('../HOSTING.md', import.meta.url), 'utf8'))
  const blocks = guide.flatMap((s) => s.blocks)
  expect(blocks.filter((b) => b.kind === 'sql')).toHaveLength(1)
  expect(blocks.some((b) => b.kind === 'code' && b.text.startsWith('Help me host'))).toBe(true)
  // nothing is left as Markdown the reader doesn't know
  const text = blocks.flatMap((b) => (b.kind === 'p' ? [b.text] : 'items' in b ? b.items : [])).flatMap(pieces).filter((p) => !('kind' in p)).map((p) => p.text)
  expect(text.filter((t) => /\*\*|`|\]\(|<!--|^\s*(#|-|\d+\.) /.test(t))).toEqual([])
})
