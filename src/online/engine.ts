import { mergeTemplates, type RuleTemplate } from '../engine/templates'
import { dicePictures } from '../engine/diceLook'
import type { LootTable } from '../engine/loot'
import type { DiceTemplate } from '../engine/diceTemplates'
import type { Character, CharacterSettings } from '../engine/types'
import { FORMAT } from './config'
import { merge, mergeLogs, same, type Side } from './merge'

// Keeps characters marked "Save online" the same in this browser and online. The browser's copy always comes first:
// everything is saved here as usual, and this sends it on when it can. It knows nothing about React or Supabase
// (both are passed in), so the tests run it against a real database.

export type Pictures = Record<string, string>
export interface StoredFile { name: string; size: number; created: number }
type Row = { id: string; data: Character; history: { log?: LogLike[] }; pictures: Pictures; format: number; version: number; /** the DM's last save */ dm_version?: number }
interface LogLike { time: number; kind: string; text: string; result?: number }
/** The player's own pictures for cards of a deck, by what's on the card. `off`: kept, but the icons are shown. */
export interface CardPictures { pics: Record<string, string>; off?: boolean }
export const NO_CARDS: CardPictures = { pics: {} }
export interface AccountData { standard: Record<string, unknown> | null; homebrew: { name: string; text: string }[]; /** missing when an older version of the app saved it */ templates?: RuleTemplate[]; diceTemplates?: DiceTemplate[]; lootTables?: LootTable[]; cardPictures?: CardPictures }
type AccountRow = { data: AccountData | null; pictures: Pictures | null; format: number | null; version: number | null }

/** The online side. */
export interface Cloud {
  rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T>
  files(dir: string): Promise<StoredFile[]>
  /** false = refused, because the character's picture space is full */
  upload(path: string, dataUrl: string): Promise<boolean>
  download(path: string): Promise<string | undefined>
  remove(paths: string[]): Promise<void>
}

/** The last copy this browser and the online one agreed on. */
export interface Base { data: unknown; pictures: Pictures; log?: LogLike[] }
export interface Links {
  /** the player these belong to */
  user: string
  /** character id here → its online id, and the online version this browser has */
  chars: Record<string, { id: string; version: number }>
  account: number
  /** online ids still to be deleted (it was deleted here while offline) */
  deleted: string[]
}
export const noLinks = (user: string): Links => ({ user, chars: {}, account: 0, deleted: [] })

/** The browser side. */
export interface Host {
  user: string
  chars(): Character[]
  /** must be saved in the browser before it returns (or throw): what's agreed with the online copy is recorded next */
  setChars(fn: (cs: Character[]) => Character[]): void
  log(id: string): LogLike[]
  setLog(id: string, log: LogLike[]): void
  account(): AccountData
  setAccount(d: AccountData, firstTime: boolean): void
  links(): Links
  setLinks(l: Links): void
  base(key: string): Promise<Base | undefined>
  setBase(key: string, b: Base | undefined): Promise<void>
  image(id: string): Promise<string | undefined>
  setImage(id: string, dataUrl: string): Promise<void>
  /** a name for the picture's contents: the same picture always gets the same one */
  hash(dataUrl: string): Promise<string>
  /** both computers changed the same thing: which to keep */
  ask(name: string, conflicts: string[]): Promise<Side>
  /** its hit point maximum, for adding up damage from the player and the DM */
  maxHp(c: Character): number
  notice(text: string): void
}

export class NewerFormat extends Error { constructor() { super('newer_format') } }

/** The pictures a character shows. Uncropped originals aren't included: they stay on the computer they were added on. */
export function shownPictures(data: unknown): string[] {
  const text = JSON.stringify(data) ?? ''
  const ids = new Set([...text.matchAll(/data-img=\\?"([\w-]+)\\?"/g)].map((m) => m[1]))
  const d = data as Partial<Character> & { standard?: { sheetBackground?: { img?: string }; dice?: CharacterSettings['dice'] }; diceTemplates?: DiceTemplate[]; cardPictures?: CardPictures }
  for (const id of [d?.portrait?.img, d?.settings?.sheetBackground?.img, d?.standard?.sheetBackground?.img, ...dicePictures(d?.settings?.dice), ...dicePictures(d?.standard?.dice), ...(d?.diceTemplates ?? []).flatMap((t) => dicePictures(t.look)), ...Object.values(d?.cardPictures?.pics ?? {})]) if (id) ids.add(id)
  return [...ids]
}

const strip = (c: Character): Omit<Character, 'id'> => { const { id: _id, why: _why, ...rest } = c; void _id; void _why; return JSON.parse(JSON.stringify(rest)) }
const HOUR = 3600e3

