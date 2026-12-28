// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyCast, undoCast, type Cast } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import type { Character } from '../src/engine/types'
import { because, reasons } from '../src/engine/why'
import { changes } from '../src/online/sections'
import { newCharacter } from '../src/state'
import { useChangeLog, type LogEntry } from '../src/ui/changeLog'

const reg = buildRegistry()
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), id: 'c1', classId: 'fighter', level: 5, hp: { current: 10, temp: 0 }, ...p })
const hp = (c: Character, current: number | null, temp = 0): Character => ({ ...c, hp: { current, temp } })
const mass: Cast = { id: 'a', by: 'Mira', what: { name: 'Mass Cure Wounds', heal: 16 } }

describe('what changed a sheet', () => {
  it('says which spell healed and who cast it', () => {
    const c = applyCast(char(), mass, reg, 40, 'standard')
    expect(reasons(c.char.why!, 'heal')).toEqual({ why: ['Mass Cure Wounds, from Mira'], by: 'Mira' })
    expect(reasons(undoCast(c.char, mass, c.undo, reg, 40, 'standard').why!, 'damage').why).toEqual(['Mass Cure Wounds undone'])
  })
  it('notes nothing when nothing it could explain changed', () => {
    const c = char()
    expect(because(c, c, 'x')).toBe(c)
    expect(because(c, { ...c, notes: 'hi' }, 'x').why).toBeUndefined()
  })
  it('gives each of several causes its own part', () => {
    const c = char(), ring = because(c, hp(c, 13), 'Ring of Regeneration', { max: 40 }), all = because(c, hp(ring, null), 'Long Rest', { max: 40 })
    expect(reasons(all.why!, 'heal').why).toEqual(['Ring of Regeneration: +3', 'Long Rest: +27'])
    expect(because(c, ring, 'Long Rest', { max: 40 }).why).toHaveLength(1)
  })
  it('counts damage that only took Temporary Hit Points', () => {
    const c = hp(char(), 10, 5)
    expect(reasons(because(c, hp(c, 10, 2), 'Fire').why!, 'damage').why).toEqual(['Fire'])
  })
  it("isn't something the DM's changes send", () => {
    const { id: _id, ...a } = char(); void _id
    expect(changes(a, { ...a, why: because(char(), hp(char(), 5), 'x').why }, (x, y) => JSON.stringify(x) === JSON.stringify(y))).toEqual({ set: {}, unset: [] })
  })
})

describe('the history', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  beforeEach(() => localStorage.clear())
  let log: LogEntry[] = [], update: (fn: (c: Character) => Character) => void
  function Sheet({ start }: { start: Character }) {
    const [c, set] = useState(start), [change] = useState(() => (fn: (c: Character) => Character) => set((x) => fn(x)))
    const [comp, setComp] = useState(() => ({ c, comp: compute(c, reg) }))
    if (comp.c !== c) setComp({ c, comp: compute(c, reg) })
    update = change; log = useChangeLog(c, comp.comp, reg, change).log
    return null
  }
  const open = async (c: Character) => { const root = createRoot(document.createElement('div')); await act(async () => root.render(<Sheet start={c} />)); return root }

  it('keeps the cause with the entry, and uses each once', async () => {
    const root = await open(char({ hp: { current: 18, temp: 0 } }))
    await act(async () => update((c) => applyCast(c, mass, reg, 40, 'standard').char))
    expect(log[0]).toMatchObject({ kind: 'heal', text: 'Healed 16 (HP 18 → 34)', why: ['Mass Cure Wounds, from Mira'], by: 'Mira' })
    await act(async () => update((c) => hp(c, 32)))
    expect(log[0].text).toBe('Took 2 damage (HP 34 → 32)'); expect(log[0].why).toBeUndefined()
    await act(async () => update((c) => ({ ...applyCast(c, { id: 'b', by: 'Mira', what: { name: 'Haste', effect: 'hasted' } }, reg, 40, 'standard').char })))
    expect(log[0]).toMatchObject({ kind: 'add', why: ['Haste, from Mira'] })
    await act(async () => root.unmount())
  })
  it('finds the cause when the sheet was closed at the time', async () => {
    const c = char({ hp: { current: 18, temp: 0 } }), first = await open(c)
    await act(async () => first.unmount())
    const root = await open(applyCast(c, mass, reg, 40, 'standard').char)
    expect(log[0].why).toEqual(['Mass Cure Wounds, from Mira'])
    await act(async () => root.unmount())
  })
  it('says when the maximum itself went up', async () => {
    const root = await open(char({ hp: { current: null, temp: 0 } })), was = compute(char(), reg).stat('hp'), now = compute(char({ level: 6 }), reg).stat('hp')
    await act(async () => update((c) => ({ ...c, level: 6 })))
    expect(log[0].why).toEqual([`Hit Point maximum ${was} → ${now}`])
    await act(async () => root.unmount())
  })
})
