import { RUNE_DEFAULT } from './runes'
import { deathLevel, levelsFor, type ExhRule } from './exhaustion'
const exhRuleOf = (o: Record<string, unknown>): ExhRule => (['r2014', 'homebrew', 'custom'].includes(String(o.exhaustionRule)) ? o.exhaustionRule as ExhRule : 'r2024')
import { DEFAULT_CALENDAR } from './calendar'
import { takeRules } from './campaignRules'
import { bookPrefix, buildRegistry, isOff } from './loader'
import { fromBooks, isHomebrewKey, usedBy } from './sources'
import { getStandard, pick, setStandard, type SettingsKind } from './standard'
import { diceLook } from './diceLook'
import { DEFAULT_GIFTS } from './giftPrefs'
import { DEFAULT_RNG, die } from './random'
import type { Character, CharacterSettings, Registry, RolledArray, RolledValue } from './types'

/** Quick dice order: d20 first, then the rest small to large with d100 before d12. */
export const DEFAULT_QUICK_DICE = ['20', '4', '6', '8', '10', '%', '12'] as const
export const ALL_DICE = ['4', '6', '8', '10', '12', '20', '%'] as const

export function settingsOf(char: Character, reg: Registry): CharacterSettings {
  // the standard settings fill in whatever this character doesn't keep its own copy of
  const std = reg.standard ?? getStandard()
  let s: Partial<CharacterSettings> = {
    ...char.settings,
    ...(char.ownDisplay ? {} : pick(std, 'display')),
    // general rules saved before there were level rules don't mention them
    ...(char.ownRules ? {} : { maxLevel: null, xpTable: null, equipLayout: undefined, ...pick(std, 'rules') }),
  }
  if (reg.campaign) s = takeRules(s, reg.campaign.values, reg.campaign.required, reg)
  if (reg.campaign?.time) s = { ...s, calendar: reg.campaign.values.calendar, startDate: reg.campaign.time.start }
  // values for rules this registry doesn't have (their homebrew is switched off) are kept for when it does
  const options: Record<string, boolean | string | number | null> = { ...s.options }
  for (const o of reg.rules.options ?? []) {
    options[o.id] = s.options?.[o.id] !== undefined ? s.options[o.id] : o.default ?? (o.type === 'select' ? o.values?.[0]?.id ?? '' : o.type === 'number' || o.type === 'formula' ? null : false)
  }
  // Custom Exhaustion's death level comes from its levels
  options.exhLevels = deathLevel(levelsFor(exhRuleOf(options), s.options ?? {}, s.exhaustionEdits, s.exhaustionLevels, s.exhaustionTable))
  // the Long Rest's Exhaustion used to be a Custom-only setting
  if (s.options?.exhLongRest === undefined && typeof s.options?.exhPerRest === 'number' && s.options.exhaustionRule === 'custom') options.exhLongRest = s.options.exhPerRest
  const oldBooks = fromBooks(s.disabledBooks ?? [], reg)
  return {
    advancement: s.advancement ?? 'milestone',
    maxLevel: s.maxLevel ?? null,
    xpTable: s.xpTable ?? null,
    units: s.units ?? 'imperial',
    abilityColors: s.abilityColors ?? {},
    speedColors: s.speedColors ?? {},
    armorColors: s.armorColors ?? {},
    themeColors: s.themeColors ?? {},
    uiColors: s.uiColors ?? {},
    inventoryTint: s.inventoryTint,
    sheetBackground: { fit: 'cover', fixed: true, dim: 40, panelOpacity: 100, ...s.sheetBackground },
    sheetLayout: s.sheetLayout,
    gifts: { ...DEFAULT_GIFTS, ...s.gifts },
    currencyLook: s.currencyLook ?? {},
    currencyDefs: s.currencyDefs ?? [],
    historyColors: s.historyColors ?? {},
    damageColors: s.damageColors ?? {},
    rollClick: s.rollClick ?? 'roll',
    autoCrit: s.autoCrit ?? true,
    quickDice: s.quickDice ?? [...DEFAULT_QUICK_DICE],
    dice: diceLook(s.dice),
    rng: { ...DEFAULT_RNG, ...s.rng },
    skillAbilities: s.skillAbilities ?? {},
    craftTimes: s.craftTimes ?? {},
    attuning: s.attuning,
    spentAmmo: s.spentAmmo,
    equipLayout: s.equipLayout,
    splitSkills: s.splitSkills ?? false,
    liveValues: s.liveValues ?? true,
    featurePrompts: s.featurePrompts ?? true,
    durationUnits: s.durationUnits ?? 2,
    conditionLook: s.conditionLook ?? 'word',
    actionBar: s.actionBar ?? 'pinned',
    hotbar: s.hotbar ?? true,
    hotbarAsk: s.hotbarAsk ?? 'always',
    hotbarOnly: s.hotbarOnly ?? false,
    plainIcons: s.plainIcons ?? false,
    spellRunes: s.spellRunes ?? false,
    runeStyle: { ...RUNE_DEFAULT, ...s.runeStyle },
    spellsTab: s.spellsTab ?? true,
    spells: s.spells,
    hotbarSlots: s.hotbarSlots,
    readied: s.readied,
    jukebox: s.jukebox ?? true,
    xp: s.xp ?? 0,
    startingLevel: s.startingLevel ?? 1,
    levelClasses: s.levelClasses ?? [],
    classSubclass: s.classSubclass ?? {},
    hitDiceSpent: s.hitDiceSpent ?? {},
    // the 13-month calendar's last month and leap day were once spelt "Years End" and "Cycles End"
    calendar: s.calendar ? { ...s.calendar, leapDayName: s.calendar.leapDayName === 'Cycles End' ? "Cycle's End" : s.calendar.leapDayName, months: s.calendar.months.map((m) => (m.name === 'Years End' ? { ...m, name: "Year's End" } : m)) } : DEFAULT_CALENDAR,
    startDate: s.startDate ?? { year: 1, month: 0, day: 1 },
    exhaustionTable: s.exhaustionTable,
    exhaustionEdits: s.exhaustionEdits,
    // the active rule's levels (what the sheet applies)
    exhaustionLevels: levelsFor(exhRuleOf(options), s.options ?? {}, s.exhaustionEdits, s.exhaustionLevels, s.exhaustionTable),
    ...migrateHp(s),
    hpRolls: s.hpRolls ?? [],
    hpRollLog: s.hpRollLog ?? [],
    hpBonus: s.hpBonus ?? 0,
    hpAdjust: s.hpAdjust ?? [],
    hpOverride: s.hpOverride ?? null,
    abilityMethod: s.abilityMethod ?? 'manual',
    pointBuy: {
      budget: s.pointBuy?.budget ?? 27,
      start: s.pointBuy?.start ?? 8,
      max: s.pointBuy?.max ?? 15,
      steps: { ...DEFAULT_STEPS, ...s.pointBuy?.steps },
    },
    standardArray: s.standardArray ?? [15, 14, 13, 12, 10, 8],
    abilityRoll: migrateRoll(s.abilityRoll),
    rolledArrays: s.rolledArrays ?? [],
    chosenArray: s.chosenArray ?? null,
    rolledAssign: s.rolledAssign ?? {},
    options,
    homebrewOff: s.homebrewOff ?? oldBooks.filter(isHomebrewKey),
    sourcesOff: s.sourcesOff ?? oldBooks.filter((k) => !isHomebrewKey(k)),
  }
}

