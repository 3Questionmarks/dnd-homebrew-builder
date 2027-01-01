import { RuneSettings } from './spells/RuneSettings'
import { CardPictures } from './CardPictures'
import { ColorInput } from './ColorInput'
import { GiftSettings } from './Gifts'
import { HAS_ACCOUNTS } from '../online/config'
import { SoundSettings } from './SoundSettings'
import { DiceSettings } from './DiceSettings'
import { Crop, cropImage, type CropBox } from './Crop'
import { DateInputs, type GameDate } from './DateInputs'
import { fileToDataUrl, getImage, newImageId, putImage, shrinkImage } from '../engine/images'
import type { SheetBackground } from '../engine/types'
import { THEMES, THEME_KEYS, DEFAULT_THEME, contrast, onTheme } from './theme'
import { UI_COLOURS, uiDefault } from './uiColours'
import { deathLevel, EXH_MOD_NAMES, levelsFor, presetLevels, rowsFromLevels, type ExhLevel, type ExhMod, type ExhModKind, type ExhRow, type ExhRule } from '../engine/exhaustion'
import { CALENDARS, DAY_HOURS, dayLength, hoursIn, spanOfDay, sunIn, withDayHours, yearText, type Calendar } from '../engine/calendar'
import { DEFAULT_CURRENCIES, DEFAULT_LOOK } from '../engine/coins'
import { ARMOR_COLORS, ARMOR_KINDS } from '../engine/compute'
import { DAMAGE_COLORS } from './DmgText'
import { DAMAGE_TYPES } from '../engine/dice'
import { HISTORY_KINDS } from './changeLog'
import { SPEED_COLORS, SPEED_NAMES } from '../engine/compute'
import type React from 'react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ALL_DICE, DEFAULT_QUICK_DICE, LEVEL_LIMIT, applySettings, maxLevelOf, settingsOf, settingsWarnings, standardSettings, withoutCampaign, xpTableOf } from '../engine/settings'
import { pick, setStandardKind } from '../engine/standard'
import { isShared, optionRule, RULE_GROUPS, ruleKeys, ruleName, rulesIn } from '../engine/campaignRules'
import { lowLine } from '../engine/random'
import { makeUnits } from '../engine/units'
import { abilityDist, hpDist } from '../engine/distribution'
import { HoldButton } from './HoldLock'
import { LayoutCard, type LayoutSample } from './LayoutEditor'
import { ConditionLabel } from './ConditionTag'
import { Link } from './Link'
import { HomebrewCard, HomebrewMenu, SourcesCard } from './Sources'
import { DistChart } from './DistChart'
import type { Character, CharacterSettings, Registry, RuleOption } from '../engine/types'
import { CraftTimes } from './CraftTimes'
import { EquipSlots } from './EquipSlots'
import { TemplatesCard } from './Templates'
import type { TemplateHomebrew } from '../engine/templates'
import { ClockInput } from './ClockInput'
import type { TabProps } from './common'

// Only the rules this character is built with. Actual numbers (XP, HP rolls, scores) are entered on Build.
// mode 'cosmetic' and 'play' = the Settings tab's menus (applies at once); 'rules' = Build's first step (saved with a hold).
const LOOK_SAMPLE = ['poisoned', 'prone']

/** The menus of personal settings: how things look, and how rolling and gifts from other players work. Kept (and made a character's own) together. */
export const SETTINGS_PARTS = [['cosmetic', 'Display'], ['play', 'Gameplay']] as const
export type SettingsPart = (typeof SETTINGS_PARTS)[number][0]
/** The menu an address asks for. */
export const settingsPart = (at?: string): SettingsPart => (at === 'play' ? at : 'cosmetic')

