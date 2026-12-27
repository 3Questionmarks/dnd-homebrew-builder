import { useSyncExternalStore } from 'react'
import { buildRegistry } from '../engine/loader'
import { getImage, putImage } from '../engine/images'
import { getStandard, onStandard, pick, setStandard, type SettingsKind } from '../engine/standard'
import { settingsOf } from '../engine/settings'
import type { RuleTemplate } from '../engine/templates'
import type { LootTable } from '../engine/loot'
import type { DiceTemplate } from '../engine/diceTemplates'
import type { Character, CharacterSettings } from '../engine/types'
import { getStored, onStored, setStored, type LocalFile } from '../state'
import { dropLog, forgetSnapshot, readLog, replaceLog, type LogEntry } from '../ui/changeLog'
import { getBase, putBase } from './bases'
import { HAS_ACCOUNTS } from './config'
import { cardOf, registryFor } from './campaigns'
import { Engine, NewerFormat, NO_CARDS, noLinks, type AccountData, type CardPictures, type Host, type Links } from './engine'
import { withLock } from './lock'
import { same, type Side } from './merge'

// Who's signed in, and when to sync. The rest of the app reads `useOnline()` and calls the functions below.

export interface OnlineState {
  /** starting: signed in last time, still checking */
  phase: 'out' | 'starting' | 'in'
  user: { id: string; name: string } | null
  sync: 'waiting' | 'syncing' | 'saved' | 'offline' | 'error' | 'update'
  error: string
  links: Links | null
  /** characters whose pictures didn't all fit */
  full: string[]
  /** the general settings or homebrew have pictures that didn't fit */
  accountFull: boolean
  ask: { name: string; conflicts: string[]; answer: (s: Side) => void } | null
  notices: string[]
}
let state: OnlineState = { phase: 'out', user: null, sync: 'waiting', error: '', links: null, full: [], accountFull: false, ask: null, notices: [] }
const subs = new Set<() => void>()
const set = (p: Partial<OnlineState>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
export const useOnline = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)
/** For online/party.ts: who's signed in, being told when that or a save changes, and the connection while signed in. */
export const onlineState = () => state
export const onOnline = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const connection = async () => (engine ? (await load()).cloud : null)
export const dismissNotice = (i: number) => set({ notices: state.notices.filter((_, j) => j !== i) })
export const notice = (text: string) => set({ notices: [...state.notices, text] })

const LINKS = 'dndb.online.'
const readLinks = (user: string): Links => { try { return { ...noLinks(user), ...JSON.parse(localStorage.getItem(LINKS + user) ?? '{}') } } catch { return noLinks(user) } }

const chars = () => getStored<Character[]>('chars', [])

/** Characters that follow the standard settings keep the ones they had, as `settings` of their own, when those are replaced. */
function keepOldStandard(next: Partial<CharacterSettings>) {
  const old = getStandard()
  if (!old) return
  const reg = buildRegistry(getStored<LocalFile[]>('homebrew', []))
  const plain = { settings: {} } as Character
  const before = settingsOf(plain, reg)
  const effective = new Map(chars().map((c) => [c.id, settingsOf(c, reg)]))
  setStandard(next)
  const after = settingsOf(plain, reg)
  const changed = (['display', 'rules'] as SettingsKind[]).filter((k) => !same(JSON.parse(JSON.stringify(pick(before, k))), JSON.parse(JSON.stringify(pick(after, k)))))
  if (!changed.length || !chars().length) return
  const kept: string[] = []
  setStored<Character[]>('chars', (cs) => cs.map((c) => {
    const mine = changed.filter((k) => !(k === 'display' ? c.ownDisplay : c.ownRules))
    if (!mine.length) return c
    kept.push(c.name)
    const out = { ...c, settings: { ...c.settings } as CharacterSettings }
    for (const k of mine) {
      Object.assign(out.settings!, pick(effective.get(c.id), k))
      if (k === 'display') out.ownDisplay = true
      else out.ownRules = true
    }
    return out
  }), [])
  if (kept.length) notice(`Your online general settings are now used on this computer. ${kept.join(', ')} had different ones here, and ${kept.length > 1 ? 'keep them as their' : 'keeps them as its'} own.`)
}

