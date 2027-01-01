// The homebrew editor's species: type, size, speeds and senses, the parts a background has (ability scores,
// proficiencies, languages, feats, benefits), and traits as the feat form's actions. What the form doesn't know is kept.
import { stringify } from 'yaml'
import { slug } from '../loader'
import type { Feature, Registry } from '../types'
import { emptyOrigin, featuresOf, readFeatures, type OriginForm } from './background'

export const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']
export interface SpeciesForm extends OriginForm {
  id?: string
  swap: '' | 'replaces' | 'alongside'
  of: string
  description: string
  lore: string
  creatureType: string
  /** one, or a choice: "Medium or Small" */
  sizes: string[]
  sizeNote: string
  speed: number
  /** climb, swim, fly, burrow: feet, or "speed" for equal to its Speed */
  speeds: Record<string, string>
  /** darkvision, blindsight…: feet */
  senses: Record<string, number>
  /** facts for its Details: Lifespan, Height… */
  details: [string, string][]
  first: string[]
  last: string[]
  tags: string[]
  needs: string[]
  needsBooks?: string[]
  book?: string
  page?: string
  rest: Record<string, unknown>
}

const KEYS = ['kind', 'id', 'name', 'replaces', 'alongside', 'description', 'lore', 'details', 'creatureType', 'speed', 'speeds', 'senses', 'size', 'sizeNote', 'names', 'features', 'needsHomebrew', 'needsBooks', 'book', 'page', 'tags']

export const emptySpecies = (): SpeciesForm => ({ ...emptyOrigin(), swap: '', of: '', description: '', lore: '', creatureType: 'Humanoid', sizes: ['Medium'], sizeNote: '', speed: 30,
  speeds: {}, senses: {}, details: [], first: [], last: [], tags: [], needs: [], rest: {} })

export function speciesForm(d: Record<string, unknown>): SpeciesForm {
  const f = emptySpecies()
  f.id = d.id as string | undefined
  f.name = String(d.name ?? '')
  f.swap = typeof d.replaces === 'string' ? 'replaces' : typeof d.alongside === 'string' ? 'alongside' : ''
  f.of = f.swap ? String(d[f.swap]) : ''
  f.description = String(d.description ?? '')
  f.lore = typeof d.lore === 'string' ? d.lore : ''
  f.creatureType = typeof d.creatureType === 'string' ? d.creatureType : ''
  f.sizes = typeof d.size === 'string' ? d.size.split(/\s+or\s+|,\s*/).map((x) => x.trim()).filter(Boolean) : []
  f.sizeNote = typeof d.sizeNote === 'string' ? d.sizeNote : ''
  f.speed = typeof d.speed === 'number' ? d.speed : 0
  f.speeds = Object.fromEntries(Object.entries((d.speeds as Record<string, unknown> | undefined) ?? {}).map(([k, v]) => [k, String(v)]))
  f.senses = Object.fromEntries(Object.entries((d.senses as Record<string, unknown> | undefined) ?? {}).map(([k, v]) => [k, Number(v) || 0]))
  f.details = Object.entries((d.details as Record<string, unknown> | undefined) ?? {}).map(([k, v]) => [k, String(v)])
  const n = d.names as { first?: string[]; last?: string[] } | string[] | undefined
  if (Array.isArray(n)) f.first = n.map(String)
  else if (n) { f.first = (n.first ?? []).map(String); f.last = (n.last ?? []).map(String) }
  f.tags = Array.isArray(d.tags) ? d.tags.map(String) : []
  f.needs = Array.isArray(d.needsHomebrew) ? d.needsHomebrew.map(String) : []
  if (Array.isArray(d.needsBooks)) f.needsBooks = d.needsBooks.map(String)
  f.book = d.book as string | undefined
  f.page = d.page === undefined ? undefined : String(d.page)
  f.rest = Object.fromEntries(Object.entries(d).filter(([k]) => !KEYS.includes(k)))
  // names written as one list stay one list
  if (Array.isArray(n)) f.rest.__namesList = true
  readFeatures(f, (d.features as Feature[] | undefined) ?? [])
  return f
}

/** The species the form makes, without `kind`. */
export function speciesOf(f: SpeciesForm, reg: Registry): Record<string, unknown> {
  const { __namesList: list, ...rest } = f.rest
  const speeds = Object.fromEntries(Object.entries(f.speeds).filter(([, v]) => v.trim()).map(([k, v]) => [k, /^\d+$/.test(v.trim()) ? +v.trim() : v.trim()]))
  const senses = Object.fromEntries(Object.entries(f.senses).filter(([, v]) => v > 0))
  const details = Object.fromEntries(f.details.filter(([k, v]) => k.trim() && v.trim()).map(([k, v]) => [k.trim(), v.trim()]))
  const first = f.first.map((x) => x.trim()).filter(Boolean), last = f.last.map((x) => x.trim()).filter(Boolean)
  const names = list && !last.length ? first : first.length || last.length ? { ...(first.length ? { first } : {}), ...(last.length ? { last } : {}) } : undefined
  const id = f.id && f.id !== slug(f.name) ? f.id : undefined
  return {
    ...(id ? { id } : {}), name: f.name.trim(), ...(f.swap && f.of ? { [f.swap]: f.of } : {}), ...(f.tags.length ? { tags: f.tags } : {}),
    ...(f.needs.length ? { needsHomebrew: f.needs } : {}), ...(f.needsBooks?.length ? { needsBooks: f.needsBooks } : {}),
    ...(f.description.trim() ? { description: f.description.trim() } : {}),
    ...(f.speed ? { speed: f.speed } : {}), ...(Object.keys(speeds).length ? { speeds } : {}), ...(Object.keys(senses).length ? { senses } : {}),
    ...(f.creatureType.trim() ? { creatureType: f.creatureType.trim() } : {}), ...(f.sizes.length ? { size: f.sizes.join(' or ') } : {}), ...(f.sizeNote.trim() ? { sizeNote: f.sizeNote.trim() } : {}),
    ...(Object.keys(details).length ? { details } : {}), ...(f.lore.trim() ? { lore: f.lore.endsWith('\n') ? f.lore : `${f.lore}\n` } : {}),
    ...(f.book ? { book: f.book } : {}), ...(f.page ? { page: /^\d+$/.test(f.page) ? +f.page : f.page } : {}),
    ...(names ? { names } : {}),
    ...rest,
    features: featuresOf(f, reg),
  }
}

export const speciesFile = (d: Record<string, unknown>) => `${stringify({ kind: 'species', ...d }, { lineWidth: 0 }).trim()}\n`
