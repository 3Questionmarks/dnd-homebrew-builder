import type { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import type { Character } from '../../src/engine/types'
import { Engine, noLinks, type AccountData, type Base, type Cloud, type Host, type Links } from '../../src/online/engine'
import type { Side } from '../../src/online/merge'
import { as, rpc } from './db'

const files = new Map<string, string>()

/** The online side, on the real database with the real access rules. */
export function cloudFor(db: PGlite, uid: string, net = { on: true }): Cloud {
  const need = () => { if (!net.on) throw new TypeError('Failed to fetch') }
  return {
    async rpc(fn, args = {}) { need(); return rpc(db, uid, fn, args) },
    async files(dir) {
      need()
      const rows = await as<{ name: string; size: number }>(db, uid, `select name, (metadata->>'size')::int as size from storage.objects where name like $1`, [`${dir}/%`])
      return rows.map((r) => ({ name: r.name.slice(dir.length + 1), size: r.size, created: 0 }))
    },
    async upload(path, url) {
      need()
      try { await as(db, uid, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, $2) on conflict do nothing`, [path, JSON.stringify({ size: url.length })]) }
      catch (e) { if (/row-level security/.test(String(e))) return false; throw e }
      files.set(path, url); return true
    },
    async download(path) { need(); return files.get(path) },
    async remove(paths) { need(); for (const p of paths) await as(db, uid, `delete from storage.objects where name = $1`, [p]) },
  }
}

/** One browser: its own characters, pictures and records. */
export class Computer implements Host {
  list: Character[] = []; logs: Record<string, ReturnType<Host['log']>> = {}; pics = new Map<string, string>(); bases = new Map<string, Base>()
  acc: AccountData = { standard: null, homebrew: [] }; l: Links; notices: string[] = []; asked: string[][] = []; answer: Side = 'here'
  net = { on: true }; engine: Engine; user: string
  constructor(db: PGlite, user: string) { this.user = user; this.l = noLinks(user); this.engine = new Engine(cloudFor(db, user, this.net), this) }
  chars() { return this.list }
  setChars(fn: (cs: Character[]) => Character[]) { this.list = fn(this.list) }
  log(id: string) { return this.logs[id] ?? [] }
  setLog(id: string, log: ReturnType<Host['log']>) { this.logs[id] = log }
  account() { return this.acc }
  setAccount(d: AccountData) { this.acc = d }
  links() { return this.l }
  setLinks(l: Links) { this.l = l }
  async base(k: string) { return structuredClone(this.bases.get(k)) }
  async setBase(k: string, b: Base | undefined) { if (b) this.bases.set(k, structuredClone(b)); else this.bases.delete(k) }
  async image(id: string) { return this.pics.get(id) }
  async setImage(id: string, url: string) { this.pics.set(id, url) }
  async hash(url: string) { return createHash('sha256').update(url).digest('hex').slice(0, 16) }
  async ask(_n: string, c: string[]) { this.asked.push(c); return this.answer }
  maxHp() { return 30 }
  notice(t: string) { this.notices.push(t) }
  edit(patch: Partial<Character>, i = 0) { this.list = this.list.map((c, j) => (j === i ? { ...c, ...patch } : c)) }
}