function hostFor(user: string): Host {
  return {
    user,
    chars,
    setChars(fn) {
      const old = chars()
      // characters that come out the same keep their object, so nothing is recalculated
      const next = fn(old).map((c) => { const was = old.find((o) => o.id === c.id); return was && same(was, c) ? was : c })
      if (next.length === old.length && next.every((c, i) => c === old[i])) return
      for (const c of next) if (!old.includes(c)) forgetSnapshot(c.id)
      if (!setStored('chars', next, [])) throw new Error("this browser's storage is full")
    },
    log: readLog,
    setLog: (id, log) => { if (!same(log, readLog(id))) replaceLog(id, log as LogEntry[]) },
    account: (): AccountData => ({ standard: getStandard() as Record<string, unknown> | null, homebrew: getStored<LocalFile[]>('homebrew', []).map(({ name, text }) => ({ name, text })), templates: getStored<RuleTemplate[]>('templates', []), diceTemplates: getStored<DiceTemplate[]>('diceTemplates', []), lootTables: getStored<LootTable[]>('lootTables', []), cardPictures: getStored<CardPictures>('cardPictures', NO_CARDS) }),
    setAccount(d, firstTime) {
      if (!same(d.homebrew, this.account().homebrew) && !setStored('homebrew', d.homebrew, [])) throw new Error("this browser's storage is full")
      if (d.templates && !same(d.templates, getStored('templates', [])) && !setStored('templates', d.templates, [])) throw new Error("this browser's storage is full")
      if (d.diceTemplates && !same(d.diceTemplates, getStored('diceTemplates', [])) && !setStored('diceTemplates', d.diceTemplates, [])) throw new Error("this browser's storage is full")
      if (d.lootTables && !same(d.lootTables, getStored('lootTables', [])) && !setStored('lootTables', d.lootTables, [])) throw new Error("this browser's storage is full")
      if (d.cardPictures && !same(d.cardPictures, getStored('cardPictures', NO_CARDS)) && !setStored('cardPictures', d.cardPictures, NO_CARDS)) throw new Error("this browser's storage is full")
      if (d.standard && !same(d.standard, getStandard())) {
        if (firstTime) keepOldStandard(d.standard)
        else setStandard(d.standard)
      }
    },
    links: () => readLinks(user),
    setLinks(l) { localStorage.setItem(LINKS + user, JSON.stringify(l)); if (state.user?.id === user) set({ links: l }) },
    base: (k) => getBase(`${user}/${k}`),
    setBase: (k, b) => putBase(`${user}/${k}`, b),
    image: getImage,
    maxHp: (c) => { try { return cardOf(c, registryFor(c.id)).max } catch { return Infinity } },
    setImage: putImage,
    hash,
    ask: (name, conflicts) => new Promise((res) => set({ ask: { name, conflicts, answer: (s) => { set({ ask: null }); res(s) } } })),
    notice,
  }
}

