// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { tidyCasts } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { MOVE, readiedOf } from '../src/engine/readied'
import { applySettings, settingsOf } from '../src/engine/settings'
import { newTurn } from '../src/engine/turns'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { useActs } from '../src/ui/acts'
import { useReadied, type ReadiedNow } from '../src/ui/useReadied'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const reg = buildRegistry()
let stop = () => {}
afterEach(() => stop())

/** A sheet with the Ready action and what's readied, and buttons found on the page by their text. */
function sheet(p: Partial<Character> = {}) {
  const box = { char: { ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, turnBased: true, ...p } as Character, said: [] as string[], rolls: [] as string[], now: undefined as ReadiedNow | undefined, ready: () => {} }
  const roller = { mode: 'normal', push: (r: { label: string }) => { box.rolls.push(r.label) }, roll: () => {}, last: () => undefined } as never
  const history = { log: [], onEvent: () => {}, onRoll: () => {}, say: () => {} } as never
  const Sheet = () => {
    const props = { char: box.char, comp: compute(box.char, reg), reg, roller, onRoll: () => {}, onAct: () => {}, say: (t: string) => { box.said.push(t) }, update: (f: (c: Character) => Character) => { box.char = f(box.char) } }
    const acts = useActs(props), r = useReadied({ ...props, history })
    box.now = r.now
    box.ready = acts.common('Ready', 'action').use
    return createElement('div', null, acts.dialog, r.dialogs)
  }
  const at = document.createElement('div'); document.body.append(at)
  const root = createRoot(at), draw = () => act(() => root.render(createElement(Sheet)))
  draw()
  stop = () => { act(() => root.unmount()); at.remove() }
  const go = async (f: () => void) => { await act(async () => { f() }); draw() }
  const button = (text: string | RegExp) => [...document.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent!.trim() === text : text.test(b.textContent!)))
  const click = (text: string | RegExp) => go(() => { const b = button(text); if (!b) throw new Error(`no ${text}`); b.click() })
  const ready = async (what: string | RegExp) => { await go(() => box.ready()); await click(what); await click(/^Ready:/) }
  return { box, go, click, button, ready }
}

describe('Ready', () => {
  it('asks what to ready, and spends the action once that is picked', async () => {
    const { box, go, button, click } = sheet()
    await go(() => box.ready())
    expect(box.char.turnUsed?.action).toBeUndefined()
    expect(button('Ready')).toBeTruthy() // nothing to ready, and not itself among the choices
    expect((button('Ready') as HTMLButtonElement).disabled).toBe(true)
    await click('Dodge'); await click(/^Ready:/)
    expect(box.char.turnUsed?.action).toBe(1)
    expect(box.now).toMatchObject({ name: 'Dodge', why: '' })
  })
  it('does it with the Reaction, once', async () => {
    const { box, go, ready } = sheet()
    await ready('Dodge')
    await go(() => box.now!.use())
    expect(box.char.activeEffects).toEqual(['dodging'])
    expect(box.char.turnUsed).toMatchObject({ action: 1, reaction: 1 })
    expect(box.now).toBeUndefined()
  })
  it('works for an action with no effect, such as Search', async () => {
    const { box, go, ready } = sheet()
    await ready('Search'); await go(() => box.now!.use())
    expect(box.char.turnUsed?.reaction).toBe(1)
    expect(box.now).toBeUndefined()
  })
  it('lets you move your whole Speed', async () => {
    const { box, go, ready } = sheet({ turnUsed: { moved: 30 } })
    await ready('Move up to your Speed')
    expect(box.char.settings?.readied?.id).toBe(MOVE)
    await go(() => box.now!.use())
    expect(box.char.turnUsed).toMatchObject({ moved: 0, reaction: 1 })
    expect(box.now).toBeUndefined()
  })
  it('makes one attack, whose menu stays open for its result', async () => {
    const { box, go, ready, click, button } = sheet({ classId: 'fighter', level: 5, inventory: [{ uid: 'a', itemId: 'longsword', qty: 1, equipped: true }] })
    await ready('Longsword, one-handed')
    await go(() => box.now!.use())
    await click('Roll attack and damage')
    expect(box.rolls[0]).toMatch(/^Longsword attack/)
    expect(box.char.turnUsed).toMatchObject({ action: 1, reaction: 1 })
    expect(box.char.turnUsed?.attacksLeft ?? 0).toBe(0)
    expect(box.now).toBeUndefined()
    expect(button(/Attack roll$/)).toBeTruthy()
  })
  it('uses an item, and its menu stays closed the next time', async () => {
    const { box, go, ready, click, button } = sheet({ inventory: [{ uid: 'w', itemId: 'horn_of_blasting', qty: 1, equipped: true }] })
    await ready(/Horn of Blasting/)
    await go(() => box.now!.use())
    await click('Use')
    expect(box.char.turnUsed).toMatchObject({ action: 1, reaction: 1 })
    expect(box.now).toBeUndefined()
    await ready('Dodge')
    expect(button('Close')).toBeUndefined()
  })
  it('casts a spell at once, and holds it with Concentration until its released', async () => {
    const { box, go, ready, click } = sheet({ inventory: [{ uid: 'w', itemId: 'wand_of_magic_missiles', qty: 1, equipped: true }] })
    await ready(/Magic Missile/)
    expect(box.char.inventory[0].chargesUsed).toBe(1)
    expect(box.char.activeEffects).toEqual(['readied', 'concentrating'])
    expect(box.char.concentratingOn).toMatchObject({ name: 'Magic Missile (readied)', readied: true })
    await go(() => box.now!.use())
    await click('Cast')
    expect(box.rolls).toHaveLength(3)
    expect(box.char.inventory[0].chargesUsed).toBe(1)
    expect(box.char.turnUsed).toMatchObject({ action: 1, reaction: 1 })
    expect(box.char.activeEffects).toEqual([])
    expect(box.char.concentratingOn).toBeUndefined()
  })
  it('loses a spell with its Concentration, and the Concentration with the spell', async () => {
    const wand = { inventory: [{ uid: 'w', itemId: 'wand_of_magic_missiles', qty: 1, equipped: true }] }
    const { box, ready } = sheet(wand)
    await ready(/Magic Missile/)
    expect(readiedOf(tidyCasts({ ...box.char, activeEffects: ['readied'] }), reg)).toBeUndefined()
    const next = tidyCasts(newTurn(box.char, reg))
    expect(next.activeEffects).toEqual([])
    expect(next.concentratingOn).toBeUndefined()
  })
  it('needs a Reaction', async () => {
    const { box, go, ready } = sheet({ turnUsed: { reaction: 1 } })
    await ready('Dodge')
    expect(box.now!.why).toMatch(/no Reactions left/)
    await go(() => box.now!.use())
    expect(box.char.activeEffects).toEqual(['readied'])
  })
  it('ends when your next turn starts, or when you let it go', async () => {
    const { box, go, ready } = sheet()
    await ready('Dodge')
    expect(readiedOf(newTurn(box.char, reg), reg)).toBeUndefined()
    await go(() => box.now!.end())
    expect(box.now).toBeUndefined()
    expect(box.char.turnUsed?.action).toBe(1)
  })
  it('is kept when the settings are saved', async () => {
    const { box, ready } = sheet(), draft = settingsOf(box.char, reg)
    await ready('Dodge')
    expect(readiedOf(applySettings(box.char, draft, reg), reg)?.name).toBe('Dodge')
  })
})
