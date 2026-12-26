import { expect, it } from 'vitest'
import { DICE_STYLES, diceLook } from '../src/engine/diceLook'
import { applyLook, diceTemplateFile, lookOf, readDiceTemplate, withPictures, type DiceTemplate } from '../src/engine/diceTemplates'
import { mergeTemplates } from '../src/engine/templates'
import { shownPictures } from '../src/online/engine'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const mine = diceLook({
  speed: 'slow', all: DICE_STYLES.at(-1)![1], own: { 6: DICE_STYLES[2][1] }, pips: true, crit: { effects: ['flames'], colour: '#ff0000' }, fumble: { effects: ['smoke'] },
  faces: { 20: [{ from: 20, to: 20, icon: 'dieDragon' }, { from: 2, to: 9, img: 'img1', orig: 'whole', crop: '0,0,1,1', number: true }], 100: [{ from: 0, to: 90, icon: 'dieSkull' }] },
})
const t: DiceTemplate = { id: 't', name: 'Mine', saved: 1, look: lookOf(mine) }, ICONS = ['dieDragon', 'dieSkull']
const pics = async (id: string) => (id === 'img1' ? PNG : undefined)
const change = async (f: (x: Record<string, never>) => void) => { const x = JSON.parse((await diceTemplateFile(t, pics)).text); f(x); return readDiceTemplate(JSON.stringify(x), ICONS) }

it('comes back from a file the same, with its pictures', async () => {
  const { text, missing } = await diceTemplateFile(t, pics), got = readDiceTemplate(text, ICONS)
  expect(missing).toBe(0); expect(got).toMatchObject({ name: 'Mine', left: 0, pictures: { p0: PNG } })
  // the uncropped picture stays here
  expect(text).not.toContain('whole')
  expect(withPictures(got.look, { p0: 'new' })).toEqual({ ...lookOf(mine), faces: { ...mine.faces, 20: [mine.faces[20]![0], { from: 2, to: 9, img: 'new', number: true }] } })
})
it('every style gets through', async () => {
  for (const [, all] of DICE_STYLES) expect(readDiceTemplate((await diceTemplateFile({ ...t, look: lookOf(diceLook({ all })) }, pics)).text, ICONS).look.all).toEqual(all)
})
it('says when a picture is missing, and leaves its faces out', async () => {
  const { text, missing } = await diceTemplateFile(t, async () => undefined)
  expect(missing).toBe(1); expect(readDiceTemplate(text, ICONS).look.faces[20]).toEqual([{ from: 20, to: 20, icon: 'dieDragon' }])
  expect(withPictures(lookOf(mine), {}).faces[20]).toHaveLength(1)
})
it('changes how dice look, not how they roll', () => {
  const d = applyLook(diceLook({ on: true, others: false, size: 'large', own: { 8: {} } }), t)
  expect(d).toMatchObject({ others: false, size: 'large', speed: 'normal', pips: true }); expect(lookOf(d)).toEqual(lookOf(mine))
})
it('refuses files that are something else', () => {
  for (const x of ['', 'hi', '[]', '{}', '{"format":"dice-template","version":1}']) expect(() => readDiceTemplate(x, ICONS)).toThrow("isn't a dice template")
  expect(() => readDiceTemplate('{"format":"rules-template","look":{}}', ICONS)).toThrow('rule template')
  expect(() => readDiceTemplate('{"format":"dice-template","version":2,"look":{}}', ICONS)).toThrow('newer version')
})
it('leaves out what makes no sense in a file', async () => {
  const got = await change((x) => {
    Object.assign(x.look, { all: { body: 'url(https://x)', finish: 'lava', ink: '#ffffff', extra: 1 }, on: false })
    Object.assign(x.look['faces' as never], { 6: [{ from: 1, to: 99, icon: 'dieSkull' }, { from: 5, to: 2, icon: 'dieSkull' }, { from: 1, to: 1, icon: 'toString' }, { from: 1, to: 1, img: '__proto__' }, { from: 2, to: 2, icon: 'dieSkull' }] })
    Object.assign(x.pictures, { img1: 'https://example.com/track.png' })
  })
  expect(got.look.all).toEqual({ ink: '#ffffff' }); expect(got.look).not.toHaveProperty('on')
  expect(got.look.faces[6]).toEqual([{ from: 2, to: 2, icon: 'dieSkull' }]); expect(got.pictures).toEqual({}); expect(got.left).toBe(5)
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', `data:image/png;base64,${'A'.repeat(700_000)}`]) expect((await change((x) => { Object.assign(x.pictures, { img1: bad }) })).pictures).toEqual({})
})
it('syncs like rule templates, with its pictures', () => {
  expect(shownPictures({ standard: null, homebrew: [], diceTemplates: [t] })).toEqual(['img1'])
  expect(mergeTemplates([t], [t], undefined)).toEqual([t]); expect(mergeTemplates([t], [t], [])).toEqual([]); expect(mergeTemplates([t], [t], [{ ...t, name: 'B', saved: 2 }])[0].name).toBe('B')
})
