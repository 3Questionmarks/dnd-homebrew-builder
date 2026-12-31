import type { Registry } from '../engine/types'
import { bundled } from './Sources'

export const KIND: Record<string, string> = { class: 'Class', subclass: 'Subclass', species: 'Species', background: 'Background', feat: 'Feat', option: 'Option', item: 'Item', spell: 'Spell', creature: 'Creature', rules: 'Core rules', glossary: 'Tooltip' }
const COLL: Record<string, keyof Registry> = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats', option: 'options', item: 'items', spell: 'spells', creature: 'creatures', glossary: 'glossary' }
/** Whether a homebrew entry takes the place of something the app has. */
export const replacesCore = (e: { kind: string; key: string }) => !!COLL[e.kind] && Object.hasOwn(bundled()[COLL[e.kind]] as object, e.key.slice(e.key.indexOf(':') + 1))

/** An entry's kind, in words. An effect of your own is a rules file underneath, and is sent as one. */
export const kindName = (e: { kind: string; key: string }) => (e.key.startsWith('rules:effect-') ? 'Effect' : KIND[e.kind] ?? e.kind)
