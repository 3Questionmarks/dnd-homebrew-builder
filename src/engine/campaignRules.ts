import { classesOf } from './classes'
import { maxLevelOf } from './settings'
import { usedBy } from './sources'
import type { Character, CharacterSettings, Registry, RuleOption } from './types'

// A campaign's rules sit on top of a character's own while it's in the campaign, and are never written into the
// character: leave the campaign and its own rules are back. Shared rules are always
// the campaign's; the DM marks each of the others as required or not.

export interface CampaignRules { values: Partial<CharacterSettings>; required: string[] }

/** Rules made of whole settings. Each optional rule is its own, as option.<id>. `shared` as for options (RuleOption). */
const PARTS: Record<string, { name: string; shared: boolean; keys: (keyof CharacterSettings)[] }> = {
  advancement: { name: 'Advancement', shared: true, keys: ['advancement', 'maxLevel', 'xpTable'] },
  hp: { name: 'Hit point type', shared: false, keys: ['hpMode', 'hpFixed', 'hpRoll'] },
  scores: { name: 'Ability score method', shared: false, keys: ['abilityMethod', 'pointBuy', 'standardArray', 'abilityRoll'] },
  skills: { name: 'Skill abilities', shared: true, keys: ['skillAbilities'] },
  itemTimes: { name: "Items' own crafting times", shared: true, keys: ['craftTimes'] },
  equipSlots: { name: 'Equipment slots', shared: true, keys: ['equipLayout'] },
  dice: { name: 'Randomness', shared: false, keys: ['rng'] },
  currency: { name: 'Currencies', shared: true, keys: ['currencyDefs'] },
  exhaustion: { name: 'Exhaustion', shared: true, keys: ['exhaustionEdits', 'exhaustionLevels', 'exhaustionTable'] },
  calendar: { name: 'Calendar', shared: true, keys: ['calendar'] },
  homebrew: { name: 'Homebrew', shared: true, keys: ['homebrewOff'] },
  books: { name: 'Sources', shared: true, keys: ['sourcesOff', 'disabledBooks'] },
}
/** The id of the rule an option belongs to: which Exhaustion rule is used decides its levels, items' own crafting times come with the changed ones, and Custom equipment slots with the slots, so they go together. */
export const optionRule = (id: string) => (id === 'exhaustionRule' ? 'exhaustion' : id === 'itemTimes' || id === 'equipSlots' ? id : `option.${id}`)
/** The settings a rule is made of (none for a rule that's only an option). */
export const ruleKeys = (id: string) => PARTS[id]?.keys ?? []
export const ruleName = (id: string, reg: Registry) => PARTS[id]?.name ?? reg.rules.options?.find((o) => optionRule(o.id) === id)?.name ?? id.replace(/^option\./, '')

/** Options shown only under another one (its details) go wherever that one goes. */
function parentOf(id: string, reg: Registry): string {
  const seen = new Set<string>()
  for (let at = id; ;) {
    const o = reg.rules.options?.find((x) => x.id === at), up = o?.showIf && Object.keys(o.showIf)[0]
    if (!up || seen.has(up)) return at
    seen.add(at); at = up
  }
}
export const ruleOfOption = (id: string, reg: Registry) => optionRule(parentOf(id, reg))

/** How the rules page is laid out: headings, each with whole-setting rules (PARTS) and cards of options (by their `group`). */
export const RULE_GROUPS: { name: string; parts: string[]; cards: [group: string, title: string][] }[] = [
  { name: 'Sources', parts: ['books'], cards: [] },
  { name: 'Homebrew', parts: ['homebrew'], cards: [] },
  { name: 'Making a character', parts: ['scores', 'hp', 'advancement'], cards: [['multiclass', 'Multiclassing'], ['making', 'Feats']] },
  { name: 'Dice and checks', parts: ['dice', 'skills'], cards: [['rolls', 'Rolls and checks']] },
  { name: 'Combat', parts: [], cards: [['combat', 'Critical hits, temporary HP and Speed'], ['concentration', 'Concentration'], ['spells', 'Spells']] },
  { name: 'Resting, food and Exhaustion', parts: [], cards: [['resting', 'Resting'], ['food', 'Food'], ['exhaustion', 'Exhaustion']] },
  { name: 'Downtime', parts: [], cards: [['projects', 'Projects'], ['projectHelpers', 'Helpers'], ['projectCosts', 'Crafting time and materials'], ['projectTraining', 'Training'], ['projectComplications', 'Complications']] },
  { name: 'Money and carrying', parts: ['currency'], cards: [['selling', 'Buying and selling'], ['equipment', 'Equipment slots'], ['carrying', 'Carrying']] },
  { name: 'World', parts: ['calendar'], cards: [['other', 'Other rules']] },
]
const GROUPS = new Set(RULE_GROUPS.flatMap((g) => g.cards.map(([id]) => id)))
export const groupOf = (o: RuleOption) => (o.group && GROUPS.has(o.group) ? o.group : 'other')

