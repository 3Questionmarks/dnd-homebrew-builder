import { DEFAULT_CURRENCIES, DEFAULT_LOOK } from '../engine/coins'
import { ARMOR_COLORS, type Computed } from '../engine/compute'
import type { CharacterSettings } from '../engine/types'
import { HISTORY_KINDS } from './changeLog'
import { DAMAGE_COLORS } from './DmgText'
import { DEFAULT_THEME, onTheme } from './theme'

interface UiColour { id: string; name: string; /** a hex colour, or the theme colour it follows (@accent2) */ color: string; hint?: string }

/** Colours with a meaning that aren't kept by another setting, by their section on the Settings page. Each is --c-<id> in the CSS. */
export const UI_COLOURS = {
  hp: [
    { id: 'hp-ok', name: 'Healthy', color: '#5cc27e', hint: 'More than half your hit points' },
    { id: 'hp-mid', name: 'Half or less', color: '#e0b84a' },
    { id: 'hp-low', name: 'A quarter or less', color: '#e0704a' },
    { id: 'hp-down', name: 'At 0', color: '#c8483b' },
    { id: 'temp', name: 'Temporary HP', color: '#5aaee8' },
    { id: 'ds-ok', name: 'Death save successes', color: '#4cb86a' },
    { id: 'ds-fail', name: 'Death save failures', color: '#c8483b' },
  ],
  conditions: [
    { id: 'cond', name: 'Conditions', color: '@accent2' },
    { id: 'eff', name: 'Effects', color: '#b07be6' },
    { id: 'resist', name: 'Resistances', color: '#4a90e2' },
    { id: 'immune', name: 'Immunities', color: '#4cb86a' },
    { id: 'vuln', name: 'Vulnerabilities', color: '#c8483b' },
  ],
  rolls: [
    { id: 'adv', name: 'Advantage', color: '#4cb86a' },
    { id: 'dis', name: 'Disadvantage', color: '#c8483b' },
    { id: 'nat20', name: 'Natural 20', color: '#5fd08f' },
    { id: 'nat1', name: 'Natural 1', color: '#ef6a5c' },
    { id: 'die-max', name: 'Highest on a die', color: '#5fd08f' },
    { id: 'die-min', name: 'Lowest on a die', color: '#ff8a7a' },
    { id: 'ic-heal', name: 'Healing', color: '#5fd08f', hint: 'Dice, totals and icons for healing' },
    { id: 'bonus', name: 'Added bonuses', color: '#6cb6ff', hint: 'Bonuses from effects, shown beside the number they add to' },
  ],
  actions: [
    { id: 'action', name: 'Action', color: '#3fb950' },
    { id: 'bonus-action', name: 'Bonus Action', color: '#f0883e' },
    { id: 'reaction', name: 'Reaction', color: '#b57edc' },
    { id: 'move', name: 'Movement', color: '#4fa3e0' },
    { id: 'slot', name: 'Spell slots', color: '#4d9dff' },
    { id: 'pact', name: 'Pact Magic slots', color: '#b266ff' },
    { id: 'extra', name: 'Extra actions', color: '#e3b341', hint: 'The outline of actions a feature gives you, such as Action Surge' },
  ],
  icons: [
    { id: 'ic-attack', name: 'Attacks', color: '#ee8a6a', hint: 'Weapons that aren\'t magic' },
    { id: 'ic-common', name: 'Common actions', color: '#5ccbbb' },
    { id: 'ic-class', name: 'Class features', color: '@accent2' },
    { id: 'ic-other', name: 'Species and feats', color: '#b797ff' },
    { id: 'ic-item', name: 'Items', color: '#d6a673', hint: 'Items that aren\'t magic' },
    { id: 'ic-check', name: 'Initiative', color: '#7cb7f0', hint: 'Other checks and saves take their ability\'s colour' },
    { id: 'sch-abjuration', name: 'Abjuration', color: '#6fa8ff' },
    { id: 'sch-conjuration', name: 'Conjuration', color: '#f2cf4a' },
    { id: 'sch-divination', name: 'Divination', color: '#8fdcec' },
    { id: 'sch-enchantment', name: 'Enchantment', color: '#f27fb2' },
    { id: 'sch-evocation', name: 'Evocation', color: '#ff7a59' },
    { id: 'sch-illusion', name: 'Illusion', color: '#b983f0' },
    { id: 'sch-necromancy', name: 'Necromancy', color: '#86c06f' },
    { id: 'sch-transmutation', name: 'Transmutation', color: '#e09a4f' },
  ],
  rarity: [
    { id: 'rar-common', name: 'Common', color: '#c9c9c9' },
    { id: 'rar-uncommon', name: 'Uncommon', color: '#1fc219' },
    { id: 'rar-rare', name: 'Rare', color: '#4990e2' },
    { id: 'rar-very-rare', name: 'Very rare', color: '#b65bf0' },
    { id: 'rar-legendary', name: 'Legendary', color: '#fea227' },
    { id: 'rar-artifact', name: 'Artifact', color: '#be8972' },
  ],
  carrying: [
    { id: 'load-ok', name: 'Light load', color: '#5fd08f' },
    { id: 'load-warn', name: 'Heavy load', color: '#e8b33a' },
    { id: 'load-over', name: 'Over the limit', color: '#c8483b' },
    { id: 'food', name: 'Food', color: '#8fc96a' },
  ],
  party: [
    { id: 'party-hp', name: 'Hit points', color: '#e0524c' },
    { id: 'party-items', name: 'Items', color: '#4cb86a' },
    { id: 'party-cond', name: 'Conditions', color: '#e3c43c' },
    { id: 'party-dm', name: 'DM', color: '#c69cff' },
    { id: 'party-party', name: 'Party', color: '#5aaee8' },
    { id: 'party-time', name: 'Time', color: '#e58f3d' },
    { id: 'party-quest', name: 'Quests', color: '#d97fc0' },
    { id: 'party-roll', name: 'Rolls', color: '#9aa3b5' },
  ],
  signs: [
    { id: 'good', name: 'Done and saved', color: '#3f9d63' },
    { id: 'good-text', name: 'Good news in text', color: '#7fe0a3' },
    { id: 'bad', name: 'Failed or not allowed', color: '#c8483b' },
    { id: 'danger', name: 'Delete buttons and errors', color: '#ff8b7f' },
    { id: 'manual', name: 'Numbers you changed', color: '#5aaee8', hint: 'Marks what you set by hand on the sheet' },
  ],
} satisfies Record<string, UiColour[]>

