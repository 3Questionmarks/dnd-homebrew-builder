import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

// A throwaway Postgres with just enough of Supabase's own tables and roles to run our migrations for real.
const SUPABASE = `
create role anon; create role authenticated; create role supabase_auth_admin; create role service_role bypassrls;
create schema extensions; create schema auth; create schema storage;
grant usage on schema auth, storage, extensions to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, raw_user_meta_data jsonb, updated_at timestamptz);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id) on delete cascade);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated, anon;
create schema realtime; grant usage on schema realtime to authenticated;
create table realtime.messages (id bigint generated always as identity, topic text, event text, payload jsonb, private boolean);
alter table realtime.messages enable row level security; grant select on realtime.messages to authenticated;
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$ insert into realtime.messages (topic, event, payload, private) values (topic, event, payload, private) $$;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`

const DIR = new URL('../../supabase/migrations/', import.meta.url)
export const migrate = async (db: PGlite, from = '', to = '~') => {
  for (const f of readdirSync(DIR).sort()) if (f >= from && f < to) await db.exec(readFileSync(new URL(f, DIR), 'utf8'))
}
/** All the migrations, or those before one, to test what the next does to what's there. */
export async function makeDb(to?: string) {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(SUPABASE)
  await migrate(db, '', to)
  return db
}

/** Run one statement the way the API does: as a signed-in player (or as nobody, with null). */
export async function as<T = Record<string, unknown>>(db: PGlite, uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid ?? ''])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return (await tx.query<T>(sql, params)).rows
  })
}

/** Call one of the app's functions with named arguments, as the API does. */
export async function rpc(db: PGlite, uid: string | null, fn: string, args: Record<string, unknown> = {}): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const names = Object.keys(args)
  const vals = names.map((n) => { const v = args[n]; return n !== 'p_unset' && n !== 'p_perms' && v !== null && typeof v === 'object' ? JSON.stringify(v) : v })
  const rows = await as<{ r: unknown }>(db, uid, `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, vals)
  return rows[0]?.r
}

/** Sign up through the same check Supabase runs, then add the account. Returns its id, or throws the check's message. */
export async function signUp(db: PGlite, username: string, code: string, passwordHash = 'x'): Promise<string> {
  const user = { email: `${username.toLowerCase()}@players.invalid`, user_metadata: { username, code } }
  const { rows } = await db.query<{ r: { error?: { message: string } } }>(`select private.before_user_created($1) as r`, [JSON.stringify({ user })])
  if (rows[0].r.error) throw new Error(rows[0].r.error.message)
  const res = await db.query<{ id: string }>(`insert into auth.users (email, encrypted_password, raw_user_meta_data) values ($1, $2, $3) returning id`, [user.email, passwordHash, JSON.stringify(user.user_metadata)])
  return res.rows[0].id
}

/** Every permission but handing out roles. */
export const PERMS = ['gold_add', 'gold_take', 'gold_manage', 'items_add', 'items_take', 'items_move', 'items_remove', 'custom_add', 'custom_edit', 'food', 'storage', 'time_pass', 'time_set',
  'rest_start', 'downtime_start', 'split', 'turns_start', 'fights_run', 'quests_add', 'quests_complete', 'quests_edit', 'rewards', 'casts', 'homebrew']
/** What Everyone in a campaign may do: everything, unless said. */
export async function everyoneMay(db: PGlite, dm: string, campaign: string, perms = PERMS) {
  const all = (await rpc(db, dm, 'get_party_stash', { p_campaign: campaign })).roles.find((r: { everyone: boolean }) => r.everyone)
  await rpc(db, dm, 'save_role', { p_campaign: campaign, p_id: all.id, p_name: 'Everyone', p_perms: perms })
}
