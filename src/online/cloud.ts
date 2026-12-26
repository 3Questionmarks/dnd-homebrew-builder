import { createClient, type AuthError, type Session } from '@supabase/supabase-js'
import { fileToDataUrl } from '../engine/images'
import { SUPABASE_KEY, SUPABASE_URL } from './config'
import type { Cloud, StoredFile } from './engine'

// The only file that talks to Supabase. It's loaded when someone signs in, so playing without an account never needs it.

export const AUTH_KEY = 'dndb.auth'
const client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: AUTH_KEY, detectSessionInUrl: false } })
const pictures = client.storage.from('pictures'), music = client.storage.from('music')

/** Couldn't reach the server at all: nothing is wrong, it just has to wait. */
export class Offline extends Error { constructor() { super('offline') } }
/** The sign-in is no longer valid (signed out elsewhere, or the password was reset). */
export class SignedOut extends Error { constructor() { super('signed_out') } }

const unreachable = (m: string) => /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(m)
function fail(e: { message: string; code?: string; status?: number; statusCode?: string | number }): never {
  if (unreachable(e.message)) throw new Offline()
  if (e.code === 'PGRST301' || e.code === 'PGRST303' || e.status === 401 || String(e.statusCode) === '401' || e.message === 'not_signed_in') throw new SignedOut()
  throw new Error(e.message)
}

// The database can't hold these characters, which can come in with pasted text
const storable = (args: object) => JSON.parse(JSON.stringify(args, (_k, v) => (typeof v === 'string' ? v.replaceAll('\0', '').toWellFormed() : v))) as Record<string, unknown>

async function list(dir: string, from = pictures) {
  const out = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await from.list(dir, { limit: 1000, offset })
    if (error) fail(error)
    out.push(...data)
    if (data.length < 1000) return out
  }
}

// folders have no id
const stored = (files: Awaited<ReturnType<typeof list>>): StoredFile[] =>
  files.filter((f) => f.id).map((f) => ({ name: f.name, size: Number(f.metadata?.size ?? 0), created: Date.parse(f.created_at ?? '') || Date.now() }))
const refused = (e: { message: string; statusCode?: string | number }) => /row-level security|maximum allowed size|mime type/i.test(e.message) || ['413', '415'].includes(String(e.statusCode ?? ''))
const gone = (e: { message: string; statusCode?: string | number }) => /not.?found/i.test(e.message) || String(e.statusCode) === '404'

export interface LiveCloud extends Cloud {
  folders(dir: string): Promise<string[]>
  /** Be told whenever something in a campaign changes. `live` says whether that's working. Returns how to stop. */
  listen(campaign: string, changed: () => void, live: (on: boolean) => void): () => void
  /** Uploaded songs, each at <campaign>/<id>, or <player>/<id> for a player's own. */
  music: {
    list(campaign: string): Promise<StoredFile[]>
    /** false = refused: it's too big or isn't a sound file, or there's no room left */
    upload(path: string, file: Blob, type: string): Promise<boolean>
    /** false = refused: there's no room left */
    copy(from: string, to: string): Promise<boolean>
    /** Undefined if it's not there any more. */
    download(path: string): Promise<Blob | undefined>
    remove(paths: string[]): Promise<void>
  }
}
export const cloud: LiveCloud = {
  async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
    const { data, error, status } = await client.rpc(fn, storable(args))
    if (error) fail({ ...error, message: error.message, status })
    return data as T
  },
  async files(dir) { return stored(await list(dir)) },
  async folders(dir) { return (await list(dir)).filter((f) => !f.id).map((f) => f.name) },
  async upload(path, dataUrl) {
    const blob = await (await fetch(dataUrl)).blob()
    const { error } = await pictures.upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
    if (!error) return true
    const status = String((error as { statusCode?: string | number }).statusCode ?? '')
    if (status === '409' || /already exists/i.test(error.message)) return true // names say what's inside, so it's the same picture
    if (refused(error)) return false
    return fail(error)
  },
  async download(path) {
    const { data, error } = await pictures.download(path)
    if (!error) return fileToDataUrl(data)
    if (gone(error)) return undefined
    return fail(error)
  },
  listen(campaign, changed, live) {
    const ch = client.channel(`campaign:${campaign}`, { config: { private: true } })
      .on('broadcast', { event: 'changed' }, changed)
      .subscribe((s) => live(s === 'SUBSCRIBED'))
    return () => { void client.removeChannel(ch) }
  },
  async remove(paths) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await pictures.remove(paths.slice(i, i + 100))
      if (error) fail(error)
    }
  },
  music: {
    async list(campaign) { return stored(await list(campaign, music)) },
    async upload(path, file, type) {
      const { error } = await music.upload(path, file, { contentType: type, cacheControl: '31536000' })
      if (error && !refused(error)) fail(error)
      return !error
    },
    async copy(from, to) {
      const { error } = await music.copy(from, to)
      if (error && !refused(error) && !/exists/i.test(error.message)) fail(error)
      return !error || /exists/i.test(error.message)
    },
    async download(path) {
      const { data, error } = await music.download(path)
      if (!error) return data
      return gone(error) ? undefined : fail(error)
    },
    async remove(paths) {
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await music.remove(paths.slice(i, i + 100))
        if (error) fail(error)
      }
    },
  },
}