/** The settings as the character keeps them, without the campaign's rules over them. */
const ownSettings = (char: Character, reg: Registry) => settingsOf(char, { ...reg, campaign: undefined })
/** `next` as it should be saved: rules the campaign requires stay as the character had them. */
export const withoutCampaign = (char: Character, next: CharacterSettings, reg: Registry): CharacterSettings => {
  if (!reg.campaign) return next
  const own = ownSettings(char, reg), out = takeRules(next, own, reg.campaign.required, reg) as CharacterSettings
  return reg.campaign.time ? { ...out, calendar: own.calendar, startDate: own.startDate } : out
}
/** Change some of a character's settings, such as its XP or hit point rolls. */
export const patchSettings = (c: Character, reg: Registry, patch: Partial<CharacterSettings>): Character =>
  ({ ...c, settings: { ...ownSettings(c, reg), ...patch } })

/** Formula variables for rule options: option.<id> (bool -> 1/0, select -> index) and option.<id>.<value>. */
export function optionVar(name: string, st: CharacterSettings, reg: Registry): number | undefined {
  if (!name.startsWith('option.')) return undefined
  const [, id, value] = name.split('.')
  const def = reg.rules.options?.find((o) => o.id === id)
  if (!def) return 0
  const v = st.options[id]
  if (def.type === 'select') {
    if (value) return v === value ? 1 : 0
    return Math.max(0, def.values?.findIndex((x) => x.id === v) ?? 0)
  }
  if (def.type === 'number') return typeof v === 'number' ? v : 0
  return v ? 1 : 0
}