export class Engine {
  private busy: Promise<void> | null = null
  private again = false
  /** characters whose pictures didn't all fit online */
  readonly full = new Set<string>()
  /** the general settings and homebrew have pictures that didn't fit online */
  accountFull = false
  readonly cloud: Cloud
  readonly host: Host
  constructor(cloud: Cloud, host: Host) { this.cloud = cloud; this.host = host }

  private link(id: string) { return this.host.links().chars[id] as { id: string; version: number } | undefined }
  private setLink(id: string, l: { id: string; version: number } | undefined) {
    const links = structuredClone(this.host.links())
    if (l && links.deleted.includes(l.id)) return // stopped or deleted here meanwhile
    if (l) links.chars[id] = l
    else delete links.chars[id]
    this.host.setLinks(links)
  }
  private char(id: string) { return this.host.chars().find((c) => c.id === id) }

  /** Bring both sides up to date. Calls made while one is running are folded into one more run after it. */
  run(): Promise<void> {
    if (this.busy) { this.again = true; return this.busy }
    this.busy = (async () => {
      try { do { this.again = false; await this.once() } while (this.again) }
      finally { this.busy = null }
    })()
    return this.busy
  }

  private async once() {
    for (const id of this.host.links().deleted) await this.deleteOnline(id)
    const state = await this.cloud.rpc<{ characters: { id: string; version: number; format: number }[]; account: number | null }>('sync_state')
    if (state.characters.some((c) => c.format > FORMAT)) throw new NewerFormat()
    await this.syncAccount(state.account ?? 0)

    const online = new Map(state.characters.map((c) => [c.id, c]))
    for (const [local, l] of Object.entries(this.host.links().chars)) {
      if (!this.char(local)) { this.setLink(local, undefined); await this.host.setBase(l.id, undefined); continue }
      const o = online.get(l.id)
      online.delete(l.id)
      if (l.version === 0) continue // not sent yet, or its reply was lost: sending it again sorts it out
      if (!o) {
        this.setLink(local, undefined); await this.host.setBase(l.id, undefined)
        this.host.notice(`${this.char(local)!.name} was taken offline or deleted on another computer. The copy on this computer is still here.`)
      } else if (o.version > l.version) await this.pull(local, l.id)
    }
    // saved online from another computer: add them here
    for (const id of online.keys()) await this.addFromOnline(id)
    for (const local of Object.keys(this.host.links().chars)) await this.push(local)
  }

  /** Start saving a character online. */
  async start(local: string) {
    const links = structuredClone(this.host.links())
    if (links.chars[local] || !this.char(local)) return
    links.chars[local] = { id: crypto.randomUUID(), version: 0 }
    this.host.setLinks(links)
    await this.run()
  }

  /** Stop saving a character online: the online copy goes, the one here stays. */
  async stop(local: string) { this.forget(local); await this.run() }

  /** Note at once that the online copy is to go; the next run deletes it. Also for when it's being deleted here. */
  forget(local: string) {
    const l = this.link(local)
    if (!l) return
    const links = structuredClone(this.host.links())
    delete links.chars[local]
    links.deleted.push(l.id) // even if it may never have been sent: that reply could have been lost
    this.host.setLinks(links)
    void this.host.setBase(l.id, undefined)
  }

  private async deleteOnline(id: string) {
    await this.clearFolder(id)
    await this.cloud.rpc('delete_character', { p_id: id })
    const links = structuredClone(this.host.links())
    links.deleted = links.deleted.filter((x) => x !== id)
    this.host.setLinks(links)
  }
  private dir(folder: string) { return `${this.host.user}/${folder}` }
  async clearFolder(folder: string) {
    const files = await this.cloud.files(this.dir(folder))
    if (files.length) await this.cloud.remove(files.map((f) => `${this.dir(folder)}/${f.name}`))
  }
  async usage(local: string): Promise<number> {
    const l = this.link(local)
    return l ? this.folderSize(l.id) : 0
  }
  /** Pictures that belong to no character, such as the general background. */
  accountUsage(): Promise<number> { return this.folderSize('account') }
  private async folderSize(folder: string) { return (await this.cloud.files(this.dir(folder))).reduce((a, f) => a + f.size, 0) }

  // ---------- sending ----------