// ---------- accounts ----------
// Supabase signs people in by email address. Players only ever see a username: the address is made from it, and
// .invalid is reserved so that it can never belong to anyone.
const emailOf = (username: string) => `${username.trim().toLowerCase()}@players.invalid`

function say(e: AuthError): string {
  if (unreachable(e.message) || e.name === 'AuthRetryableFetchError') return "Couldn't reach the server. Check your connection and try again."
  if (e.message.includes('bad_code')) return "That sign-up code isn't right, or sign-ups are closed. Ask whoever runs the site."
  if (e.message.includes('bad_username')) return 'Usernames are 3 to 20 letters, numbers, dashes or underscores.'
  switch (e.code) {
    case 'user_already_exists': case 'email_exists': return 'That username is taken.'
    case 'invalid_credentials': return 'Wrong username or password.'
    case 'signup_disabled': return 'Sign-ups are closed. Ask whoever runs the site.'
    case 'weak_password': return 'That password is too short or too easy to guess.'
    case 'same_password': return "That's already your password."
    case 'reauthentication_needed': return 'Sign out and back in, then change your password.'
    case 'over_request_rate_limit': case 'over_email_send_rate_limit': return 'Too many tries. Wait a few minutes, then try again.'
    case 'email_not_confirmed': return "This account can't be used yet: email confirmation is still switched on in Supabase."
    default: return e.message
  }
}

export async function signUp(username: string, password: string, code: string) {
  const { data, error } = await client.auth.signUp({ email: emailOf(username), password, options: { data: { username: username.trim(), code: code.trim() } } })
  if (error) throw new Error(say(error))
  if (!data.session) throw new Error("The account couldn't be opened: email confirmation is still switched on in Supabase.")
}
export async function signIn(username: string, password: string) {
  const { error } = await client.auth.signInWithPassword({ email: emailOf(username), password })
  if (error) throw new Error(say(error))
}
export async function changePassword(password: string) {
  const { error } = await client.auth.updateUser({ password })
  if (error) throw new Error(say(error))
}
export const signOut = () => client.auth.signOut({ scope: 'local' })

/** Told who's signed in now, and whenever that changes. */
export function onSession(f: (u: { id: string; name: string } | null) => void) {
  client.auth.onAuthStateChange((_event, s: Session | null) => {
    const u = s && { id: s.user.id, name: String(s.user.user_metadata?.username ?? s.user.email?.split('@')[0] ?? '') }
    // Supabase must not be called from inside this callback
    setTimeout(() => f(u), 0)
  })
}