/** The most levels the rules can be set to. */
export const LEVEL_LIMIT = 100
type LevelRules = Pick<CharacterSettings, 'maxLevel' | 'xpTable'>
/** The highest level a character can reach. */
export const maxLevelOf = (st: LevelRules, reg: Registry) => st.maxLevel ?? reg.rules.maxLevel
/** The XP each level takes, from level 1 to the highest. Levels past the end of the table each take as much more as its last one did. */
export function xpTableOf(st: LevelRules, reg: Registry): number[] {
  const t = (st.xpTable ?? reg.rules.xpTable ?? []).slice(0, maxLevelOf(st, reg)), step = t.length > 1 ? t.at(-1)! - t.at(-2)! : 0
  if (t.length) while (t.length < maxLevelOf(st, reg)) t.push(t.at(-1)! + step)
  return t
}
export function levelForXp(xp: number, reg: Registry, st: LevelRules = { maxLevel: null, xpTable: null }) {
  const next = xpTableOf(st, reg).findIndex((need, i) => i > 0 && xp < need)
  return next < 0 ? Math.max(1, xpTableOf(st, reg).length) : next
}

/** How many levels a character's XP has earned that it hasn't taken yet. */
export const levelsWaiting = (char: Character, st: CharacterSettings, reg: Registry) =>
  (st.advancement === 'xp' ? Math.max(0, levelForXp(st.xp, reg, st) - char.level) : 0)

/** Everything that's switched off. */
const offIn = (st: CharacterSettings) => [...st.homebrewOff, ...st.sourcesOff]

const views = new WeakMap<Registry, Map<string, Registry>>()
/** The registry as this character sees it. What's switched off is only marked so, as a character may still have it; `offered` leaves it out. */
export function viewFor(reg: Registry, st: CharacterSettings): Registry {
  const required = new Set((reg.rules.books ?? []).filter((b) => b.required).map((b) => `${bookPrefix(b.name)}*`))
  const off = offIn(st).filter((k) => !required.has(k)).sort(), key = JSON.stringify(off)
  if (off.length === 0) return reg
  let made = views.get(reg)
  if (!made) views.set(reg, (made = new Map()))
  let view = made.get(key)
  if (!view) {
    if (made.size > 5) made.clear()
    made.set(key, (view = { ...reg, ...buildRegistry(reg.local, off) }))
  }
  return view
}

/** Standard 5e point-buy step costs: 9-13 cost 1 each, 14 and 15 cost 2 each. Higher scores default to 2. */
export const DEFAULT_STEPS: Record<number, number> = {
  2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1, 13: 1,
  14: 2, 15: 2, 16: 2, 17: 2, 18: 2, 19: 2, 20: 2, 21: 3, 22: 3, 23: 3, 24: 3, 25: 3,
}

/** Total point-buy cost of a score: the sum of step costs from the starting score up to it. */
export function pointCost(score: number, pb: CharacterSettings['pointBuy']) {
  let t = 0
  for (let s = pb.start + 1; s <= score; s++) t += pb.steps[s] ?? 2
  return t
}

