import type { Registry, SpeciesNames } from './types'
import { slug } from './loader'

interface NameLists { first: string[]; last: string[] }

/** For species with no names of their own. */
const ANY: NameLists = {
  first: ['Alaric', 'Bramwen', 'Caspar', 'Davin', 'Eryndis', 'Fenna', 'Galen', 'Hesper', 'Idris', 'Jarek', 'Kestra', 'Lysandra', 'Merrik', 'Nerys', 'Oriel', 'Quillon', 'Riven', 'Sorrel', 'Tavish', 'Una', 'Veska', 'Wren', 'Yorick', 'Zinnia'],
  last: ['Ashfall', 'Brightwater', 'Cloudgazer', 'Dawnstrider', 'Emberlight', 'Farwander', 'Greywind', 'Highmoor', 'Lightfoot', 'Merrowind', 'Nightingale', 'Oakhollow', 'Quickwater', 'Rookwood', 'Stormcrest', 'Truewater', 'Vale', 'Wayfarer', 'Wildrose', 'Wintermere'],
}

const words = (v: unknown) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map((x) => String(x).trim()).filter(Boolean)

/** A species' own names, or undefined without any. Homebrew is typed by hand, so a plain list counts as first names. */
function ownNames(names: SpeciesNames | undefined): NameLists | undefined {
  if (!names) return undefined
  const lists = typeof names === 'object' && !Array.isArray(names) ? { first: words(names.first), last: words(names.last) } : { first: words(names), last: [] }
  return lists.first.length ? lists : undefined
}

/** Names that suit a species: its own, else those of a species it's named after (Wood Elf, Half-Orc), else general fantasy ones. */
export function namesFor(speciesId: string | undefined, reg: Registry): NameLists {
  const sp = speciesId ? reg.species[speciesId] : undefined
  if (!sp) return ANY
  const own = ownNames(sp.names)
  if (own) return own
  const parts = slug(sp.name).split('_')
  for (const s of Object.values(reg.species)) {
    const theirs = parts.includes(slug(s.name)) && ownNames(s.names)
    if (theirs) return theirs
  }
  return ANY
}

/** A random name for a species, never the same as `not`. Not a game roll, so the dice settings don't affect it. */
export function randomName(speciesId: string | undefined, reg: Registry, not = '', random = Math.random): string {
  const { first, last } = namesFor(speciesId, reg)
  const pick = (list: string[]) => list[Math.floor(random() * list.length)]
  const make = () => [pick(first), last.length ? pick(last) : ''].filter(Boolean).join(' ')
  let name = make()
  for (let i = 0; name === not && i < 20; i++) name = make()
  return name
}