/** What a colour is when it hasn't been changed, on this theme. */
export const uiDefault = (c: UiColour, theme: Record<string, string>) =>
  (c.color[0] === '@' ? { ...DEFAULT_THEME, ...theme }[c.color.slice(1)] : onTheme(c.color, theme))

export function applyUiColours(over: Record<string, string>, theme: Record<string, string>, plainIcons = false) {
  const st = document.documentElement.style
  // left as the text around them
  if (plainIcons) st.setProperty('--icons-plain', 'currentcolor'); else st.removeProperty('--icons-plain')
  for (const c of Object.values(UI_COLOURS).flat()) st.setProperty(`--c-${c.id}`, over[c.id] ?? uiDefault(c, theme))
}

/** The settings with every built-in colour that hasn't been changed made readable on their theme. */
export function lookOnTheme(st: CharacterSettings): CharacterSettings {
  const fill = (defaults: Record<string, string>, over: Record<string, string>) =>
    ({ ...Object.fromEntries(Object.entries(defaults).map(([k, c]) => [k, onTheme(c, st.themeColors)])), ...over })
  const coins = (st.currencyDefs.length ? st.currencyDefs : DEFAULT_CURRENCIES).map((d) => {
    const l = st.currencyLook[d.id]
    return [d.id, { ...l, color: l?.color || onTheme(DEFAULT_LOOK[d.id]?.color ?? '#c9c9c9', st.themeColors) }]
  })
  return {
    ...st,
    damageColors: fill(DAMAGE_COLORS, st.damageColors),
    historyColors: fill({ ...Object.fromEntries(HISTORY_KINDS.map((k) => [k.id, k.color])), effectName: '#c69cff' }, st.historyColors),
    currencyLook: { ...st.currencyLook, ...Object.fromEntries(coins) },
  }
}

/** The sheet's own ability, speed and Armor Class colours, made readable the same way. */
export function paintSheet(comp: Computed, st: CharacterSettings): Computed {
  const fit = (over: Record<string, string>) => ([k, c]: [string, string]) => [k, over[k] ?? onTheme(c, st.themeColors)]
  return {
    ...comp,
    colors: Object.fromEntries(Object.entries(comp.colors).map(fit(st.abilityColors))),
    speedColors: Object.fromEntries(Object.entries(comp.speedColors).map(fit(st.speedColors))),
    acColor: st.armorColors[comp.acKind] ?? onTheme(ARMOR_COLORS[comp.acKind], st.themeColors),
  }
}
