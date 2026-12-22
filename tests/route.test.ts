import { expect, it } from 'vitest'
import { homebrewEntries, isHomebrew } from '../src/engine/homebrew'
import { buildRegistry } from '../src/engine/loader'
import { hrefOf, parseRoute } from '../src/route'

it('turns addresses into pages and back', () => {
  expect(parseRoute('#/')).toEqual({ page: 'home', parts: [] })
  expect(parseRoute('#/characters/abc/sheet')).toEqual({ page: 'characters', parts: ['abc', 'sheet'] })
  const key = 'feat:a/b c%'
  expect(parseRoute(hrefOf('rules', 'homebrew', key))).toEqual({ page: 'rules', parts: ['homebrew', key] })
  expect(hrefOf('campaigns', undefined)).toBe('#/campaigns')
  expect(hrefOf('home')).toBe('#/')
})

it('leaves join links and unknown addresses alone', () => {
  for (const h of ['', '#join=dragon-club', '#/join=dragon-club', '#/nowhere', '#top']) expect(parseRoute(h)).toBeNull()
})

it('tells homebrew from what links to a book', () => {
  const files = [{ name: 'mine.yaml', text: 'kind: feat\nname: Night Owl\n---\nkind: feat\nname: Big Alert\nbook: "Player\'s Handbook (2024)"' }]
  const reg = buildRegistry(files)
  expect(isHomebrew(reg.feats.night_owl, reg)).toBe(true)
  expect(isHomebrew(reg.feats.big_alert, reg)).toBe(true)
  expect(isHomebrew(reg.classes.fighter, reg)).toBe(false)
  expect(isHomebrew(reg.items['food-apple'], reg)).toBe(true)
  // nothing that comes with the app is taken for homebrew only because its book was left out
  const all = [reg.classes, reg.subclasses, reg.species, reg.backgrounds, reg.feats, reg.items, reg.glossary].flatMap((c) => Object.values(c) as { name: string; book?: string; source?: string }[])
  expect(all.filter((e) => !e.source?.startsWith('Homebrew') && isHomebrew(e, reg) && e.book !== 'Homebrew').map((e) => e.name)).toEqual([])
  expect(homebrewEntries(files).map((e) => e.key)).toEqual(['feat:night_owl', 'feat:big_alert'])
})
