import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campaign } from '../src/online/campaigns'
import type { DmNote } from '../src/online/notes'

// Two devices on the same notes, with a stand-in for the database.
const rows = new Map<string, { version: number; data: DmNote }>()
let version = 0
const call = async <T,>(fn: string, a: Record<string, unknown> = {}): Promise<T> => {
  const id = a.p_id as string, on = rows.get(id)
  if (fn === 'get_dm_notes') { const have = a.p_have as Record<string, number>; return { version, notes: [...rows].map(([k, r]) => ({ id: k, version: r.version, ...(have[k] !== r.version && { data: r.data }) })) } as T }
  if (fn === 'delete_dm_note') { rows.delete(id); version++; return undefined as T }
  if (!on && a.p_base) return { gone: true } as T
  if (on && on.version !== a.p_base) return { conflict: true } as T
  rows.set(id, { version: (on?.version ?? 0) + 1, data: a.p_data as DmNote }); version++
  return { version: rows.get(id)!.version } as T
}
const device = async () => {
  vi.resetModules()
  const n = await import('../src/online/notes'), c = await import('../src/online/campaigns')
  c.setCampaigns({ campaigns: [{ id: 'c', is_dm: true, notes: version } as Campaign] })
  n.saveNote('c', 'warm-up', null) // asking for them is a page's job; a draft does it too
  await n.fetchNotes(call, { id: 'c', notes: version }); await n.sendNotes(call)
  return n
}
const note = (title: string, html = ''): DmNote => ({ title, html })
const titles = (n: Awaited<ReturnType<typeof device>>) => n.notesOf('c')?.map((x) => `${x.title}|${x.html}`)

beforeEach(() => { rows.clear(); version = 0 })
describe("the DM's notes", () => {
  it('are saved, changed and removed', async () => {
    const a = await device()
    a.saveNote('c', 'n', note('One')); expect(titles(a)).toEqual(['One|']); expect(a.notesUnsent('c')).toBe(true)
    await a.sendNotes(call); expect(a.notesUnsent('c')).toBe(false); expect(rows.get('n')!.data.title).toBe('One')
    a.saveNote('c', 'n', note('One', 'x')); await a.sendNotes(call); expect(rows.get('n')!.data.html).toBe('x')
    a.saveNote('c', 'n', null); await a.sendNotes(call); expect(rows.size).toBe(0); expect(titles(a)).toEqual([])
  })
  it('puts two devices\' changes together', async () => {
    const a = await device(); a.saveNote('c', 'n', note('One', 'old')); await a.sendNotes(call)
    const b = await device(); expect(titles(b)).toEqual(['One|old'])
    b.saveNote('c', 'n', note('Two', 'old')); await b.sendNotes(call)
    a.saveNote('c', 'n', note('One', 'new')); await a.sendNotes(call)
    expect(rows.get('n')!.data).toMatchObject({ title: 'Two', html: 'new' }); expect(titles(a)).toEqual(['Two|new'])
  })
  it('keeps what was being written in a note removed elsewhere', async () => {
    const a = await device(); a.saveNote('c', 'n', note('One')); await a.sendNotes(call)
    rows.delete('n'); version++
    a.saveNote('c', 'n', note('One', 'more')); await a.sendNotes(call)
    expect(rows.get('n')!.data.html).toBe('more')
  })
  it('keeps what is written while it is being sent', async () => {
    const a = await device(); a.saveNote('c', 'n', note('A'))
    let once = true
    await a.sendNotes(async (fn, args) => { if (once && fn === 'save_dm_note') { once = false; a.saveNote('c', 'n', note('AB')) } return call(fn, args) })
    expect(rows.get('n')!.data.title).toBe('AB'); expect(a.notesUnsent('c')).toBe(false)
  })
})