// Old saves used hpMode values like 'max' and 'rolled_reroll1'.
function migrateHp(s: Partial<CharacterSettings>) {
  const mode = s.hpMode as string | undefined
  const hpFixed = { type: 'average' as const, value: 0, ...s.hpFixed }
  const hpRoll = { avgFloor: false, rerollBelow: 0, rerollMax: 0, ...s.hpRoll }
  if (mode === 'max') return { hpMode: 'fixed' as const, hpFixed: { ...hpFixed, type: 'max' as const }, hpRoll }
  if (mode === 'rolled_reroll1') return { hpMode: 'rolled' as const, hpFixed, hpRoll: { ...hpRoll, rerollBelow: Math.max(1, hpRoll.rerollBelow) } }
  if (mode === 'rolled_avgfloor') return { hpMode: 'rolled' as const, hpFixed, hpRoll: { ...hpRoll, avgFloor: true } }
  return { hpMode: (mode as CharacterSettings['hpMode']) ?? 'fixed', hpFixed, hpRoll }
}

/** HP gained at one level after 1st, before Con, for the character's HP settings. */
export function hpForLevel(st: CharacterSettings, hitDie: number, i: number) {
  const avg = Math.floor(hitDie / 2) + 1
  const v = st.hpRolls[i]
  if (st.hpMode === 'fixed') {
    return st.hpFixed.type === 'max' ? hitDie : st.hpFixed.type === 'number' ? st.hpFixed.value : avg
  }
  if (st.hpMode === 'rolled' && st.hpRoll.avgFloor) return Math.max(v ?? avg, avg)
  return v ?? avg
}

const d = die

/** Roll one hit die with the character's re-roll rules. Returns the kept value and every die rolled. */
export function rollHitDieLog(st: CharacterSettings, hitDie: number) {
  const below = Math.min(st.hpRoll.rerollBelow, hitDie - 1)
  const rolls = [d(hitDie)]
  while (below > 0 && rolls[rolls.length - 1] <= below && (st.hpRoll.rerollMax === 0 || rolls.length - 1 < st.hpRoll.rerollMax)) {
    rolls.push(d(hitDie))
  }
  return { value: rolls[rolls.length - 1], rolls }
}
export const rollHitDie = (st: CharacterSettings, hitDie: number) => rollHitDieLog(st, hitDie).value

// Older saves had drop + dropWhich and rerollOnce.
function migrateRoll(r?: Partial<CharacterSettings['abilityRoll']> & { drop?: number; dropWhich?: string; rerollOnce?: boolean }) {
  const old = r ?? {}
  return {
    count: old.count ?? 4,
    die: old.die ?? 6,
    dropLowest: old.dropLowest ?? (old.drop !== undefined ? (old.dropWhich === 'highest' ? 0 : old.drop) : 1),
    dropHighest: old.dropHighest ?? (old.drop !== undefined && old.dropWhich === 'highest' ? old.drop : 0),
    rerollBelow: old.rerollBelow ?? 0,
    rerollMax: old.rerollMax ?? (old.rerollOnce ? 1 : 0),
    arrays: old.arrays ?? 1,
    rollsPerArray: Math.max(6, old.rollsPerArray ?? 6),
    limitTotals: old.limitTotals ?? true,
    totalOf: old.totalOf ?? 'best',
    validMin: old.validMin ?? 70,
    validMax: old.validMax ?? 85,
  }
}

/** Roll one ability score with the character's rolling rules. Returns the total and a readable breakdown. */
/** One ability score with every die shown: each die's rolls (re-rolls after the first) and whether it was kept. */
export function rollAbilityDetail(cfg: CharacterSettings['abilityRoll']): RolledValue {
  const below = Math.min(cfg.rerollBelow, cfg.die - 1)
  const dice = Array.from({ length: Math.max(1, cfg.count) }, () => {
    const rolls = [d(cfg.die)]
    while (below > 0 && rolls.at(-1)! <= below && (cfg.rerollMax === 0 || rolls.length - 1 < cfg.rerollMax)) rolls.push(d(cfg.die))
    return { rolls, kept: true }
  })
  const order = dice.map((x, i) => ({ v: x.rolls.at(-1)!, i })).sort((a, b) => a.v - b.v)
  const low = Math.min(cfg.dropLowest, dice.length - 1)
  const high = Math.min(cfg.dropHighest, dice.length - 1 - low)
  for (const o of [...order.slice(0, low), ...order.slice(order.length - high)]) dice[o.i].kept = false
  return { total: dice.filter((x) => x.kept).reduce((a, x) => a + x.rolls.at(-1)!, 0), dice }
}