  private async push(local: string) {
    for (let tries = 0; tries < 5; tries++) {
      const c = this.char(local), l = this.link(local)
      if (!c || !l) return
      const data = strip(c), log = this.host.log(local)
      if (l.version === 0) {
        const r = await this.cloud.rpc<{ version?: number; current?: Row }>('create_character', { p_id: l.id, p_data: data, p_history: { log }, p_pictures: {}, p_format: FORMAT })
        if (!this.link(local)) return // stopped or deleted here meanwhile
        const now = r.current ?? { version: r.version!, data, pictures: {} }
        await this.host.setBase(l.id, { data: now.data, pictures: now.pictures, log })
        this.setLink(local, { id: l.id, version: now.version })
        continue
      }
      const base = await this.host.base(l.id)
      const pictures = await this.sendPictures(l.id, data, base?.pictures ?? {}, local)
      if (base && same(base.data, data) && same(base.pictures, pictures) && same(base.log ?? [], log)) return
      const r = await this.cloud.rpc<{ version?: number; conflict?: boolean; missing?: boolean; newer_format?: boolean }>('save_character',
        { p_id: l.id, p_base: l.version, p_data: data, p_history: { log }, p_pictures: pictures, p_format: FORMAT })
      if (r.newer_format) throw new NewerFormat()
      if (r.missing) return // deleted on another computer meanwhile: the next run notices
      if (r.conflict) { await this.pull(local, l.id); continue }
      if (!this.link(local)) return // stopped or deleted here meanwhile
      await this.host.setBase(l.id, { data, pictures, log })
      this.setLink(local, { id: l.id, version: r.version! })
      if (!same(base?.pictures, pictures)) await this.tidy(l.id, pictures, true)
    }
  }

  /** Upload what isn't online yet; returns picture id → file for everything the character shows. */
  private async sendPictures(folder: string, data: unknown, known: Pictures, local?: string): Promise<Pictures> {
    const out: Pictures = {}
    let full = false, tidied = false
    for (const id of shownPictures(data)) {
      const url = await this.host.image(id)
      if (!url) { if (known[id]) out[id] = known[id]; continue } // not on this computer: leave the online one alone
      const file = `${id}-${await this.host.hash(url)}`
      if (known[id] !== file) {
        const path = `${this.dir(folder)}/${file}`
        let ok = await this.cloud.upload(path, url)
        if (!ok && !tidied) { // make room: automatic backups lose their pictures before new ones are refused
          tidied = true
          await this.tidy(folder, { ...known, ...out }, false)
          ok = await this.cloud.upload(path, url)
        }
        if (!ok) { full = true; if (known[id]) out[id] = known[id]; continue }
      }
      out[id] = file
    }
    if (!local) this.accountFull = full
    else if (full) this.full.add(local)
    else this.full.delete(local)
    return out
  }

  /**
   * Remove online files nothing uses. Recent ones are left: another computer may be about to use them.
   * Backups the player made always keep their pictures; the automatic ones only with `keepAutomatic`.
   */
  private async tidy(folder: string, used: Pictures, keepAutomatic: boolean) {
    const keep = new Set(Object.values(used))
    if (folder !== 'account') {
      for (const v of await this.cloud.rpc<{ reason: string; pictures: Pictures }[]>('list_versions', { p_id: folder })) {
        if (keepAutomatic || v.reason === 'manual') for (const f of Object.values(v.pictures ?? {})) keep.add(f)
      }
    }
    const old = (await this.cloud.files(this.dir(folder))).filter((f) => !keep.has(f.name) && Date.now() - f.created > (keepAutomatic ? HOUR : HOUR / 6))
    if (old.length) await this.cloud.remove(old.map((f) => `${this.dir(folder)}/${f.name}`))
  }

  // ---------- receiving ----------

  /** Fetch pictures that changed online. Returns the ids changed on both sides, which are left alone unless `take`. */
  private async fetchPictures(folder: string, online: Pictures, base: Pictures, take = false): Promise<string[]> {
    const both: string[] = []
    for (const [id, file] of Object.entries(online)) {
      const mine = await this.host.image(id)
      const mineFile = mine ? `${id}-${await this.host.hash(mine)}` : undefined
      if (mineFile === file || (mine && base[id] === file)) continue
      if (mine && base[id] && mineFile !== base[id] && !take) { both.push(id); continue }
      const url = await this.cloud.download(`${this.dir(folder)}/${file}`)
      if (url) await this.host.setImage(id, url)
    }
    return both
  }