export async function hash(dataUrl: string) {
  const bytes = await (await fetch(dataUrl)).arrayBuffer()
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------- when to sync ----------

type CloudModule = typeof import('./cloud')
let mod: Promise<CloudModule> | null = null
let engine: Engine | null = null
let timer: ReturnType<typeof setTimeout> | undefined, due = 0

/** Run something on the online copy, showing how it went. False if it failed. */
async function during(fn: (e: Engine) => Promise<void>): Promise<boolean> {
  const e = engine
  if (!e) return false
  if (state.sync === 'waiting') set({ sync: 'syncing' }) // later checks are silent unless something changed
  try {
    await withLock(() => fn(e))
    if (engine === e) set({ sync: 'saved', error: '', full: [...e.full], accountFull: e.accountFull })
    return true
  } catch (err) {
    if (engine !== e) return false
    const m = await load()
    if (err instanceof m.Offline) set({ sync: 'offline' })
    else if (err instanceof m.SignedOut) set({ sync: 'error', error: 'Sign out and back in to carry on saving online.' })
    else if (err instanceof NewerFormat) set({ sync: 'update' })
    else set({ sync: 'error', error: (err as Error).message })
    return false
  }
}
export const syncNow = () => { clearTimeout(timer); due = 0; return during((e) => e.run()) }

/** Sync this soon, or sooner if already planned: typing doesn't keep putting it off. */
function soon(ms: number) {
  if (!engine) return
  const at = Date.now() + ms
  if (due && due <= at) return
  clearTimeout(timer); due = at
  timer = setTimeout(() => { due = 0; void syncNow() }, ms)
}

function load() {
  mod ??= import('./cloud').then((m) => { m.onSession(session); return m }).catch((e) => { mod = null; throw e })
  return mod
}

/** Something anyone may read, whether or not they're signed in. */
export async function openly<T>(fn: (c: CloudModule['cloud']) => Promise<T>): Promise<T | undefined> { return HAS_ACCOUNTS ? fn((await load()).cloud) : undefined }

let opening = ''
function session(u: { id: string; name: string } | null) {
  if (u?.id === state.user?.id && (u || state.phase === 'out')) return
  if (!u) {
    opening = ''
    const had = state.user
    engine = null; clearTimeout(timer); due = 0
    set({ phase: 'out', user: null, links: null, sync: 'waiting', full: [], accountFull: false, error: '' })
    if (had && !leaving) notice('You were signed out, so changes are only being saved on this computer. Sign in again to carry on.')
    return
  }
  if (opening === u.id) return
  opening = u.id
  void load().then((m) => {
    if (opening !== u.id) return
    opening = ''
    engine = new Engine(m.cloud, hostFor(u.id))
    set({ phase: 'in', user: u, links: readLinks(u.id), sync: 'waiting' })
    void syncNow()
  })
}

/** Called once, when the app opens. */
export function startOnline() {
  if (!HAS_ACCOUNTS) return
  onStored((k) => {
    if (k === 'active') return
    if (engine && (state.sync === 'saved' || state.sync === 'error')) set({ sync: 'syncing' })
    soon(2000)
  })
  onStandard(() => soon(2000))
  window.addEventListener('dnd-image', () => soon(2000))
  window.addEventListener('dnd-history-saved', () => soon(15_000))
  window.addEventListener('online', () => soon(0))
  window.addEventListener('focus', () => soon(0))
  // leaving this tab may mean picking up another device
  document.addEventListener('visibilitychange', () => { if (document.hidden && due) void syncNow() })
  window.addEventListener('storage', (e) => { if (state.user && e.key === LINKS + state.user.id) set({ links: readLinks(state.user.id) }) })
  setInterval(() => { if (!document.hidden) soon(0) }, 60_000)
  if (!localStorage.getItem('dndb.auth')) return
  set({ phase: 'starting' })
  load().catch(() => set({ phase: 'out' })) // offline before the app was ever fully loaded
}

// ---------- what the Account page does ----------

let leaving = false

export const signIn = async (name: string, password: string) => (await load()).signIn(name, password)
export const signUp = async (name: string, password: string, code: string) => (await load()).signUp(name, password, code)
export const changePassword = async (password: string) => (await load()).changePassword(password)

const need = (ok: boolean) => { if (!ok) throw new Error(state.sync === 'offline' ? "You're offline. Try again when you're connected." : state.error || 'That did not work. Try again.') }

export const saveOnline = (id: string) => during((e) => e.start(id))
export const stopOnline = (id: string) => during((e) => e.stop(id))
/** Whether a character is saved online: in the account that's signed in, or in one that isn't (or not yet). */
export function linked(id: string): 'yes' | 'elsewhere' | 'no' {
  if (state.links?.chars[id]) return 'yes'
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k?.startsWith(LINKS) && readLinks(k.slice(LINKS.length)).chars[id]) return 'elsewhere'
  }
  return 'no'
}
/** The character is being deleted here. If it's saved in the account that's signed in, the online copy goes too, now or when next online. */
export function deleting(id: string) { engine?.forget(id); dropLog(id); soon(0) }
/** Bytes of pictures online: each character's (by its id here), and those that belong to none of them. */
export interface PictureUse { chars: Record<string, number>; account: number }
export async function pictureUse(): Promise<PictureUse | undefined> {
  const e = engine
  if (!e) return undefined
  const ids = Object.keys(e.host.links().chars)
  const [account, ...sizes] = await Promise.all([e.accountUsage(), ...ids.map((id) => e.usage(id))])
  return { account, chars: Object.fromEntries(ids.map((id, i) => [id, sizes[i]])) }
}