export function rollArray(cfg: CharacterSettings['abilityRoll'], abilities: number, attempt = 1): RolledArray {
  const values = Array.from({ length: Math.max(abilities, cfg.rollsPerArray) }, () => rollAbilityDetail(cfg))
  // by default only the best scores (the ones you'd actually use) count toward the valid total
  const counted = cfg.totalOf === 'all' ? values : [...values].sort((a, b) => b.total - a.total).slice(0, abilities)
  const total = counted.reduce((a, v) => a + v.total, 0)
  const valid = !cfg.limitTotals || (total >= cfg.validMin && total <= cfg.validMax)
  return { values, total, valid, attempt }
}

export function rollAbility(cfg: CharacterSettings['abilityRoll']) {
  const below = Math.min(cfg.rerollBelow, cfg.die - 1)
  const dice = Array.from({ length: Math.max(1, cfg.count) }, () => {
    let v = d(cfg.die)
    let tries = 0
    while (below > 0 && v <= below && (cfg.rerollMax === 0 || tries < cfg.rerollMax)) { v = d(cfg.die); tries++ }
    return v
  })
  const sorted = [...dice].sort((a, b) => a - b)
  // always keep at least one die
  const low = Math.min(cfg.dropLowest, dice.length - 1)
  const high = Math.min(cfg.dropHighest, dice.length - 1 - low)
  const kept = sorted.slice(low, sorted.length - high)
  return { total: kept.reduce((a, b) => a + b, 0), detail: `[${dice.join(', ')}] kept ${kept.join(' + ')}` }
}

/** What saving `next` would change or throw away, for the confirmation warning. */
export function settingsWarnings(char: Character, next: CharacterSettings, reg: Registry): string[] {
  const cur = settingsOf(char, reg)
  const w: string[] = []
  if (next.startingLevel !== cur.startingLevel && next.startingLevel !== char.level) {
    w.push(next.startingLevel < char.level
      ? `Level goes from ${char.level} down to ${next.startingLevel}. Features and choices above level ${next.startingLevel} stop applying.`
      : `Level goes from ${char.level} up to ${next.startingLevel}.`)
  }
  const rolls = cur.hpRolls.filter((x) => x != null).length
  if (rolls > 0 && (next.hpMode !== cur.hpMode || JSON.stringify(next.hpRoll) !== JSON.stringify(cur.hpRoll))) {
    w.push(`${rolls} saved hit point roll${rolls === 1 ? '' : 's'} will be cleared.`)
  }
  if (scoresReset(char, cur, next, reg)) w.push('Your ability scores will be reset for the new method.')
  const arrays = cur.rolledArrays.filter((a) => a.valid).length
  if (arrays > 0 && rollRulesChanged(cur, next)) w.push(`${arrays} rolled ability array${arrays === 1 ? '' : 's'} will be cleared.`)
  if (offIn(next).join() !== offIn(cur).join()) {
    const after = viewFor(reg, next), was = new Set(cur.homebrewOff), will = new Set(next.homebrewOff)
    const goes = (key: string) => !isOff(was, '', key) && isOff(will, '', key)
    const now = usedBy(char, viewFor(reg, cur)), off = usedBy(char, after).filter((x) => x.off)
    for (const u of now) {
      if (u.off) continue
      if (off.some((x) => x.kind === u.kind && x.id === u.id)) w.push(`${char.name || 'This character'} has ${u.name}. They keep it, marked as switched off, but it can't be chosen again.`)
      else if (goes(`${u.kind}:${u.id}`) || goes(`${u.kind}:patch-${u.id}`)) w.push(`${u.name} goes back to how it is without your homebrew.`)
    }
  }
  return w
}