  private async pull(local: string, id: string) {
    const row = await this.cloud.rpc<Row | null>('get_character', { p_id: id })
    if (!row) return
    if (row.format > FORMAT) throw new NewerFormat()
    const base = await this.host.base(id)
    const both = await this.fetchPictures(id, row.pictures, base?.pictures ?? {})
    const cur = this.char(local)
    if (!cur || !this.link(local)) return
    // the DM changed it: theirs wins without asking, damage and healing add up, and the player's side is kept as a version
    const byDm = (row.dm_version ?? 0) > this.link(local)!.version, maxHp = byDm ? this.host.maxHp(cur) : undefined
    const m = merge(base?.data, strip(cur) as unknown, row.data as unknown, 'here', maxHp)
    const conflicts = [...m.conflicts, ...both.map((x) => `pictures.${x}`)]
    let side: Side = 'here'
    if (conflicts.length) {
      side = byDm ? 'online' : await this.host.ask(cur.name, conflicts)
      const now = this.char(local)
      if (!now || !this.link(local)) return
      // the side not chosen is kept as a backup
      const lost = side === 'here' ? { data: row.data, pictures: row.pictures } : { data: strip(now), pictures: await this.sendPictures(id, strip(now), base?.pictures ?? {}, local) }
      await this.cloud.rpc('keep_version', { p_id: id, p_data: lost.data, p_pictures: lost.pictures, p_format: FORMAT })
      if (side === 'online') await this.fetchPictures(id, row.pictures, base?.pictures ?? {}, true)
    }
    this.host.setLog(local, mergeLogs(base?.log ?? [], this.host.log(local), row.history.log ?? []))
    // merged again with whatever the character is by now, so an edit made a moment ago isn't lost
    this.host.setChars((cs) => cs.map((c) => (c.id === local ? { ...(merge(base?.data, strip(c) as unknown, row.data as unknown, side, maxHp).value as Character), id: local, ...(c.why ? { why: c.why } : {}) } : c)))
    await this.host.setBase(id, { data: row.data, pictures: row.pictures, log: row.history.log ?? [] })
    this.setLink(local, { id, version: row.version })
  }

  private async addFromOnline(id: string) {
    const row = await this.cloud.rpc<Row | null>('get_character', { p_id: id })
    if (!row) return
    await this.fetchPictures(id, row.pictures, {})
    if (this.host.links().deleted.includes(id)) return // deleted here meanwhile
    const local = Math.random().toString(36).slice(2, 10)
    this.host.setLog(local, row.history.log ?? [])
    await this.host.setBase(id, { data: row.data, pictures: row.pictures, log: row.history.log ?? [] })
    this.host.setChars((cs) => [...cs, { ...row.data, id: local }])
    this.setLink(local, { id, version: row.version })
  }

  // ---------- backups ----------

  /** Back up the character as it is now. False if it already has as many as it can. */
  async backUp(local: string): Promise<boolean> {
    await this.run() // so the online copy, which is what's backed up, has the latest changes
    const l = this.link(local)
    if (!l) throw new Error("This character isn't saved online any more.")
    return !(await this.cloud.rpc<{ full: boolean }>('make_backup', { p_id: l.id })).full
  }

  /** Delete a backup the player made, and the pictures only it used. */
  async deleteBackup(local: string, versionId: number) {
    const l = this.link(local)
    if (!l) return
    await this.cloud.rpc('delete_backup', { p_id: l.id, p_version_id: versionId })
    const base = await this.host.base(l.id)
    if (base) await this.tidy(l.id, base.pictures, true)
  }

  /** Go back to a backup; the current character is kept as an automatic one. */
  async restore(local: string, versionId: number) {
    const l = this.link(local)
    if (!l) return
    await this.run() // so nothing unsaved is lost
    const v = await this.cloud.rpc<{ data: Character; pictures: Pictures; format: number } | null>('get_version', { p_id: l.id, p_version_id: versionId })
    const c = this.char(local), now = this.link(local)
    if (!v || !c || !now) return
    if (v.format > FORMAT) throw new NewerFormat()
    await this.fetchPictures(l.id, v.pictures, {}, true)
    const r = await this.cloud.rpc<{ version?: number }>('save_character', { p_id: l.id, p_base: now.version, p_data: v.data, p_history: { log: this.host.log(local) }, p_pictures: v.pictures, p_format: FORMAT, p_keep: true })
    if (!r.version) throw new Error('This character was just saved from another computer. Try again.')
    this.host.setLog(local, this.host.log(local))
    this.host.setChars((cs) => cs.map((x) => (x.id === local ? { ...v.data, id: local } : x)))
    await this.host.setBase(l.id, { data: v.data, pictures: v.pictures, log: this.host.log(local) })
    this.setLink(local, { id: l.id, version: r.version })
  }

  // ---------- standard settings, homebrew and templates ----------