export interface Version { id: number; reason: 'earlier' | 'conflict' | 'restore' | 'dm' | 'manual'; saved_at: string; name: string | null; level: number | null }
export async function versions(id: string): Promise<Version[]> {
  const l = state.links?.chars[id]
  return l && engine ? engine.cloud.rpc<Version[]>('list_versions', { p_id: l.id }) : []
}
export const restoreVersion = async (id: string, version: number) => need(await during((e) => e.restore(id, version)))
/** Back up a character now. False if it already has as many as it can. */
export async function backUp(id: string): Promise<boolean> {
  let made = false
  need(await during(async (e) => { made = await e.backUp(id) }))
  return made
}
export const deleteBackup = async (id: string, version: number) => need(await during((e) => e.deleteBackup(id, version)))

/** Sign out. With `remove`, characters saved online are taken off this computer first (once they're safely online). */
export async function signOut(remove: boolean) {
  if (remove) {
    need(await syncNow())
    if (engine?.full.size) throw new Error("Some pictures don't fit online, so removing the characters here would lose them. Remove a few pictures first, or sign out and keep the characters here.")
    dropLocal(true)
  }
  await leave()
}
/** Forget what's linked to this account here, and the characters themselves with `chars`. */
function dropLocal(alsoChars: boolean) {
  const user = state.user?.id
  if (!user) return
  const links = readLinks(user)
  engine = null
  for (const l of [...Object.values(links.chars).map((x) => x.id), 'account']) void putBase(`${user}/${l}`, undefined)
  localStorage.removeItem(LINKS + user)
  if (!alsoChars) return
  setStored<Character[]>('chars', (cs) => cs.filter((c) => !links.chars[c.id]), [])
  for (const id of Object.keys(links.chars)) dropLog(id)
}
async function leave() {
  leaving = true
  engine = null
  try { await (await load()).signOut(); session(null) } finally { leaving = false }
}

/** Delete the account and everything online. Characters stay on this computer. */
export async function deleteAccount() {
  const m = await load(), user = state.user
  if (!user) return
  need(await during(async (e) => {
    for (const f of await m.cloud.folders(user.id)) await e.clearFolder(f)
    // a campaign goes with its DM's account, and its songs with it
    for (const c of await m.cloud.rpc<{ id: string; is_dm: boolean; music?: number }[]>('party_state')) if (c.is_dm && c.music !== undefined) await m.cloud.music.remove((await m.cloud.music.list(c.id)).map((f) => `${c.id}/${f.name}`))
    const songs = await m.cloud.music.list(user.id)
    if (songs.length) await m.cloud.music.remove(songs.map((f) => `${user.id}/${f.name}`))
    await m.cloud.rpc('delete_my_account')
  }))
  dropLocal(false)
  await leave()
}