function scoresReset(char: Character, cur: CharacterSettings, next: CharacterSettings, reg: Registry) {
  if (!scoreRulesChanged(cur, next)) return false // scores that already don't fit are the player's to sort out
  const scores = reg.rules.abilities.map((a) => char.baseScores[a.id] ?? 10)
  if (next.abilityMethod === 'pointbuy') {
    const pb = next.pointBuy
    const spent = scores.reduce((t, s) => t + pointCost(s, pb), 0)
    return cur.abilityMethod !== 'pointbuy' || scores.some((s) => s < pb.start || s > pb.max) || spent > pb.budget
  }
  if (next.abilityMethod === 'standard') {
    if (cur.abilityMethod !== 'standard') return true
    const pool = [...next.standardArray]
    return !scores.every((s) => { const i = pool.indexOf(s); if (i < 0) return false; pool.splice(i, 1); return true })
  }
  return false
}

/** Apply saved settings to a character, doing the resets the warnings described. */
export function applySettings(char: Character, next: CharacterSettings, reg: Registry): Character {
  const cur = settingsOf(char, reg)
  // rolls made on the Build tab since the draft was started are kept, not overwritten by the draft
  const c: Character = { ...char, settings: {
    ...next, hpRolls: cur.hpRolls, hpRollLog: cur.hpRollLog,
    levelClasses: cur.levelClasses, classSubclass: cur.classSubclass, hitDiceSpent: cur.hitDiceSpent, attuning: cur.attuning, spentAmmo: cur.spentAmmo, readied: cur.readied, spells: cur.spells,
    rolledArrays: cur.rolledArrays, chosenArray: cur.chosenArray, rolledAssign: cur.rolledAssign,
  } }
  if (next.startingLevel !== cur.startingLevel) {
    c.level = next.startingLevel
    if (next.advancement === 'xp') c.settings!.xp = xpTableOf(next, reg)[c.level - 1] ?? 0
  }
  // switching to XP starts with at least what the level takes
  if (next.advancement === 'xp' && cur.advancement !== 'xp') c.settings!.xp = Math.max(c.settings!.xp ?? 0, xpTableOf(next, reg)[c.level - 1] ?? 0)
  if (next.hpMode !== cur.hpMode || JSON.stringify(next.hpRoll) !== JSON.stringify(cur.hpRoll)) { c.settings!.hpRolls = []; c.settings!.hpRollLog = [] }
  if (rollRulesChanged(cur, next)) { c.settings!.rolledArrays = []; c.settings!.chosenArray = null; c.settings!.rolledAssign = {} }
  if (scoresReset(char, cur, next, reg)) {
    c.baseScores = Object.fromEntries(reg.rules.abilities.map((a, i) => [a.id,
      next.abilityMethod === 'pointbuy' ? next.pointBuy.start : next.standardArray[i] ?? 10]))
  }
  c.settings = withoutCampaign(char, c.settings as CharacterSettings, reg)
  return c
}

const scoreRulesChanged = (a: CharacterSettings, b: CharacterSettings) =>
  JSON.stringify([a.abilityMethod, a.pointBuy, a.standardArray]) !== JSON.stringify([b.abilityMethod, b.pointBuy, b.standardArray])

/** Rolled arrays only stay valid while the rolling rules are unchanged. */
function rollRulesChanged(cur: CharacterSettings, next: CharacterSettings) {
  return next.abilityMethod !== cur.abilityMethod || JSON.stringify(next.abilityRoll) !== JSON.stringify(cur.abilityRoll)
}

/** The standard settings, filled in with defaults (what a character without its own copy uses). */
export const standardSettings = (reg: Registry): CharacterSettings => settingsOf({ settings: {} } as Character, reg)

/**
 * First run with standard settings: they start as the active character's, and any character whose
 * settings differ keeps its own copy, so nobody's rules change.
 */
export function seedStandard(chars: Character[], active: Character | undefined, reg: Registry): Character[] {
  const norm = (c: Character) => settingsOf({ ...c, ownDisplay: true, ownRules: true }, reg)
  const seed = active ? norm(active) : standardSettings(reg)
  setStandard({ ...pick(seed, 'display'), ...pick(seed, 'rules') })
  const same = (a: CharacterSettings, kind: SettingsKind) => JSON.stringify(pick(a, kind)) === JSON.stringify(pick(seed, kind))
  return chars.map((c) => {
    const n = norm(c)
    return { ...c, ownDisplay: !same(n, 'display'), ownRules: !same(n, 'rules') }
  })
}