/** A card's options, gathered by the rule they belong to, so a rule's details always sit under it. */
export function rulesIn(group: string, reg: Registry): [rule: string, options: RuleOption[]][] {
  const out = new Map<string, RuleOption[]>()
  for (const o of reg.rules.options ?? []) if (groupOf(o) === group) { const id = ruleOfOption(o.id, reg); out.set(id, [...(out.get(id) ?? []), o]) }
  return [...out]
}
/** The rules under one heading of the rules page, in its order. */
export const rulesUnder = (g: (typeof RULE_GROUPS)[number], reg: Registry) => [...new Set([...g.parts, ...g.cards.flatMap(([id]) => rulesIn(id, reg).map(([rule]) => rule))])]
/** Every rule a campaign can require. */
export const allRules = (reg: Registry) => [...new Set(RULE_GROUPS.flatMap((g) => rulesUnder(g, reg)))]
/** Always the campaign's, so every player uses the same; the DM can leave the others to the players. */
export const isShared = (id: string, reg: Registry) => PARTS[id]?.shared ?? !!reg.rules.options?.find((o) => optionRule(o.id) === id)?.shared
/** The rules a campaign sets for its players: those marked as required, and the shared ones whatever was saved. */
export const requiredRules = (marked: string[], reg: Registry) => [...new Set([...marked, ...allRules(reg).filter((id) => isShared(id, reg))])]

type Some = Partial<CharacterSettings>
/** `from`'s values for these rules, over the rest of `onto`. */
export function takeRules(onto: Some, from: Some, rules: Iterable<string>, reg: Registry): Some {
  const want = new Set(rules)
  if (!want.size) return onto
  const out: Record<string, unknown> = { ...onto }, src = from as Record<string, unknown>
  for (const id of want) for (const k of PARTS[id]?.keys ?? []) { if (src[k] === undefined) delete out[k]; else out[k] = src[k] }
  const options: Record<string, unknown> = { ...onto.options }
  for (const o of reg.rules.options ?? []) {
    if (!want.has(ruleOfOption(o.id, reg))) continue
    const v = from.options?.[o.id]
    if (v === undefined) delete options[o.id]
    else options[o.id] = v
  }
  out.options = options
  return out as Some
}

/** What about this character doesn't fit its campaign, in words. Nothing is changed or lost; the player sorts it out. */
export function mismatches(char: Character, st: CharacterSettings, reg: Registry, ownReg: Registry, cost: (score: number, pb: CharacterSettings['pointBuy']) => number): string[] {
  const c = reg.campaign
  if (!c) return []
  const out: string[] = []
  if (c.required.includes('scores')) {
    const scores = reg.rules.abilities.map((a) => char.baseScores[a.id] ?? 10)
    if (st.abilityMethod === 'pointbuy') {
      const pb = st.pointBuy, spent = scores.reduce((t, s) => t + cost(s, pb), 0)
      if (scores.some((s) => s < pb.start || s > pb.max)) out.push(`Ability scores must be between ${pb.start} and ${pb.max} before bonuses (point buy).`)
      else if (spent > pb.budget) out.push(`Ability scores cost ${spent} points, and point buy allows ${pb.budget}.`)
    }
    if (st.abilityMethod === 'standard') {
      const pool = [...st.standardArray]
      if (!scores.every((s) => { const i = pool.indexOf(s); if (i < 0) return false; pool.splice(i, 1); return true })) out.push(`Ability scores must be the standard array: ${st.standardArray.join(', ')}.`)
    }
    if (st.abilityMethod === 'rolled') {
      const pool = st.chosenArray === null ? null : st.rolledArrays[st.chosenArray]?.values.map((v) => v.total)
      if (!pool) out.push('Ability scores must be rolled on the Build tab, under Abilities.')
      else if (!scores.every((s) => { const i = pool.indexOf(s); if (i < 0) return false; pool.splice(i, 1); return true })) out.push("Ability scores don't match the array that was rolled.")
    }
  }
  if (c.required.includes('hp') && st.hpMode !== 'fixed' && char.level > 1) {
    const missing = Array.from({ length: char.level - 1 }, (_, i) => st.hpRolls[i]).filter((x) => x == null).length
    if (missing) out.push(`${missing} level${missing === 1 ? ' has' : 's have'} no hit points ${st.hpMode === 'rolled' ? 'rolled' : 'entered'} yet.`)
  }
  if (c.required.includes('advancement') && char.level > maxLevelOf(st, reg)) out.push(`Level ${char.level} is above the highest this campaign allows, ${maxLevelOf(st, reg)}.`)
  for (const u of usedBy(char, reg)) if (u.off && c.required.includes(u.homebrew ? 'homebrew' : 'books')) out.push(`${u.name} is switched off in this campaign.`)
  // things it uses that the campaign doesn't have: a book that's off, or homebrew the DM hasn't approved
  const uses: [keyof Registry & ('classes' | 'subclasses' | 'species' | 'backgrounds' | 'feats' | 'items'), string | undefined][] = [
    ...classesOf(char).flatMap((k): ['classes' | 'subclasses', string | undefined][] => [['classes', k.id], ['subclasses', k.subclassId]]), ['species', char.speciesId], ['backgrounds', char.backgroundId],
    ...char.inventory.map((e): ['items', string | undefined] => ['items', e.custom ? undefined : e.itemId]),
    ...Object.values(char.choices).flat().map((id): ['feats', string] => ['feats', id]),
  ]
  const missing = new Set<string>()
  for (const [coll, id] of uses) {
    if (!id || (reg[coll] as Record<string, unknown>)[id] || (coll === 'items' && reg.itemAlias[id])) continue
    const own = (ownReg[coll] as Record<string, { name: string; book?: string; source?: string }>)[id]
    if (own) missing.add(own.source?.startsWith('Homebrew') ? `${own.name} is homebrew the DM hasn't approved for this campaign.` : `${own.name} is from ${own.book ?? 'Core Rules'}, which this campaign doesn't use.`)
  }
  return [...out, ...missing]
}