export function SettingsTab({ char, update, reg, fullReg, draft, setDraft, mode, setPart, standalone, intro, required, setRequired, marks, setMarks, addHomebrew, sample }: TabProps & {
  mode: SettingsPart | 'rules'
  /** on a character's Settings tab: open another of its menus */
  setPart?: (p: SettingsPart) => void
  /** editing the standard settings themselves (the Settings page), not a character's */
  standalone?: boolean
  fullReg: Registry
  /** editing a campaign's rules: what to say at the top, and which are required */
  intro?: React.ReactNode
  required?: string[]
  setRequired?: (ids: string[]) => void
  /** which are required once the draft is saved, when a template changed that */
  marks?: string[] | null
  setMarks?: (ids: string[]) => void
  /** adds a template's homebrew to the campaign being edited */
  addHomebrew?: (entries: TemplateHomebrew[]) => Promise<void>
  /** whose sheet the layout editor shows (this character's when missing) */
  sample?: LayoutSample
  draft: CharacterSettings | null
  setDraft: (d: CharacterSettings | null) => void
}) {
  // Edits go into a draft and only apply when saved.
  const saved = settingsOf(char, reg)
  const st = draft ?? saved
  const units = makeUnits(st.units)
  const dirty = !!marks || (!!draft && JSON.stringify(draft) !== JSON.stringify(saved))
  const setS = (patch: Partial<CharacterSettings>) => setDraft({ ...st, ...patch })
  // display settings can't lose anything, so they apply straight away (and into any open rules draft)
  const setCosmetic = (patch: Partial<CharacterSettings>) => {
    if (!char.ownDisplay) setStandardKind('display', { ...saved, ...patch })
    update((c) => applySettings(c, { ...saved, ...patch }, reg))
    if (draft) setDraft({ ...draft, ...patch })
  }
  const setStart = (lv: number) => setS({ startingLevel: Math.max(1, Math.min(maxLevelOf(st, reg), lv)) })
  const warnings = dirty ? settingsWarnings(char, st, reg) : []
  const save = () => {
    const next = applySettings(char, st, reg)
    if (!char.ownRules) setStandardKind('rules', withoutCampaign(char, st, reg))
    update(() => next); setDraft(null)
  }
  const kind = mode === 'rules' ? 'rules' : 'display'
  const own = mode === 'rules' ? !!char.ownRules : !!char.ownDisplay
  const flag = mode === 'rules' ? 'ownRules' : 'ownDisplay'
  const setOwn = (v: boolean) => {
    if (v) update((c) => ({ ...c, [flag]: true, settings: { ...c.settings, ...pick(withoutCampaign(char, saved, reg), kind) } }))
    else {
      const next = applySettings(char, { ...saved, ...pick(standardSettings(reg), kind) }, reg)
      update(() => ({ ...next, [flag]: false }))
    }
    setDraft(null)
  }
  // on the standard, this character's page shows the standard values greyed out: they're edited on the Settings page
  const locked = !standalone && !own
  const gate: Gate = setRequired ? { required: required ?? [], shared: (id) => isShared(id, reg), set: setRequired } : { required: reg.campaign?.required ?? [], by: reg.campaign?.name }
  const scope = intro ?? (standalone ? (
    <section className="card scope-card">
      <h2>{{ cosmetic: 'General display settings', play: 'General gameplay settings', rules: 'General rules' }[mode]}</h2>
      <p className="muted small">Used by every character that doesn't have its own.</p>
    </section>
  ) : (
    <section className="card scope-card">
      <h2>{mode === 'rules' ? 'These rules' : 'These settings'}</h2>
      <Choice value={own ? 'own' : 'standard'} onChange={(v) => setOwn(v === 'own')} options={[
        ...(mode !== 'rules' ? [
          ['standard', 'General settings', "Uses the website's main Settings."],
          ['own', 'Custom settings', `Give ${char.name || 'this character'} their own display and gameplay settings.`],
        ] : [
          ['standard', 'General rules', "Uses the rules from the website's main Settings."],
          ['own', 'Custom rules', `Give ${char.name || 'this character'} their own rules.`],
        ]) as ['standard' | 'own', string, string][],
      ]} />
      {!own && <p className="muted small"><Link to={['settings', mode === 'cosmetic' ? undefined : mode]}>Open the main Settings →</Link></p>}
    </section>
  ))
  const pb = st.pointBuy
  const num = (v: string, min = 0) => Math.max(min, Math.floor(+v || 0))
  const cls = char.classId ? reg.classes[char.classId] : undefined
  // the homebrew switches have a page of their own; coming back returns to where it was opened
  const [sub, setSub] = useState(false), backTo = useRef(0)
  useLayoutEffect(() => { if (sub) window.scrollTo(0, 0); else if (backTo.current) window.scrollTo(0, backTo.current) }, [sub])
  const [previewDie, setPreviewDie] = useState<number | null>(null)
  const hpDie = previewDie ?? cls?.hitDie ?? 10

  const menus = setPart && <div className="seg set-parts">{SETTINGS_PARTS.map(([id, name]) => <button key={id} className={mode === id ? 'on' : ''} aria-pressed={mode === id} onClick={() => setPart(id)}>{name}</button>)}</div>

  if (mode === 'play') return (
    <div className="settings">
      {scope}
      {menus}
      <div className={locked ? 'std-locked' : undefined} inert={locked || undefined}>
        <section className="card">
          <h2>Rolling</h2>
          <Choice value={saved.rollClick} onChange={(v) => setCosmetic({ rollClick: v })} options={[
            ['roll', 'Roll straight away', 'Clicking a bonus or damage on the sheet rolls it.'],
            ['prepare', 'Set it up in the roll panel', 'Clicking puts its formula in the roll panel, to change before you roll.'],
          ]} />
          <div className="setting-row">
            <div><strong>Switch on crit after a critical hit</strong><div className="muted small">The attack's next damage roll is then a crit.</div></div>
            <button className={`switch ${saved.autoCrit ? 'on' : ''}`} aria-pressed={saved.autoCrit} onClick={() => setCosmetic({ autoCrit: !saved.autoCrit })}><span /></button>
          </div>
          <QuickDiceOrder value={saved.quickDice} onChange={(quickDice) => setCosmetic({ quickDice })} />
        </section>
        {standalone && <SoundSettings />}
        {HAS_ACCOUNTS && <section className="card">
          <h2>Music</h2>
          <div className="setting-row">
            <div><strong>Jukebox</strong><div className="muted small">Off hides it and plays no music for you, the campaign's included.</div></div>
            <button className={`switch ${saved.jukebox ? 'on' : ''}`} aria-pressed={saved.jukebox} aria-label="Jukebox" onClick={() => setCosmetic({ jukebox: !saved.jukebox })}><span /></button>
          </div>
        </section>}
        <GiftSettings value={saved.gifts} onChange={(gifts) => setCosmetic({ gifts })} />
      </div>
    </div>
  )

  if (mode === 'cosmetic') {
    const theme = saved.themeColors
    type Colours = 'abilityColors' | 'speedColors' | 'armorColors' | 'historyColors' | 'damageColors' | 'uiColors'
    /** A card of colours kept in one of the settings. */
    const colours = (title: string, key: Colours, list: ColourItem[], note?: string) =>
      <ColourCard title={title} note={note} list={list} value={saved[key]} onChange={(v) => setCosmetic({ [key]: v })} />
    const ui = (title: string, id: keyof typeof UI_COLOURS, note?: string) =>
      colours(title, 'uiColors', UI_COLOURS[id].map((c) => ({ ...c, color: uiDefault(c, theme) })), note)
    const runeCard = <RuneSettings on={saved.spellRunes} style={saved.runeStyle} onChange={setCosmetic} />
    const groups: [name: string, cards: React.ReactNode][] = [
      ['Theme', <>
        <ThemeColours value={theme} onChange={(themeColors) => setCosmetic({ themeColors })} />
        <section className="card"><h2>Background picture</h2><BackgroundPicker value={saved.sheetBackground} onChange={(sheetBackground) => setCosmetic({ sheetBackground })} /></section>
        {standalone && <section className="card"><h2>Decks of cards</h2><CardPictures reg={reg} /></section>}
      </>],
      ['Sheet', <>
        <LayoutCard value={saved.sheetLayout} onChange={(sheetLayout) => setCosmetic({ sheetLayout })} sample={sample ?? { char, reg }} settings={saved} />
        <section className="card">
          <h2>What the sheet shows</h2>
          <div className="setting-row">
            <div><strong>List multi-ability skills separately</strong><div className="muted small">E.g. Athletics (STR) and Athletics (DEX), instead of one using the highest.</div></div>
            <button className={`switch ${saved.splitSkills ? 'on' : ''}`} aria-pressed={saved.splitSkills} onClick={() => setCosmetic({ splitSkills: !saved.splitSkills })}><span /></button>
          </div>
          <div className="setting-row">
            <div><strong>Fill in your numbers in rule text</strong><div className="muted small">E.g. "3 times" instead of "the number of times shown in the Rages column". Hover one for the original wording.</div></div>
            <button className={`switch ${saved.liveValues ? 'on' : ''}`} aria-pressed={saved.liveValues} onClick={() => setCosmetic({ liveValues: !saved.liveValues })}><span /></button>
          </div>
          <div className="setting-row">
            <div><strong>Offer features when they trigger</strong><div className="muted small">E.g. Relentless Endurance when you drop to 0 HP.</div></div>
            <button className={`switch ${saved.featurePrompts ? 'on' : ''}`} aria-pressed={saved.featurePrompts} onClick={() => setCosmetic({ featurePrompts: !saved.featurePrompts })}><span /></button>
          </div>
          <div className="setting-row">
            <strong>Conditions and effects</strong>
            <div className="seg cond-look">{(['word', 'icon'] as const).map((v) => <button key={v} className={saved.conditionLook === v ? 'on' : ''} aria-label={v === 'word' ? 'Words' : 'Icons'} onClick={() => setCosmetic({ conditionLook: v })}>
              {LOOK_SAMPLE.map((id) => <span key={id} className="def-chip cond-chip"><ConditionLabel id={`c:${id}`} name={reg.glossary[`condition:${id}`]?.name ?? id} look={v} /></span>)}</button>)}</div>
          </div>
          <div className="setting-row">
            <div><strong>Durations show at most</strong><div className="muted small">1 → "2 min", 2 → "1 min 4 rd", 3 → "1 hr 2 min 4 rd".</div></div>
            <div className="seg">{[1, 2, 3].map((n) => <button key={n} className={saved.durationUnits === n ? 'on' : ''} onClick={() => setCosmetic({ durationUnits: n })}>{n} unit{n > 1 ? 's' : ''}</button>)}</div>
          </div>
          <div className="setting-row">
            <div><strong>Action tracker</strong><div className="muted small">The bar of actions, reactions and movement. Pinned keeps it on screen as you scroll.</div></div>
            <div className="seg">{([['pinned', 'Pinned'], ['inline', 'In the page'], ['hidden', 'Hidden']] as const).map(([v, l]) => <button key={v} className={saved.actionBar === v ? 'on' : ''} onClick={() => setCosmetic({ actionBar: v })}>{l}</button>)}</div>
          </div>
          <div className="setting-row">
            <div><strong>Hotbar</strong><div className="muted small">A bar over the sheet for the actions you use most.</div></div>
            <button className={`switch ${saved.hotbar ? 'on' : ''}`} aria-pressed={saved.hotbar} aria-label="Hotbar" onClick={() => setCosmetic({ hotbar: !saved.hotbar })}><span /></button>
          </div>
          {saved.hotbar && <div className="setting-row">
            <div><strong>Hotbar asks before using</strong><div className="muted small">Attacks and items always open their options first.</div></div>
            <div className="seg">{([['always', 'Everything'], ['uses', 'Limited uses'], ['never', 'Nothing']] as const).map(([v, l]) => <button key={v} className={saved.hotbarAsk === v ? 'on' : ''} onClick={() => setCosmetic({ hotbarAsk: v })}>{l}</button>)}</div>
          </div>}
          {saved.hotbar && <div className="setting-row">
            <div><strong>Hotbar instead of the Actions tab</strong><div className="muted small">Takes the Actions tab off the sheet, except on screens too small for the hotbar.</div></div>
            <button className={`switch ${saved.hotbarOnly ? 'on' : ''}`} aria-pressed={saved.hotbarOnly} aria-label="Hotbar instead of the Actions tab" onClick={() => setCosmetic({ hotbarOnly: !saved.hotbarOnly })}><span /></button>
          </div>}
          <div className="setting-row">
            <strong>Colour action icons</strong>
            <button className={`switch ${saved.plainIcons ? '' : 'on'}`} aria-pressed={!saved.plainIcons} aria-label="Colour action icons" onClick={() => setCosmetic({ plainIcons: !saved.plainIcons })}><span /></button>
          </div>
          {saved.hotbar && <div className="setting-row">
            <div><strong>Spells tab</strong><div className="muted small">Turn off to cast from the hotbar only. Always shown on small screens.</div></div>
            <button className={`switch ${saved.spellsTab ? 'on' : ''}`} aria-pressed={saved.spellsTab} aria-label="Spells tab" onClick={() => setCosmetic({ spellsTab: !saved.spellsTab })}><span /></button>
          </div>}
        </section>
        <section className="card">
          <h2>Measurement system</h2>
          <Choice value={saved.units} onChange={(v) => setCosmetic({ units: v })} options={[
            ['imperial', 'Imperial', 'Feet, pounds and gallons, as in D&D 2024. 30 ft speed.'],
            ['squares', 'Standardized', 'Generic units: 1 square = 5 ft (movement and ranges, 30 ft = 6 squares) · 1 ht = 1 ft (heights) · 1 tu = 1 mile (travel) · 1 wt = 1 lb (weight) · 1 vol = 1 gallon (volume).'],
            ['metric', 'Rough metric', 'Like Baldur’s Gate 3: 5 ft = 1.5 m, 1 lb = 0.5 kg, 1 gallon = 4 L. 30 ft speed = 9 m.'],
          ]} />
        </section>
      </>],
      ['Spell writing', runeCard],
      ['Dice', <DiceSettings value={saved.dice} theme={theme} onChange={(dice) => setCosmetic({ dice })} />],
      ['Character colours', <>
        {colours('Ability colours', 'abilityColors', reg.rules.abilities.map((a) => ({ id: a.id, name: a.name, color: onTheme(a.color ?? '#9aa0ab', theme) })))}
        {ui('Hit point colours', 'hp')}
        {colours('Armor Class colours', 'armorColors', ARMOR_KINDS.map(([id, name]) => ({ id, name, color: onTheme(ARMOR_COLORS[id], theme) })), 'The AC on the sheet takes the colour of where it comes from.')}
        {colours('Speed colours', 'speedColors', Object.keys(SPEED_COLORS).map((id) => ({ id, name: SPEED_NAMES[id], color: onTheme(SPEED_COLORS[id], theme) })))}
        {ui('Condition and defence colours', 'conditions')}
      </>],
      ['Combat and roll colours', <>
        {ui('Action tracker colours', 'actions')}
        {ui('Action icon colours', 'icons', 'Spells that deal damage take their damage type\'s colour, and magic items their rarity\'s.')}
        {ui('Roll colours', 'rolls')}
        {colours('Damage type colours', 'damageColors', DAMAGE_TYPES.map((t) => ({ id: t, name: t[0].toUpperCase() + t.slice(1), color: onTheme(DAMAGE_COLORS[t], theme) })))}
      </>],
      ['Item colours', <>
        {ui('Rarity colours', 'rarity', 'An item given its own colour keeps it.')}
        {ui('Carrying and food colours', 'carrying')}
      </>],
      ['History and message colours', <>
        {colours('History colours', 'historyColors', [...HISTORY_KINDS, { id: 'effectName', name: 'Effect names in rolls', color: '#c69cff', hint: 'Effect names (Blessed, Hasted…) wherever they appear in roll names' }].map((k) => ({ ...k, color: onTheme(k.color, theme) })))}
        {ui('Party history colours', 'party')}
        {ui('Message colours', 'signs')}
      </>],
    ]
    return (
      <div className="settings">
        {scope}
        {menus}
        <JumpTo names={groups.map(([name]) => name)} />
        <div className={locked ? 'std-locked' : undefined} inert={locked || undefined}>
          {groups.map(([name, cards], i) => (
            <div key={name} id={`set-${i}`} className="rule-group" role="group" aria-label={name}>
              <h2 className="rule-group-name">{name}</h2>
              {cards}
            </div>
          ))}
        </div>
      </div>
    )
  }

  // resets go into the draft like any other change, so nothing happens until it's saved
  const defaults = settingsOf({ settings: {}, ownRules: true, ownDisplay: true } as unknown as Character, { ...reg, campaign: undefined })
  const lockedRule = (rule: string) => !gate.set && gate.required.includes(rule)
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  /** The heading of a rule made of whole settings, with its reset. */
  const head = (title: string, rule: string, also: (keyof CharacterSettings)[] = []) => {
    const keys = [...ruleKeys(rule), ...also]
    return <ResetHead title={title} changed={!lockedRule(rule) && keys.some((k) => !same(st[k], defaults[k]))}
      onReset={() => setS(Object.fromEntries(keys.map((k) => [k, defaults[k]])))} />
  }
  const shown = (o: RuleOption) => !o.showIf || Object.entries(o.showIf).every(([k, v]) => (Array.isArray(v) ? v.includes(st.options[k] as never) : st.options[k] === v))
  /** A card of options, each rule with its details under it. */
  const card = (group: string, title: string) => {
    const rules = rulesIn(group, reg).map(([rule, all]) => [rule, all.filter(shown)] as const).filter(([, list]) => list.length)
    if (!rules.length) return null
    // everything the card can change, apart from rules the campaign has locked
    const open = rulesIn(group, reg).filter(([rule]) => !lockedRule(rule)), ids = open.flatMap(([, all]) => all.map((o) => o.id))
    const levels = open.some(([rule]) => rule === 'exhaustion')
    const slots = open.some(([rule]) => rule === 'equipSlots')
    const timed = open.some(([rule]) => rule === 'itemTimes')
    const changed = ids.some((id) => !same(st.options[id], defaults.options[id])) || (levels && Object.values(st.exhaustionEdits ?? {}).some((l) => l?.length)) || (timed && !same(st.craftTimes, defaults.craftTimes)) || (slots && !!st.equipLayout)
    const reset = () => setS({
      options: { ...st.options, ...Object.fromEntries(ids.map((id) => [id, defaults.options[id]])) },
      ...(levels && Object.fromEntries(ruleKeys('exhaustion').map((k) => [k, defaults[k]]))),
      ...(timed && { craftTimes: defaults.craftTimes }),
      ...(slots && { equipLayout: undefined }),
    })
    return (
      <section key={group} className="card">
        <ResetHead title={title} changed={changed} onReset={reset} />
        {group === 'other' && <p className="muted small">Rules added by homebrew that don't say which group they're in.</p>}
        {rules.map(([rule, list]) => {
          const main = list.find((o) => optionRule(o.id) === rule)?.id
          return (
            <RuleGate key={rule} id={rule} gate={gate} row follows={main ? undefined : ruleName(rule, reg)}>
              {list.map((o) => option(o, main))}
              {rule === 'exhaustion' && main && exhaustion()}
              {rule === 'equipSlots' && st.options.equipSlots === 'custom' && <EquipSlots layout={st.equipLayout} set={(equipLayout) => setS({ equipLayout })} />}
              {rule === 'itemTimes' && st.options.itemTimes && <CraftTimes {...{ char, reg }} options={st.options} times={st.craftTimes} set={(craftTimes) => setS({ craftTimes })} />}
            </RuleGate>
          )
        })}
      </section>
    )
  }
  const option = (o: RuleOption, main?: string) => (
      <div key={o.id} className={`setting-row ${o.id === main ? '' : 'sub-setting'}`}>
        <div>
          <strong>{o.name}</strong>
          {o.description && <div className="muted small">{o.description}</div>}
          {o.type === 'select' && <div className="muted small">{o.values?.find((x) => x.id === st.options[o.id])?.description}</div>}
        </div>
        {o.type === 'formula' ? (
          <input type="text" className="opt-formula" spellCheck={false} placeholder={o.placeholder ?? ''} value={typeof st.options[o.id] === 'string' ? (st.options[o.id] as string) : ''}
            onChange={(e) => setS({ options: { ...st.options, [o.id]: e.target.value.trim() === '' ? null : e.target.value } })} />
        ) : o.type === 'number' && o.unit === 'lb' ? (
          <span className="row tight" style={{ flexWrap: 'nowrap' }}><input type="number" step="any" className="opt-num" aria-label={o.name} placeholder={o.placeholder ?? '—'} value={typeof st.options[o.id] === 'number' ? units.weightNum(st.options[o.id] as number) : ''}
            onChange={(e) => setS({ options: { ...st.options, [o.id]: e.target.value === '' ? null : units.toLb(+e.target.value) } })} /> {units.weightUnit}</span>
        ) : o.type === 'number' ? (
          <input type="number" step="any" className="opt-num" placeholder={o.placeholder ?? '—'} value={typeof st.options[o.id] === 'number' ? (st.options[o.id] as number) : ''}
            onChange={(e) => setS({ options: { ...st.options, [o.id]: e.target.value === '' ? null : +e.target.value } })} />
        ) : o.type === 'select' ? (
          <div className="seg">
            {o.values?.map((v) => (
              <button key={v.id} title={v.description} className={st.options[o.id] === v.id ? 'on' : ''}
                onClick={() => setS({ options: { ...st.options, [o.id]: v.id } })}>{v.name}</button>
            ))}
          </div>
        ) : (
          <button className={`switch ${st.options[o.id] ? 'on' : ''}`} aria-pressed={!!st.options[o.id]}
            onClick={() => setS({ options: { ...st.options, [o.id]: !st.options[o.id] } })}>
            <span />
          </button>
        )}
      </div>
  )
  const exhaustion = () => {
    const rule = (['r2014', 'homebrew', 'custom'].includes(String(st.options.exhaustionRule)) ? st.options.exhaustionRule : 'r2024') as ExhRule
    const edited = !!st.exhaustionEdits?.[rule]?.length
    return <ExhaustionLevels opts={st.options} rule={rule} edited={edited} levels={levelsFor(rule, st.options, st.exhaustionEdits, st.exhaustionLevels, st.exhaustionTable)}
      set={(l) => setS({ exhaustionEdits: { ...st.exhaustionEdits, [rule]: l } })}
      reset={() => { const e = { ...st.exhaustionEdits }; delete e[rule]; setS({ exhaustionEdits: e }) }} />
  }

  const parts: Record<string, React.ReactNode> = {
    advancement: (
      <RuleGate id="advancement" gate={gate}>
      <section className="card">
        {head('Advancement', 'advancement')}
        <Choice value={st.advancement} onChange={(v) => setS({
          advancement: v,
          xp: v === 'xp' && st.xp === 0 ? (xpTableOf(st, reg)[char.level - 1] ?? 0) : st.xp,
        })} options={[
          ['milestone', 'Milestone', 'Your DM tells you when to level up.'],
          ['xp', 'Experience points', 'Track XP on the Build tab, and level up when you have enough.'],
        ]} />
        <LevelRules {...{ st, reg, setS }} />
      </section>
      </RuleGate>
    ),
    hp: (
      <RuleGate id="hp" gate={gate}>
      <section className="card">
        {head('Hit point type', 'hp')}
        <Choice value={st.hpMode} onChange={(v) => setS({ hpMode: v })} options={[
          ['fixed', 'Fixed', 'The same hit points every level after 1st.'],
          ['rolled', 'Rolled', 'Roll your hit die each level after 1st.'],
          ['manual', 'Manual', 'Type in the hit points gained at each level.'],
        ]} />
        {st.hpMode === 'fixed' && (
          <div className="sub-settings">
            <div className="seg">
              {([['average', 'Average'], ['max', 'Maximum'], ['number', 'Set number']] as const).map(([id, name]) => (
                <button key={id} className={st.hpFixed.type === id ? 'on' : ''} onClick={() => setS({ hpFixed: { ...st.hpFixed, type: id } })}>{name}</button>
              ))}
            </div>
            {st.hpFixed.type === 'number' && (
              <label className="inline">Hit points per level
                <input type="number" min={0} value={st.hpFixed.value} onChange={(e) => setS({ hpFixed: { ...st.hpFixed, value: num(e.target.value) } })} />
              </label>
            )}
          </div>
        )}
        {st.hpMode === 'rolled' && (
          <div className="sub-settings">
            <div className="setting-row">
              <div><strong>Average floor</strong><div className="muted small">If a roll is below the average, use the average.</div></div>
              <button className={`switch ${st.hpRoll.avgFloor ? 'on' : ''}`} aria-pressed={st.hpRoll.avgFloor}
                onClick={() => setS({ hpRoll: { ...st.hpRoll, avgFloor: !st.hpRoll.avgFloor } })}><span /></button>
            </div>
            <div className="setting-row">
              <div><strong>Re-roll low results</strong><div className="muted small">This number or lower. 0 turns it off.</div></div>
              <input type="number" min={0} value={st.hpRoll.rerollBelow} onChange={(e) => setS({ hpRoll: { ...st.hpRoll, rerollBelow: num(e.target.value) } })} />
            </div>
            {st.hpRoll.rerollBelow > 0 && (
              <div className="setting-row">
                <div><strong>Maximum re-rolls</strong><div className="muted small">How many times to re-roll a low result. 0 means keep going until it's higher.</div></div>
                <input type="number" min={0} value={st.hpRoll.rerollMax} onChange={(e) => setS({ hpRoll: { ...st.hpRoll, rerollMax: num(e.target.value) } })} />
              </div>
            )}
            <div className="row tight">
              <span className="muted small">Preview with</span>
              <div className="seg">
                {[6, 8, 10, 12].map((d) => (
                  <button key={d} className={hpDie === d ? 'on' : ''} onClick={() => setPreviewDie(d)}>d{d}</button>
                ))}
              </div>
            </div>
            <DistChart dist={hpDist(st, hpDie)} label={`Hit points per level (d${hpDie}, before Con)`} />
          </div>
        )}
        <p className="muted small mt">Level 1 always uses the maximum of your hit die.</p>
      </section>
      </RuleGate>
    ),
    scores: (
      <RuleGate id="scores" gate={gate}>
      <section className="card">
        {head('Ability score method', 'scores')}
        <Choice value={st.abilityMethod} onChange={(v) => setS({ abilityMethod: v })} options={[
          ['manual', 'Manual', 'Type in any scores.'],
          ['rolled', 'Rolled', 'Roll dice for each score.'],
          ['standard', 'Standard array', 'Assign a fixed set of scores, once each.'],
          ['pointbuy', 'Point buy', 'Spend points to raise scores.'],
        ]} />
        {st.abilityMethod === 'standard' && (
          <div className="sub-settings">
            <strong>Array values</strong>
            <div className="row wrap">
              {st.standardArray.map((v, i) => (
                <span key={i} className="array-val">
                  <input type="number" value={v} onChange={(e) => setS({ standardArray: st.standardArray.map((x, j) => j === i ? num(e.target.value, 1) : x) })} />
                  <button className="danger" onClick={() => setS({ standardArray: st.standardArray.filter((_, j) => j !== i) })}>✕</button>
                </span>
              ))}
              <button onClick={() => setS({ standardArray: [...st.standardArray, 10] })}>+ Add value</button>
              <button className="reset" disabled={same(st.standardArray, defaults.standardArray)} onClick={() => setS({ standardArray: defaults.standardArray })}>↺ Reset the array</button>
            </div>
          </div>
        )}
        {st.abilityMethod === 'rolled' && (() => {
          const rc = st.abilityRoll
          const setR = (p: Partial<typeof rc>) => setS({ abilityRoll: { ...rc, ...p } })
          return (
            <div className="sub-settings">
              <div className="row wrap roll-cfg">
                <span>Roll</span>
                <input type="number" min={1} max={20} value={rc.count} onChange={(e) => setR({ count: Math.min(20, num(e.target.value, 1)) })} />
                <span>d</span>
                <input type="number" min={2} value={rc.die} onChange={(e) => setR({ die: num(e.target.value, 2) })} />
              </div>
              <div className="setting-row">
                <div><strong>Drop lowest</strong></div>
                <input type="number" min={0} value={rc.dropLowest} onChange={(e) => setR({ dropLowest: Math.min(rc.count - 1, num(e.target.value)) })} />
              </div>
              <div className="setting-row">
                <div><strong>Drop highest</strong></div>
                <input type="number" min={0} value={rc.dropHighest} onChange={(e) => setR({ dropHighest: Math.min(Math.max(0, rc.count - 1 - rc.dropLowest), num(e.target.value)) })} />
              </div>
              <div className="setting-row">
                <div><strong>Re-roll low dice</strong><div className="muted small">This number or lower. 0 turns it off.</div></div>
                <input type="number" min={0} value={rc.rerollBelow} onChange={(e) => setR({ rerollBelow: num(e.target.value) })} />
              </div>
              {rc.rerollBelow > 0 && (
                <div className="setting-row">
                  <div><strong>Maximum re-rolls</strong><div className="muted small">Per die. 0 means keep going until it's higher.</div></div>
                  <input type="number" min={0} value={rc.rerollMax} onChange={(e) => setR({ rerollMax: num(e.target.value) })} />
                </div>
              )}
              <div className="setting-row">
                <div><strong>Arrays</strong><div className="muted small">How many you can roll and pick from.</div></div>
                <input type="number" min={1} max={10} value={rc.arrays} onChange={(e) => setR({ arrays: Math.min(10, num(e.target.value, 1)) })} />
              </div>
              <div className="setting-row">
                <div><strong>Scores per array</strong><div className="muted small">At least {reg.rules.abilities.length}. Extras are left over.</div></div>
                <input type="number" min={reg.rules.abilities.length} max={12} value={rc.rollsPerArray}
                  onChange={(e) => setR({ rollsPerArray: Math.min(12, Math.max(reg.rules.abilities.length, num(e.target.value, 6))) })} />
              </div>
              <div className="setting-row">
                <div><strong>Valid total</strong><div className="muted small">Arrays outside this are rolled again.</div></div>
                <div className="row tight">
                  <label className="inline"><input type="checkbox" checked={rc.limitTotals} onChange={(e) => setR({ limitTotals: e.target.checked })} /> Limit</label>
                  <input type="number" value={rc.validMin} disabled={!rc.limitTotals} onChange={(e) => setR({ validMin: num(e.target.value) })} />
                  <span>to</span>
                  <input type="number" value={rc.validMax} disabled={!rc.limitTotals} onChange={(e) => setR({ validMax: num(e.target.value) })} />
                </div>
              </div>
              {rc.limitTotals && rc.rollsPerArray > reg.rules.abilities.length && (
                <div className="setting-row">
                  <div><strong>Scores counted</strong><div className="muted small">Which scores add up to the total when an array has more than {reg.rules.abilities.length}.</div></div>
                  <div className="seg">
                    {([['best', `Highest ${reg.rules.abilities.length}`], ['all', 'All scores']] as const).map(([id, name]) => (
                      <button key={id} className={rc.totalOf === id ? 'on' : ''} onClick={() => setR({ totalOf: id })}>{name}</button>
                    ))}
                  </div>
                </div>
              )}
              <DistChart dist={abilityDist(rc)} label="Each ability score" />
              <button className="reset" disabled={same(rc, defaults.abilityRoll)} onClick={() => setR(defaults.abilityRoll)}>↺ Reset to 4d6 drop lowest</button>
            </div>
          )
        })()}
        {st.abilityMethod === 'pointbuy' && (
          <div className="sub-settings">
            <div className="grid3">
              <label>Total points
                <input type="number" min={0} value={pb.budget} onChange={(e) => setS({ pointBuy: { ...pb, budget: num(e.target.value) } })} />
              </label>
              <label>Starting score
                <input type="number" min={1} max={pb.max} value={pb.start} onChange={(e) => setS({ pointBuy: { ...pb, start: Math.min(pb.max, num(e.target.value, 1)) } })} />
              </label>
              <label>Highest score
                <input type="number" min={pb.start} max={30} value={pb.max} onChange={(e) => setS({ pointBuy: { ...pb, max: Math.min(30, Math.max(pb.start, num(e.target.value))) } })} />
              </label>
            </div>
            <strong className="block mt">Cost to raise a score to…</strong>
            <div className="step-costs">
              {Array.from({ length: pb.max - pb.start }, (_, i) => pb.start + 1 + i).map((score) => (
                <label key={score}>{score}
                  <input type="number" min={0} value={pb.steps[score] ?? 2}
                    onChange={(e) => setS({ pointBuy: { ...pb, steps: { ...pb.steps, [score]: num(e.target.value) } } })} />
                </label>
              ))}
            </div>
            <p className="muted small">Each box is the cost of one step, e.g. from 14 to 15.</p>
            <button className="reset" disabled={same(pb, defaults.pointBuy)} onClick={() => setS({ pointBuy: defaults.pointBuy })}>↺ Reset the point buy</button>
          </div>
        )}
      </section>
      </RuleGate>
    ),
    skills: (
      <RuleGate id="skills" gate={gate}>
      <section className="card">
        {head('Skill abilities', 'skills')}
        <p className="muted small">With more than one, the highest is used, unless you pick one on the sheet.</p>
        <table className="skill-abs">
          <tbody>
            {reg.rules.skills.map((sk) => {
              const def = [...new Set([sk.ability, ...(sk.abilities ?? [])])]
              const cur = st.skillAbilities[sk.id]?.length ? st.skillAbilities[sk.id] : def
              const changed = !!st.skillAbilities[sk.id]?.length && cur.join() !== def.join()
              const toggle = (ab: string) => {
                const next = cur.includes(ab) ? cur.filter((x) => x !== ab) : [...cur, ab]
                if (next.length === 0) return
                const ordered = reg.rules.abilities.map((a) => a.id).filter((id) => next.includes(id))
                setS({ skillAbilities: { ...st.skillAbilities, [sk.id]: ordered } })
              }
              return (
                <tr key={sk.id} className={changed ? 'changed' : ''}>
                  <td><span className="sk-name">{sk.name}</span>
                    <button className="sk-reset" style={{ visibility: changed ? 'visible' : 'hidden' }} tabIndex={changed ? 0 : -1}
                      onClick={() => { const n = { ...st.skillAbilities }; delete n[sk.id]; setS({ skillAbilities: n }) }}>reset</button></td>
                  <td>
                    <div className="seg ab-chips">
                      {reg.rules.abilities.map((a) => (
                        <button key={a.id} className={cur.includes(a.id) ? 'on' : ''} style={{ '--ab': a.color } as React.CSSProperties}
                          title={cur.includes(a.id) && cur.length === 1 ? 'A skill needs at least one ability' : undefined} onClick={() => toggle(a.id)}>{a.abbr}</button>
                      ))}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      </RuleGate>
    ),
    dice: (
      <RuleGate id="dice" gate={gate}>
      <section className="card">
        {head('Randomness', 'dice')}
        
        <Choice value={st.rng.method} onChange={(method) => setS({ rng: { ...st.rng, method } })} options={[
          ['fair', 'Fair (recommended)', "The browser's cryptographic random numbers. Every face of every die is exactly equally likely."],
          ['basic', 'Basic', "The browser's ordinary random numbers (Math.random). Plenty random for dice, but not cryptographic."],
          ['karmic', 'Karmic dice', 'Bad-luck protection, like Baldur\'s Gate 3. Fair dice, except that after a run of low rolls, each further die of that size secretly rolls extra and keeps the highest, until one comes up above the low line. Works on every die, each size keeping its own streak. This changes the odds in your favour. Rolls it helped are marked "karmic dice" in their details.'],
        ]} />
        {st.rng.method === 'karmic' && (
          <div className="karma-cfg">
            <label>Low roll: <input type="number" min={1} max={19} value={st.rng.low} onChange={(e) => setS({ rng: { ...st.rng, low: Math.min(19, Math.max(1, +e.target.value || 1)) } })} /> or lower on the d20 <span className="muted small">(scaled for other dice: {[4, 6, 8, 10, 12, 100].map((n) => `d${n} ≤${lowLine(n, st.rng.low)}`).join(', ')}; a die whose line works out below 1 isn't affected)</span></label>
            <label>Steps in after <input type="number" min={1} max={10} value={st.rng.streak} onChange={(e) => setS({ rng: { ...st.rng, streak: Math.min(10, Math.max(1, +e.target.value || 1)) } })} /> low rolls in a row</label>
            <label>Extra dice: <input type="number" min={1} max={3} value={st.rng.extra} onChange={(e) => setS({ rng: { ...st.rng, extra: Math.min(3, Math.max(1, +e.target.value || 1)) } })} /> (keeps the highest)</label>
            <p className="muted small">With these numbers, once you've rolled {st.rng.streak} d20s of {st.rng.low} or lower in a row, your d20s are rolled as the best of {st.rng.extra + 1} until one beats {st.rng.low}; other dice work the same with their own line. It applies to every roll: attacks, damage, hit dice and ability scores too. The roll panel's Stats show the fair odds, without karma.</p>
          </div>
        )}
      </section>
      </RuleGate>
    ),
    currency: (
      <RuleGate id="currency" gate={gate}>
      <section className="card">
        {head('Currencies', 'currency', ['currencyLook'])}
        <p className="muted small">"Change" coins are the ones prices are written in and change is paid in.</p>
        <table className="cur-defs">
          <thead><tr><th /><th>Id</th><th>Name</th><th>Short</th><th>Colour</th><th>Worth (cp)</th><th>Change</th><th /></tr></thead>
          <tbody>
            {(st.currencyDefs.length ? st.currencyDefs : DEFAULT_CURRENCIES).map((d, i, list) => {
              const setList = (next: typeof list) => setS({ currencyDefs: next })
              const base = DEFAULT_LOOK[d.id] ?? { name: d.id.toUpperCase(), short: d.id.toUpperCase(), color: '#c9c9c9' }
              const l = st.currencyLook[d.id] ?? {}
              const look = (patch: Partial<typeof l>) => setS({ currencyLook: { ...st.currencyLook, [d.id]: { ...l, ...patch } } })
              return (
                <tr key={i}>
                  <td><i className="coin-dot" style={{ background: l.color || base.color }} /></td>
                  <td><input className="cur-short" value={d.id} disabled={!!DEFAULT_LOOK[d.id] && i < 5 && !st.currencyDefs.length}
                    onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, id: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') } : x)))} /></td>
                  <td><input value={l.name ?? ''} placeholder={base.name} onChange={(e) => look({ name: e.target.value || undefined })} /></td>
                  <td><input className="cur-short" value={l.short ?? ''} placeholder={base.short} onChange={(e) => look({ short: e.target.value || undefined })} /></td>
                  <td><ColorInput value={l.color || base.color} onChange={(color) => look({ color })} /></td>
                  <td><input type="number" min={1} value={d.cp} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, cp: Math.max(1, Math.round(+e.target.value || 1)) } : x)))} /></td>
                  <td><button className={`switch ${(d.change ?? !(d.id === 'ep' || d.id === 'pp')) ? 'on' : ''}`} onClick={() => setList(list.map((x, j) => (j === i ? { ...x, change: !(x.change ?? !(x.id === 'ep' || x.id === 'pp')) } : x)))}><span /></button></td>
                  <td>{list.length > 1 && <button className="link danger" title="Remove this coin" onClick={() => setList(list.filter((_, j) => j !== i))}>✕</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <span className="row mt">
          <button onClick={() => { const list = st.currencyDefs.length ? st.currencyDefs : DEFAULT_CURRENCIES; let id = 'new'; for (let n = 2; list.some((x) => x.id === id); n++) id = `new${n}`; setS({ currencyDefs: [...list, { id, cp: 100, change: false }] }) }}>+ Add a coin</button>
        </span>
      </section>
      </RuleGate>
    ),
    calendar: (
      <RuleGate id="calendar" gate={gate}><CalendarCard cal={st.calendar} set={(calendar) => setS({ calendar })} head={head('Calendar', 'calendar')} /></RuleGate>
    ),
    books: (
      <RuleGate id="books" gate={gate}>
      <SourcesCard head={head('Sources', 'books')} reg={fullReg} off={st.sourcesOff} setOff={(sourcesOff) => setS({ sourcesOff })} char={standalone ? undefined : char} />
      </RuleGate>
    ),
    homebrew: (
      <RuleGate id="homebrew" gate={gate}>
      <HomebrewCard head={head('Homebrew in use', 'homebrew')} reg={fullReg} off={st.homebrewOff} setOff={(homebrewOff) => setS({ homebrewOff })} open={() => { backTo.current = window.scrollY; setSub(true) }} />
      </RuleGate>
    ),
  }

  const inMenu = sub && !locked && !lockedRule('homebrew')
  const groups = RULE_GROUPS.filter((g) => g.parts.length || g.cards.some(([id]) => rulesIn(id, reg).length))
  return (
    <div className="settings">
      {inMenu ? <HomebrewMenu head={head('Homebrew in use', 'homebrew')} reg={fullReg} off={st.homebrewOff} setOff={(homebrewOff) => setS({ homebrewOff })} char={standalone ? undefined : char} back={() => setSub(false)} /> : <>
      {!standalone && <section className="card">
        <h2>Starting level</h2>
        <p className="muted small">Saving a new value sets the character to that level.</p>
        <div className="row tight">
          <button onClick={() => setStart(st.startingLevel - 1)} disabled={st.startingLevel <= 1}>−</button>
          <span className="level-num">{st.startingLevel}</span>
          <button onClick={() => setStart(st.startingLevel + 1)} disabled={st.startingLevel >= maxLevelOf(st, reg)}>+</button>
        </div>
      </section>}
      {!standalone && !reg.campaign?.time && <StartDateCard cal={st.calendar} date={st.startDate} set={(startDate) => setS({ startDate })} />}
      {scope}
      <TemplatesCard reg={reg} st={st} required={setRequired && required} locked={gate.set ? [] : gate.required} addToCampaign={addHomebrew} getsOwn={locked ? char.name || 'This character' : undefined}
        apply={(next, req) => { if (locked) setOwn(true); setDraft(next); if (req) setMarks?.(req) }} />
      <JumpTo names={groups.map((g) => g.name)} />
      <div className={locked ? 'std-locked' : undefined} inert={locked || undefined}>
        {groups.map((g, i) => (
          <div key={g.name} id={`set-${i}`} className="rule-group" role="group" aria-label={g.name}>
            <h2 className="rule-group-name">{g.name}</h2>
            {g.parts.map((id) => <Fragment key={id}>{parts[id]}</Fragment>)}
            {g.cards.map(([id, title]) => card(id, title))}
          </div>
        ))}
      </div>
      </>}
      {dirty && (
        <div className="save-bar">
          <div className="save-msg">
            <strong>Unsaved changes</strong>
            {warnings.length > 0
              ? <ul className="save-warn">{warnings.map((w) => <li key={w}>⚠ {w}</li>)}</ul>
              : <span className="muted small">Nothing will be lost.</span>}
          </div>
          <HoldButton className="discard" onHold={() => setDraft(null)}>Hold to reset</HoldButton>
          <HoldButton className="save" onHold={save}>Hold to save</HoldButton>
        </div>
      )}
    </div>
  )
}

interface Gate { required: string[]; /** the campaign that requires them */ by?: string; /** the DM choosing which are required, apart from the shared ones */ shared?: (id: string) => boolean; set?: (ids: string[]) => void }
/** A rule a campaign can require: locked with the campaign's name for its players, with a labelled lock for its DM. */
function RuleGate({ id, gate, row, follows, children }: { id: string; gate: Gate; row?: boolean; /** these are details of a rule in another card, which has the lock */ follows?: string; children: React.ReactNode }) {
  const on = gate.required.includes(id)
  if (!gate.set && !on) return children
  return (
    <div className={`rule-gate ${row ? 'row-gate' : ''} ${on ? 'on' : ''} ${gate.set ? 'choosing' : ''}`}>
      <div className="rule-tag">
        {follows ? <span>Goes with the {follows} rule</span>
          : gate.set && gate.shared?.(id) ? <span>🔒 Same for everyone</span>
          : gate.set ? <button type="button" className="req" aria-pressed={on} title={on ? 'Every player uses this rule as set here. Press to let players choose.' : 'Each player uses their own rule. Press to require this one.'}
            onClick={() => gate.set!(on ? gate.required.filter((x) => x !== id) : [...gate.required, id])}>{on ? '🔒 Required for players' : '🔓 Players choose their own'}</button>
          : <span>🔒 Set by {gate.by}</span>}
      </div>
      <div inert={(!gate.set && on) || undefined}>{children}</div>
    </div>
  )
}

function Choice<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: [T, string, string][]
}) {
  return (
    <div className="opt-grid">
      {options.map(([id, name, desc]) => (
        <button key={id} className={`opt-card ${value === id ? 'on' : ''}`} onClick={() => onChange(id)}>
          <span className="opt-head"><strong>{name}</strong><span className="opt-tick" /></span>
          <span className="opt-desc">{desc}</span>
        </button>
      ))}
    </div>
  )
}

/** Order (and show / hide) the quick-roll dice. */
function QuickDiceOrder({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const hidden = ALL_DICE.filter((d) => !value.includes(d))
  const move = (i: number, by: number) => {
    const next = [...value]; const j = i + by
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const name = (d: string) => `d${d === '%' ? '100' : d}`
  const isDefault = value.join() === DEFAULT_QUICK_DICE.join()
  return (
    <div className="setting-row qd-order">
      <div>
        <strong>Quick dice</strong>
        <ol className="qd-order-list">
          {value.map((d, i) => (
            <li key={d}>
              <button type="button" className="linkish" aria-label={`Move ${name(d)} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>◀</button>
              <button type="button" className="linkish" aria-label={`Move ${name(d)} later`} disabled={i === value.length - 1} onClick={() => move(i, 1)}>▶</button>
              <b>{name(d)}</b>
              <button type="button" className="linkish" aria-label={`Hide ${name(d)}`} onClick={() => onChange(value.filter((x) => x !== d))}>×</button>
            </li>
          ))}
        </ol>
        {hidden.length > 0 && <div className="row tight mt"><span className="muted small">Hidden:</span>{hidden.map((d) => <button key={d} type="button" className="small" onClick={() => onChange([...value, d])}>+ {name(d)}</button>)}</div>}
        {!isDefault && <button className="reset mt" onClick={() => onChange([...DEFAULT_QUICK_DICE])}>↺ Reset the order</button>}
      </div>
    </div>
  )
}

const PRESET_NAMES: [Calendar['preset'], string][] = [['gregorian', 'Gregorian'], ['tamriel', 'Tamriel'], ['tamriel13', 'Tamriel, 13 months'], ['custom', 'Custom']]

/** Rules → Calendar: months, weekdays, leap years, eras. */
const DIS_CHOICES: [string, string][] = [['d20', 'All D20 Tests'], ['check', 'Ability checks'], ['attack', 'Attack rolls'], ['save', 'Saving throws'],
  ...(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).flatMap((a) => [[`check.${a}`, `${a.toUpperCase()} checks`], [`save.${a}`, `${a.toUpperCase()} saves`]] as [string, string][])]

/** Custom Exhaustion: levels you add, each with the modifiers it adds; every earlier level still applies. */
function ExhaustionLevels({ opts, rule, edited, levels, set, reset }: { opts: Record<string, unknown>; rule: ExhRule; edited: boolean; levels: ExhLevel[]; set: (l: ExhLevel[]) => void; reset: () => void }) {
  const totals = rowsFromLevels(levels)
  const death = deathLevel(levels)
  const chL = (i: number, mods: ExhMod[]) => set(levels.map((l, j) => (j === i ? { mods } : l)))
  const n = (v: string) => Math.floor(+v || 0)
  const sumText = (r?: ExhRow) => !r ? '' : [r.d20 && `−${r.d20} D20`, r.speedFt && `−${r.speedFt} ft`, r.speed >= 100 ? 'Speed 0' : r.speed && `Speed −${r.speed}%`, r.hp && `max HP −${r.hp}%`, r.dis.length && `Disadvantage: ${r.dis.map((d) => DIS_CHOICES.find(([k]) => k === d)?.[1] ?? d).join(', ')}`].filter(Boolean).join(' · ') || 'nothing yet'
  return (
    <div className="exh-card">
      <h3>Exhaustion levels <small className="muted">{({ r2024: '2024 rules', r2014: '2014 rules', homebrew: 'Homebrew', custom: 'Custom' } as const)[rule]}{edited && rule !== 'custom' ? ' · edited' : ''}</small>
        {edited && rule !== 'custom' && <button className="reset" onClick={reset}>↺ Back to the rule as written</button>}</h3>
      <p className="muted small">Levels add up. {death <= levels.length ? `Level ${death} is death.` : `With no Death level, level ${death} is death.`}</p>
      {rule === 'custom' && <div className="seg">
        {([['r2024', '2024'], ['r2014', '2014'], ['homebrew', 'Homebrew']] as const).map(([id, l]) => <button key={id} onClick={() => set(presetLevels(id, opts))}>Start from {l}</button>)}
      </div>}
      <ol className="exh-levels">
        {levels.map((l, i) => (
          <li key={i} className={i + 1 >= death && i + 1 !== death ? 'muted' : ''}>
            <div className="exh-lv-head"><b>Level {i + 1}</b>
              <span className="muted small">{l.mods.some((m) => m.kind === 'death') ? 'You die' : `In total: ${sumText(totals[i])}`}</span>
              <button className="linkish small danger" onClick={() => set(levels.filter((_, j) => j !== i))}>Remove level</button></div>
            <div className="exh-mods">
              {l.mods.map((m, k) => {
                const ch = (p: Partial<ExhMod>) => chL(i, l.mods.map((x, y) => (y === k ? { ...x, ...p } : x)))
                return <span key={k} className="exh-mod">
                  <span>{EXH_MOD_NAMES[m.kind]}</span>
                  {(m.kind === 'd20' || m.kind === 'speedFt' || m.kind === 'speedPct' || m.kind === 'hpPct') && <input type="number" value={m.value ?? 0} onChange={(e) => ch({ value: n(e.target.value) })} />}
                  {m.kind === 'dis' && <select value={m.target ?? ''} onChange={(e) => ch({ target: e.target.value })}>{DIS_CHOICES.map(([k2, lbl]) => <option key={k2} value={k2}>{lbl}</option>)}</select>}
                  <button className="linkish" title="Remove" onClick={() => chL(i, l.mods.filter((_, y) => y !== k))}>×</button>
                </span>
              })}
              <select value="" onChange={(e) => { const kind = e.target.value as ExhModKind; if (kind) chL(i, [...l.mods, kind === 'dis' ? { kind, target: 'd20' } : kind === 'noMove' || kind === 'death' ? { kind } : { kind, value: kind === 'd20' ? 1 : kind === 'speedFt' ? 5 : 10 }]) }}>
                <option value="">+ add a modifier</option>{(Object.keys(EXH_MOD_NAMES) as ExhModKind[]).map((k) => <option key={k} value={k}>{EXH_MOD_NAMES[k]}</option>)}
              </select>
            </div>
          </li>
        ))}
      </ol>
      <button onClick={() => set([...levels, { mods: [] }])}>+ Add level</button>
    </div>
  )
}

/** Typed in full before it counts, as every dawn and dusk moves with it. */
function DayHours({ hours, set }: { hours: number; set: (h: number) => void }) {
  const [v, setV] = useState(String(hours)), n = Math.round(+v)
  const done = () => { if (!+v) { setV(String(hours)); return } const h = Math.min(DAY_HOURS[1], Math.max(DAY_HOURS[0], n)); setV(String(h)); if (h !== hours) set(h) }
  return <input type="number" min={DAY_HOURS[0]} max={DAY_HOURS[1]} value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done() }} />
}
/** When it's light in these months: empty where they differ. */
function Sun({ cal, months, name = 'every month', set }: { cal: Calendar; months: number[]; name?: string; set: (m: Calendar['months']) => void }) {
  const suns = months.map((i) => sunIn(cal, i)), one = (k: 'dawn' | 'dusk') => (suns.every((s) => s[k] === suns[0][k]) ? suns[0][k] : null), dawn = one('dawn'), dusk = one('dusk')
  // the sun can't go down before it comes up, so whichever wasn't typed gives way
  const put = (k: 'dawn' | 'dusk', sec: number) => set(cal.months.map((m, i) => {
    if (!months.includes(i)) return m
    const at = { ...sunIn(cal, i), [k]: sec }, both = k === 'dawn' ? { dawn: sec, dusk: Math.max(sec, at.dusk) } : { dawn: Math.min(sec, at.dawn), dusk: sec }
    return { ...m, dawn: Math.round(both.dawn / 60), dusk: Math.round(both.dusk / 60) }
  }))
  const box = (k: 'dawn' | 'dusk', v: number | null) => <td><ClockInput late label={`${k === 'dawn' ? 'Dawn' : 'Dusk'} in ${name}`} value={v} len={dayLength(cal)} set={(sec) => put(k, sec)} /></td>
  return <>{box('dawn', dawn)}{box('dusk', dusk)}<td className="muted small">{dawn !== null && dusk !== null && spanOfDay(dusk - dawn)}</td></>
}

function CalendarCard({ cal, set, head }: { cal: Calendar; set: (c: Calendar) => void; head: React.ReactNode }) {
  const ch = (patch: Partial<Calendar>) => set({ ...cal, ...patch })
  const total = cal.months.reduce((n, m) => n + m.days, 0)
  return (
    <section className="card cal-card">
      {head}
      <div className="seg">{PRESET_NAMES.map(([id, name]) => <button key={id} className={cal.preset === id ? 'on' : ''} onClick={() => set(id === 'custom' ? { ...cal, preset: 'custom' } : { ...CALENDARS[id], ...(cal.dayHours ? { dayHours: cal.dayHours } : {}) })}>{name}</button>)}</div>
      <h4>Months <small className="muted">{cal.months.length} months, {total} days{cal.leap !== 'none' ? ` (${total + 1} in a leap year)` : ''}</small></h4>
      <div className="cal-row"><label className="inline">Hours in a day <DayHours key={hoursIn(cal)} hours={hoursIn(cal)} set={(h) => set(withDayHours(cal, h))} /></label></div>
      <div className="cal-months-wrap"><table className="cal-months"><thead><tr><th /><th>Month</th><th>Days</th><th>Dawn</th><th>Dusk</th><th>Daylight</th><th /></tr></thead><tbody>
        {cal.months.length > 1 && <tr><td /><td colSpan={2} className="muted small">Every month</td><Sun cal={cal} months={cal.months.map((_, i) => i)} set={(months) => ch({ months })} /><td /></tr>}
        {cal.months.map((m, i) => (
          <tr key={i}>
            <td className="muted small">{i + 1}</td>
            <td><input value={m.name} onChange={(e) => ch({ months: cal.months.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /></td>
            <td><input type="number" min={1} value={m.days} onChange={(e) => ch({ months: cal.months.map((x, j) => (j === i ? { ...x, days: Math.max(1, Math.round(+e.target.value || 1)) } : x)) })} /></td>
            <Sun cal={cal} months={[i]} name={m.name} set={(months) => ch({ months })} />
            <td>{cal.months.length > 1 && <button className="link danger" onClick={() => ch({ months: cal.months.filter((_, j) => j !== i), leapMonth: cal.leapMonth === i ? -1 : cal.leapMonth > i ? cal.leapMonth - 1 : cal.leapMonth })}>✕</button>}</td>
          </tr>
        ))}
      </tbody></table></div>
      <button className="link" onClick={() => ch({ months: [...cal.months, { name: `Month ${cal.months.length + 1}`, days: 30 }] })}>+ Add a month</button>
      <h4>Weekdays</h4>
      <input className="cal-wide" value={cal.weekdays.join(', ')} onChange={(e) => ch({ weekdays: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} placeholder="Comma-separated, first day of the week first" />
      <h4>Leap years</h4>
      <div className="cal-row">
        <select value={cal.leap} onChange={(e) => ch({ leap: e.target.value as Calendar['leap'] })}>
          <option value="every">Every few years</option><option value="gregorian">Gregorian (every 4, not centuries unless ÷400)</option><option value="none">None</option>
        </select>
        {cal.leap === 'every' && <>every <input type="number" min={1} value={cal.leapEvery} onChange={(e) => ch({ leapEvery: Math.max(1, Math.round(+e.target.value || 1)) })} /> years, counting from year <input type="number" value={cal.leapOffset} onChange={(e) => ch({ leapOffset: Math.round(+e.target.value || 0) })} /> <span className="muted small">(both ways, so before year 0 too)</span></>}
      </div>
      {cal.leap !== 'none' && <div className="cal-row">
        The extra day
        <select value={cal.leapMonth} onChange={(e) => ch({ leapMonth: +e.target.value })}>
          {cal.months.map((m, i) => <option key={i} value={i}>goes on the end of {m.name}</option>)}
          <option value={-1}>is a day of its own, after the last month (no weekday)</option>
        </select>
        {cal.leapMonth < 0 && <input value={cal.leapDayName} placeholder="Its name" onChange={(e) => ch({ leapDayName: e.target.value })} />}
      </div>}
      <h4>Eras</h4>
      <div className="cal-row">
        Years after 0 <input className="cur-short" value={cal.eraAfter} placeholder="CE" onChange={(e) => ch({ eraAfter: e.target.value })} />
        year 0 and before <input className="cur-short" value={cal.eraBefore} placeholder="BCE" onChange={(e) => ch({ eraBefore: e.target.value })} />
        <span className="muted small">Leave both empty to count years plainly, with negative years before 0. With eras, year 0 is 1 {cal.eraBefore || 'BCE'}.</span>
      </div>
    </section>
  )
}

/** The date the character's adventure starts: the timeline counts days from it. */
function StartDateCard({ cal, date, set }: { cal: Calendar; date: GameDate; set: (d: GameDate) => void }) {
  return (
    <section className="card">
      <h2>Start date</h2>
      <p className="muted small">The day this character's adventure begins: day 1 on the timeline. Now: {yearText(cal, date.year)}.</p>
      <DateInputs cal={cal} date={date} set={set} />
    </section>
  )
}

/** Buttons that scroll to each section (set-0, set-1…) of a settings page. */
function JumpTo({ names }: { names: string[] }) {
  return (
    <nav className="set-jump" aria-label="Sections">
      <span className="muted small">Jump to</span>
      {names.map((name, i) => <button key={name} type="button" className="small" onClick={() => document.getElementById(`set-${i}`)?.scrollIntoView({ behavior: 'smooth' })}>{name}</button>)}
    </nav>
  )
}

/** A card's heading, with a quiet reset for just that card. It's greyed out while there's nothing to reset. */
function ResetHead({ title, changed, onReset }: { title: string; changed: boolean; onReset: () => void }) {
  return (
    <div className="reset-head">
      <h2>{title}</h2>
      <button type="button" className="reset" disabled={!changed} aria-label={`Reset ${title.toLowerCase()}`} title={changed ? 'Put these back to the defaults' : 'These are the defaults'} onClick={onReset}>↺ Reset</button>
    </div>
  )
}

interface ColourItem { id: string; name: string; color: string; hint?: string }
/** Colours that can each be changed, or all put back. `value` holds only the changed ones. */
function ColourCard({ title, note, list, value, onChange }: { title: string; note?: string; list: ColourItem[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  return (
    <section className="card">
      <ResetHead title={title} changed={list.some((c) => value[c.id])} onReset={() => onChange(Object.fromEntries(Object.entries(value).filter(([k]) => !list.some((c) => c.id === k))))} />
      {note && <p className="muted small">{note}</p>}
      <div className="color-grid">
        {list.map((c) => {
          const color = value[c.id] ?? c.color
          return (
            <label key={c.id} className="color-pick" style={{ '--ab': color } as React.CSSProperties} title={c.hint}>
              <ColorInput value={color} onChange={(color) => onChange({ ...value, [c.id]: color })} />
              <span>{c.name}</span>
            </label>
          )
        })}
      </div>
    </section>
  )
}

function ThemeColours({ value, onChange }: { value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const cur = { ...DEFAULT_THEME, ...value }
  const pairs: [string, string, string][] = [['text', 'bg', 'Text on the background'], ['text', 'panel', 'Text on panels'], ['text', 'panel2', 'Text on buttons'], ['muted', 'panel', 'Faint text on panels']]
  const bad = pairs.filter(([a, b]) => contrast(cur[a], cur[b]) < (a === 'muted' ? 3 : 4.5))
  return (
    <section className="card">
      <ResetHead title="Theme colours" changed={THEME_KEYS.some(([k]) => cur[k].toLowerCase() !== DEFAULT_THEME[k])} onReset={() => onChange({})} />
      <p className="muted small">Rarity, damage type and similar colours are set below, and stay as they are when you change theme.</p>
      {THEMES.map(([group, themes]) => (
        <div key={group} role="group" aria-label={`${group} themes`}>
          <div className="theme-group">{group}</div>
          <div className="row wrap tight">
            {themes.map(([name, t]) => {
              const on = THEME_KEYS.every(([k]) => cur[k].toLowerCase() === t[k].toLowerCase())
              return <button key={name} className={`theme-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(name === 'Default' ? {} : { ...t })}
                style={{ background: t.panel, color: t.text, borderColor: on ? t.accent : t.line }}>
                <span className="theme-dot" style={{ background: t.accent }} /><span className="theme-dot" style={{ background: t.accent2 }} />{name}
              </button>
            })}
          </div>
        </div>
      ))}
      <div className="color-grid mt">
        {THEME_KEYS.map(([k, name]) => (
          <label key={k} className="color-pick theme-pick" style={{ '--ab': cur[k] } as React.CSSProperties}>
            <ColorInput value={cur[k]} onChange={(color) => onChange({ ...cur, [k]: color })} />
            <span>{name}</span>
          </label>
        ))}
      </div>
      {bad.length > 0 && <p className="theme-warn small mt">Hard to read: {bad.map(([a, b, n]) => `${n} (contrast ${contrast(cur[a], cur[b]).toFixed(1)}:1)`).join(', ')}. Aim for 4.5:1 or more.</p>}
    </section>
  )
}

function BackgroundPicker({ value: b, onChange }: { value: SheetBackground; onChange: (b: SheetBackground) => void }) {
  const [crop, setCrop] = useState<{ src: string; whole: boolean; start?: CropBox } | null>(null)
  const [thumb, setThumb] = useState<string>()
  useEffect(() => { let on = true; if (b.img) getImage(b.img).then((u) => on && setThumb(u)); else setThumb(undefined); return () => { on = false } }, [b.img])
  const set = (p: Partial<SheetBackground>) => onChange({ ...b, ...p })
  const choose = async (f?: File) => {
    if (!f) return
    const url = await shrinkImage(await fileToDataUrl(f), 2400), id = newImageId()
    await putImage(id, url); set({ img: id, orig: undefined, crop: undefined })
  }
  const openCrop = async () => {
    // the uncropped original stays on the computer it was added on: without it, crop what there is
    const full = b.orig ? await getImage(b.orig) : undefined, src = full ?? thumb
    if (!src) return
    const c = full ? b.crop?.split(',').map(Number) : undefined
    setCrop({ src, whole: !!full, start: c?.length === 4 ? { x: c[0], y: c[1], w: c[2], h: c[3] } : undefined })
  }
  const apply = async (box: CropBox) => {
    if (!crop) return
    let orig = b.orig && (await getImage(b.orig)) ? b.orig : undefined
    if (!orig) { orig = newImageId(); await putImage(orig, crop.src) }
    const id = newImageId(); await putImage(id, await cropImage(crop.src, box))
    set({ img: id, orig, crop: [box.x, box.y, box.w, box.h].map((v) => v.toFixed(4)).join(',') }); setCrop(null)
  }
  const slider = (label: string, k: 'dim' | 'panelOpacity', min: number, max: number) => (
    <label className="bg-slider"><span>{label}</span>
      <span className="img-size"><input type="range" min={min} max={max} value={b[k]} style={{ '--f': (b[k] - min) / (max - min) } as React.CSSProperties} onChange={(e) => set({ [k]: +e.target.value })} />
        <input type="number" min={min} max={max} value={b[k]} onChange={(e) => set({ [k]: Math.max(min, Math.min(max, +e.target.value)) })} /><span>%</span></span>
    </label>
  )
  return (
    <div className="bg-pick">
      <div className="row wrap" style={{ alignItems: 'center' }}>
        <div className="bg-thumb">{thumb ? <img src={thumb} alt="" /> : <span className="muted small">None</span>}</div>
        <label className="button">{b.img ? 'Choose another' : 'Choose a picture'}<input type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} /></label>
        {b.img && <><button onClick={openCrop}>✂ Crop</button><button className="danger" onClick={() => set({ img: undefined, orig: undefined, crop: undefined })}>Remove</button></>}
      </div>
      {b.img && <>
        <div className="row wrap mt" style={{ alignItems: 'center' }}>
          <span className="seg">{([['cover', 'Fill the screen'], ['tile', 'Tile'], ['center', 'Centre']] as const).map(([k, n]) =>
            <button key={k} className={b.fit === k ? 'on' : ''} onClick={() => set({ fit: k })}>{n}</button>)}</span>
          <button className={`switch ${b.fixed ? 'on' : ''}`} aria-pressed={b.fixed} onClick={() => set({ fixed: !b.fixed })}><span /></button><span className="small">Stays put while scrolling</span>
        </div>
        <div className="row wrap mt">{slider('Dim the picture', 'dim', 0, 90)}{slider('Panel solidity', 'panelOpacity', 30, 100)}</div>
      </>}
      {crop && <Crop src={crop.src} start={crop.start} onApply={apply} onReset={crop.whole ? () => { set({ img: b.orig, orig: undefined, crop: undefined }); setCrop(null) } : undefined} onClose={() => setCrop(null)} />}
    </div>
  )
}

/** The highest level, and with XP what each level takes. A number that's the same as the rules' own isn't kept. */
function LevelRules({ st, reg, setS }: { st: CharacterSettings; reg: Registry; setS: (p: Partial<CharacterSettings>) => void }) {
  const most = maxLevelOf(st, reg), table = xpTableOf(st, reg)
  const [typed, setTyped] = useState<string | null>(null)
  const setMost = (n: number) => { const v = Math.max(1, Math.min(LEVEL_LIMIT, Math.floor(n))); setS({ maxLevel: v === reg.rules.maxLevel ? null : v }) }
  const low = table.flatMap((v, i) => (i > 0 && v <= table[i - 1] ? [i + 1] : []))
  return (
    <div className="sub-settings">
      <label className="inline">Highest level
        <input type="number" min={1} max={LEVEL_LIMIT} value={typed ?? most} onBlur={() => setTyped(null)}
          onChange={(e) => { setTyped(e.target.value); if (+e.target.value >= 1) setMost(+e.target.value) }} />
      </label>
      {st.advancement === 'xp' && most > 1 && <>
        <strong className="block mt">Total XP needed to reach level…</strong>
        <div className="step-costs xp-costs">
          {table.slice(1).map((v, i) => (
            <label key={i}>{i + 2}
              <input type="number" min={0} className={low.includes(i + 2) ? 'bad' : ''} value={v}
                onChange={(e) => {
                  const next = table.map((x, j) => (j === i + 1 ? Math.max(0, Math.floor(+e.target.value || 0)) : x))
                  setS({ xpTable: JSON.stringify(next) === JSON.stringify(xpTableOf({ maxLevel: st.maxLevel, xpTable: null }, reg)) ? null : next })
                }} />
            </label>
          ))}
        </div>
        {low.length > 0 && <p className="err small">Level {low.join(', ')} should take more XP than the level before.</p>}
        <button className="reset" disabled={!st.xpTable} onClick={() => setS({ xpTable: null })}>↺ Reset the XP</button>
      </>}
    </div>
  )
}