  private async syncAccount(onlineVersion: number) {
    // files are matched by name, so each needs its own
    const mine = this.host.account(), named = uniqueNames(mine.homebrew)
    if (!same(named, mine.homebrew)) this.host.setAccount({ ...mine, homebrew: named }, false)
    for (let tries = 0; tries < 5; tries++) {
      const have = this.host.links().account
      const base = await this.host.base('account')
      if (onlineVersion > have) {
        const row = await this.cloud.rpc<AccountRow>('get_account')
        if ((row.format ?? 0) > FORMAT) throw new NewerFormat()
        if (row.data) {
          await this.fetchPictures('account', row.pictures ?? {}, base?.pictures ?? {}, true)
          const mine = this.host.account()
          this.host.setAccount(base ? mergeAccount(base.data as AccountData, mine, row.data) : { standard: row.data.standard ?? mine.standard, homebrew: joinFiles([], mine.homebrew, row.data.homebrew), templates: mergeTemplates([], mine.templates, row.data.templates), diceTemplates: mergeTemplates([], mine.diceTemplates, row.data.diceTemplates), lootTables: mergeTemplates([], mine.lootTables, row.data.lootTables), cardPictures: row.data.cardPictures ? merge(undefined, mine.cardPictures ?? NO_CARDS, row.data.cardPictures, 'online').value : mine.cardPictures }, !base)
          await this.host.setBase('account', { data: row.data, pictures: row.pictures ?? {} })
          this.host.setLinks({ ...structuredClone(this.host.links()), account: row.version ?? 0 })
        }
      }
      const data = JSON.parse(JSON.stringify(this.host.account())) as AccountData
      const now = await this.host.base('account')
      const pictures = await this.sendPictures('account', data, now?.pictures ?? {})
      if (now && same(now.data, data) && same(now.pictures, pictures)) return
      const r = await this.cloud.rpc<{ version?: number; newer_format?: boolean; current?: { version: number } }>('save_account',
        { p_base: this.host.links().account, p_data: data, p_pictures: pictures, p_format: FORMAT })
      if (r.newer_format) throw new NewerFormat()
      if (r.current) { onlineVersion = r.current.version; continue }
      await this.host.setBase('account', { data, pictures })
      this.host.setLinks({ ...structuredClone(this.host.links()), account: r.version! })
      if (!same(now?.pictures, pictures)) await this.tidy('account', pictures, false)
      return
    }
  }
}

const mergeAccount = (base: AccountData, here: AccountData, online: AccountData): AccountData => ({
  standard: merge(base.standard, here.standard, online.standard).value,
  homebrew: joinFiles(base.homebrew, here.homebrew, online.homebrew),
  templates: mergeTemplates(base.templates, here.templates, online.templates),
  diceTemplates: mergeTemplates(base.diceTemplates, here.diceTemplates, online.diceTemplates),
  lootTables: mergeTemplates(base.lootTables, here.lootTables, online.lootTables),
  cardPictures: online.cardPictures ? merge(base.cardPictures, here.cardPictures ?? NO_CARDS, online.cardPictures).value : here.cardPictures,
})

/** Give files that share a name their own: "a.yaml", "a (2).yaml"… */
export function uniqueNames(files: AccountData['homebrew']): AccountData['homebrew'] {
  const used = new Set<string>()
  return files.map((f) => {
    let name = f.name
    for (let n = 2; used.has(name); n++) name = /\.\w+$/.test(f.name) ? f.name.replace(/(\.\w+)$/, ` (${n})$1`) : `${f.name} (${n})`
    used.add(name)
    return name === f.name ? f : { ...f, name }
  })
}

/** Both computers' homebrew files. A file changed on both is kept twice, so nothing written is lost. */
export function joinFiles(base: AccountData['homebrew'], here: AccountData['homebrew'], online: AccountData['homebrew']): AccountData['homebrew'] {
  const at = (l: AccountData['homebrew'], n: string) => l.find((f) => f.name === n)
  const out: AccountData['homebrew'] = []
  for (const name of new Set([...here, ...online].map((f) => f.name))) {
    const b = at(base, name)?.text, h = at(here, name)?.text, o = at(online, name)?.text
    if (h === o || o === b) { if (h !== undefined) out.push({ name, text: h }) }
    else if (h === b) { if (o !== undefined) out.push({ name, text: o }) }
    else {
      // later files win when both define the same thing, so this computer's goes last
      if (o !== undefined) out.push({ name: h !== undefined ? `other computer - ${name}` : name, text: o })
      if (h !== undefined) out.push({ name, text: h })
    }
  }
  return out
}
