import { ReactionPrompts } from './ReactionPrompts'
import { because, BY_HAND } from '../engine/why'
import { afterDice, useDiceRolling } from '../dice3d'
import { weaponIcon } from './weaponIcon'
import { cleanLayout, type SheetLayout } from '../engine/sheetLayout'
import { SheetBoard, useWide } from './SheetBoard'
import { Icon } from './Icon'
import { inShort, OwnFeature } from './OwnFeature'
import { ConditionLabel, timesLeft } from './ConditionTag'
import { effectIcon } from './conditionIcons'
import { stackId } from '../engine/powers'
import { concentratingApart, forget, ongoingOf, toEnd } from '../engine/ongoing'
import { spellsOf } from '../engine/spells'
import { endCast } from '../online/party'
import { NoticeTray } from './Notices'
import { lookOnTheme } from './uiColours'
import { TINTS, weaponTint } from './iconTint'
import { QuestOverlay, QuestsTab } from './Quests'
import { ProjectsTab } from './Projects'
import { projectsOf, tidyProjects } from '../engine/projects'
import { ownQuests, PartyQuestList, usePartyQuests } from './PartyQuests'
import { Portrait } from './Portrait'
import { RichEditor } from './RichEditor'
import { clampExh } from '../engine/exhaustion'
import { dayTags } from '../engine/daily'
import { endNotices, roundsPerDay } from '../engine/timed'
import { gameTimeText, Timeline } from './Timeline'
import { Section, useAccess } from './access'
import { campaignOf, type Campaign } from '../online/campaigns'
import { useOwnCampaigns } from '../online/view'
import { questsShared } from '../online/quests'
import { Journal } from './Journal'
import { RestButton } from './Rest'
import { classText } from '../engine/classes'
import { HitDicePanel } from './RestPanel'
import type { Character } from '../engine/types'
import type React from 'react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { critExpr, critRuleOf, roll as rollDice, rollHit, signed } from '../engine/dice'
import { levelsWaiting, settingsOf } from '../engine/settings'
import { profName } from '../engine/describe'
import { heal as healed } from '../engine/casts'
import { isDead, setRevived, timesRevived, undie } from '../engine/restore'
import { endCondition, itemOf } from '../engine/compute'
import { activeSource, gainInto, gainTemp, sourceColor, tempModeOf, tempSourcesOf } from '../engine/temphp'
import { SENSE_KINDS, SENSE_NAMES, SPEED_KINDS, SPEED_NAMES } from '../engine/compute'
import { XpBar } from './XpBar'
import { LevelUp, LevelUpButton } from './LevelUp'
import { FeatureSource, PartsText, RichDoc, RichText, conditionTip, effectTip } from './RichText'
import { TipCard, useRichTip } from './RichTip'
import { featureText } from '../engine/featureText'
import { damageTip, hitTip, rollTip, statTip } from './calcTip'
import { bonusText, d20Test, K, RollTags, short } from './rolls'
import { KIND_NAME, type Kind, takeAttack } from '../engine/actions'
import { END_FORM, STAND, STD_ACTIONS, usable, useActs, type Act } from './acts'
import { Economy } from './Economy'
import { rollInitiative, useFight, useTurnMode } from './Fight'
import { itemSpellName } from '../engine/itemSpells'
import { effectDef, effectName } from '../engine/effects'
import type { Part } from '../engine/explain'
import { Equipment, EquipmentPanel } from './Equipment'
import { ammoCounts, fire, mustPick, noAmmo, shotsFor } from '../engine/ammo'
import { ask } from './Ask'
import { SpentAmmo } from './SpentAmmo'
import { put, useGear } from './useGear'
import { useGrip } from './useGrip'
import { useReadied, type ReadiedNow } from './useReadied'
import { useHurt } from './useHurt'
import { Hotbar } from './hotbar/Hotbar'
import { useSmall } from './hotbar/prefs'
import { Pips } from './Pips'
import { HandToggles } from './HandToggles'
import { DefaultStar } from './DefaultStar'
import { isShield, attacked } from '../engine/equipment'
import { AttackMenu, trueShot } from './AttackMenu'
import { DamageMenu, type Cause } from './DamageMenu'
import type { DamagePart } from '../engine/damageTaken'
import { useDamage, type SheetHistory } from './useDamage'
import { AttuneSave } from './AttuneSave'
import { GivenRest } from './GivenRest'
import { FormButton, FormMenu } from './shape/Form'
import { RollAsked } from './RollAsked'
import { HistoryWidget, useChangeLog } from './changeLog'
import { CharacterDetails } from './CharacterDetails'
import { ChoiceBlock } from './BuildTab'
import { SheetDetail, type Detail, type SpellStat } from './SheetDetail'
import { toolInfo } from './tools'
import type { Roller } from '../App'
import type { TabProps } from './common'
import { ItemText } from './ItemText'
import { against, beforeText, foesOf, isPress } from '../engine/hits'
import { flip, tableHits, takeHitExtra } from './hitExtra'
import { OwnDeck } from './DeckScreen'
import { ItemPowers, powersFor } from './ItemPowers'
import { ItemSidePanel, SheetInventory } from './SheetInventory'
import { FeaturePanel, type FeatureTarget } from './FeaturePanel'
import { DmgLabel, DmgText } from './DmgText'
import { inBody } from './InBody'
import { SpellsTab } from './spells/SpellsTab'
import { ExtrasTab } from './extras/ExtrasTab'

type SheetTabId = 'actions' | 'spells' | 'inventory' | 'equipment' | 'features' | 'background' | 'notes' | 'extras'

// Laid out like D&D Beyond's sheet: abilities and vitals across the top, saves/senses/proficiencies on the
// left, skills and tools in the middle, combat and tabs on the right. Everything with a bonus rolls on click.
export function SheetTab(props: TabProps & { roller: Roller; /** laying the sheet out (Settings), with nothing on it working */ arrange?: { layout: SheetLayout; onChange: (l: SheetLayout) => void } }) {
  const { char, update, reg, comp, roller, arrange } = props
  const wide = useWide()
  const { stat } = comp
  const st = settingsOf(char, reg)
  const sp = char.speciesId ? reg.species[char.speciesId] : undefined
  // every D20 Test goes through d20Test: Advantage/Disadvantage and bonus dice from effects and conditions
  const test = (mod: number, label: string, keys: string[], extraAdv?: string[]) => {
    const t = d20Test(comp, roller.mode, mod, keys, extraAdv)
    roller.roll(t.expr, label + t.suffix)
    history.onRoll(keys, `your ${label} roll`)
  }
  const abbr = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.abbr ?? id.toUpperCase()
  const watching = !!useAccess()
  const [picked, setTab] = useState<SheetTabId>('actions'), small = useSmall(), canBar = st.hotbar && !small && !watching, barOnly = canBar && st.hotbarOnly, spellsOn = (st.spellsTab || !canBar) && (hasSpells(char, comp, reg) || (!canBar && !watching)), tab = (picked === 'equipment' && !comp.gear) || (picked === 'actions' && barOnly) || (picked === 'spells' && !spellsOn) ? (barOnly ? 'inventory' : 'actions') : picked
  const [wornItem, setWornItem] = useState<string | null>(null)
  const [notesSub, setNotesSub] = useState<'notes' | 'quests' | 'projects'>('notes')
  const [questId, setQuestId] = useState<string>()
  const [projectId, setProjectId] = useState<string>()
  const [partyQuestId, setPartyQuestId] = useState<string>(), [whose, setWhose] = useState<'mine' | 'party'>('mine')
  const openQuest = (id?: string, party?: boolean) => { setTab('notes'); setNotesSub('quests'); if (id) { setWhose(party ? 'party' : 'mine'); (party ? setPartyQuestId : setQuestId)(id) } requestAnimationFrame(() => document.querySelector('.quests')?.scrollIntoView({ behavior: 'smooth', block: 'start' })) }
  const openProject = (id: string) => { setTab('notes'); setNotesSub('projects'); setProjectId(id); requestAnimationFrame(() => document.querySelector('.projects')?.scrollIntoView({ behavior: 'smooth', block: 'start' })) }
  const [detail, setDetail] = useState<Detail | null>(null)
  // someone else's sheet: their own page applies what follows from a change, and keeps the history
  const others = watching, campaigns = useOwnCampaigns(), campaign = campaignOf(char.id, campaigns), online = campaigns.ids[char.id]
  // projects from before what's being made was an item
  const untidy = !others && tidyProjects(char, reg) !== char
  useEffect(() => { if (untidy) update((c) => tidyProjects(c, reg)) }, [untidy]) // eslint-disable-line react-hooks/exhaustive-deps
  const fight = useFight(char.id), turnMode = useTurnMode(char, update)
  const partyQuests = usePartyQuests(others ? undefined : campaign), partys = partyQuests && { ...partyQuests, char: { ...partyQuests.char, quests: partyQuests.char.quests?.filter((q) => !q.for) } }, inParty = whose === 'party' && !!partyQuests
  const mine = ownQuests(partyQuests, campaign, online, char, update, questId)
  const activeOf = (c?: Character) => (c?.quests ?? []).filter((q) => q.status === 'active').length
  const history = useChangeLog(char, comp, reg, update, others)
  // a spell that's over ends for those it was cast on too; if that doesn't get through, its time runs out on their sheets
  const over = others ? '' : toEnd(char).map((x) => x.id).join(' ')
  useEffect(() => {
    if (!over) return
    const list = toEnd(char)
    update((c) => forget(c, list.map((x) => x.id)))
    for (const x of list) endCast(x.group).catch(() => {})
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps
  const readied = useReadied({ ...props, history, campaign: others ? undefined : campaign, onAct: history.onEvent, onRoll: history.onRoll, say: history.say })
  // clicking a number rolls it; clicking anywhere else on the box opens its details
  const open = (d: Detail) => () => setDetail(d)
  const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } }
  /** a number you click to roll, with its ADV / DIS tags; `except`: what's already shown for every roll of the kind */
  const rollBtn = (key: string, label: string, cls: string, keys: string[], except: string[], mod = stat(key)) =>
    <span className="roll-box"><button className={cls} data-d20 {...rollTip(comp, label, mod, comp.explain(key), keys, { mode: roller.mode })} onClick={(e) => { e.stopPropagation(); test(mod, label, keys) }}>{signed(mod)}</button>
      <RollTags comp={comp} keys={keys} except={except} corner /></span>

  const [leveling, setLeveling] = useState(false)
  const [hdOpen, setHdOpen] = useState(false)

  // tools: every tool you're proficient with, plus tools you carry without proficiency
  const profTools = [...comp.proficiencies].filter((p) => p.startsWith('tool.')).map((p) => p.slice(5))
  const carried = char.inventory.map((e) => itemOf(reg, e)).filter((it) => it?.type === 'tool')
    .map((it) => it!.variantId ?? it!.id)
  const tools = [...new Set([...profTools, ...carried, ...Object.keys(char.profOverride ?? {}).filter((k) => k.startsWith('tool.')).map((k) => k.slice(5))])]
    .map((id) => { const t = toolInfo(id, char, reg, comp); return { ...t, prof: t.proficient } })
    .sort((a, b) => Number(b.prof) - Number(a.prof) || a.name.localeCompare(b.name))
  /** tool rolls: Advantage when proficient in the tool and a skill that goes with it (cancels with Disadvantage) */
  const toolAdv = (t: { advantage: boolean; advSkills: string[] }) => t.advantage ? [`${t.advSkills.map((s) => comp.skills.find((x) => x.id === s)?.name).join(', ')} proficiency`] : []
  const toolRoll = (t: { id: string; ability?: string; bonus: number; parts: Part[]; name: string; advantage: boolean; advSkills: string[]; setOverride: boolean }) =>
    <span className="roll-box"><button className={`s2-bonus ${t.setOverride ? 'ovr' : ''}`} data-d20 {...rollTip(comp, `${t.name} check`, t.bonus, t.parts, K.tool(t.id, t.ability), { mode: roller.mode, adv: toolAdv(t) })} onClick={(e) => {
      e.stopPropagation()
      test(t.bonus, `${t.name} check`, K.tool(t.id, t.ability), toolAdv(t))
    }}>{signed(t.bonus)}</button>
      <RollTags comp={comp} keys={K.tool(t.id, t.ability)} extraAdv={toolAdv(t)} except={K.check('')} corner /></span>

  // a weapon covered by a group you have (a longsword when you have martial weapons) isn't listed on its own
  const coveredByGroup = (p: string) => {
    if (!p.startsWith('weapon.')) return false
    const cat = reg.items[p.slice(7)]?.category
    return !!cat && comp.proficiencies.has(`weapon.${cat}`)
  }
  const profGroup = (head: string) => [
    ...[...comp.proficiencies].filter((p) => p.startsWith(`${head}.`) && !coveredByGroup(p))
      .map((p) => ({ key: p, name: char.customProfs?.find((x) => x.key === p)?.name ?? profName(p, reg), from: comp.profSources(p), removed: false })),
    // ones you took away on the sheet, shown struck through
    ...Object.entries(char.profOverride ?? {}).filter(([k, v]) => v === 'none' && k.startsWith(`${head}.`) && comp.profSources(k).length)
      .map(([k]) => ({ key: k, name: profName(k, reg), from: comp.profSources(k), removed: true })),
  ]
  const senses = SENSE_KINDS.map((k) => ({ k, v: stat(`sense.${k}`) })).filter((x) => x.v > 0)
  /** proficiency dot: none / half / proficient / expertise, ringed when set by hand on the sheet */
  const profDot = (k: string) => {
    const lv = comp.profLevel(k), ovr = char.profOverride?.[k] !== undefined
    const label = { none: 'Not proficient', half: 'Half proficiency', prof: 'Proficient', expertise: 'Expertise' }[lv]
    const from = comp.profSources(k)
    return <span className={`dot ${lv === 'expertise' ? 'expert' : lv === 'prof' ? 'prof' : lv === 'half' ? 'half' : ''} ${ovr ? 'ovr' : ''}`}
      title={`${label}${ovr ? ' (set on the sheet)' : from.length ? ` · from ${from.join(', ')}` : ''}`} />
  }
  // skill rows: one per skill, or one per ability for multi-ability skills when the rules say so
  const skillRows = comp.skills.flatMap((s) => st.splitSkills && s.abilities.length > 1 && !char.skillAbility?.[s.id]
    ? s.abilities.map((a) => ({ s, ab: a, stat: `skill.${s.id}.${a}`, split: true }))
    : [{ s, ab: s.ability, stat: `skill.${s.id}`, split: false }])

  // each section of the sheet, put in its place by the usual layout below or by the player's own
  const sections: Record<string, React.ReactNode> = {
    head: (
      <header className="s2-head card">
        <div className="s2-who">
          <Portrait char={char} update={update} />
          <div>
            <h1>{char.name}</h1>
            <div className="muted">{[comp.shape?.block.name, sp?.name, classText(char, reg, true)].filter(Boolean).join(' · ')}</div>
            <div className="small">Level {char.level}</div>
          </div>
        </div>
        {st.advancement === 'xp' && <div className="sheet-xp"><XpBar xp={st.xp} reg={reg} st={st} compact /></div>}
        {!others && <LevelUpButton waiting={levelsWaiting(char, st, reg)} onClick={() => setLeveling(true)} />}
        {leveling && <LevelUp {...{ char, update, reg, comp }} onClose={() => setLeveling(false)} />}
        <div className="row">
          <button className="hd-btn" onClick={() => setHdOpen(true)} title="Hit Point Dice: see, spend or recover them">
            Hit Dice <b>{char.level - Math.min(char.level, char.hitDiceUsed ?? 0)}/{char.level}</b></button>
          <RestButton campaign={others ? undefined : campaign} {...{ char, update, comp, reg, roller }} />
          {hdOpen && <HitDicePanel {...{ char, update, comp, reg, roller }} onClose={() => setHdOpen(false)} />}
        </div>
      </header>
    ),
    abilities: (
      <>
        {reg.rules.abilities.map((a) => (
          <div key={a.id} className="s2-ability" role="button" tabIndex={0} style={{ '--ab': comp.colors[a.id] } as React.CSSProperties}
            onClick={open({ kind: 'ability', id: a.id })} onKeyDown={key(open({ kind: 'ability', id: a.id }))}>
            <span className="s2-label">{a.name}</span>
            {rollBtn(`check.${a.id}`, `${a.name} check`, 's2-mod', K.check(a.id), K.check(''))}
            <span className="s2-score" {...statTip(comp, `score.${a.id}`, `${a.name} score`)}>{stat(`score.${a.id}`)}</span>
          </div>
        ))}
      </>
    ),
    prof: (
      <Box label="Proficiency" foot="Bonus" value={signed(stat('prof'))} tip={statTip(comp, 'prof', 'Proficiency Bonus', { bonus: true })} onClick={open({ kind: 'stat', id: 'prof' })} />
    ),
    speed: (
      <SpeedBox {...props} onClick={open({ kind: 'stat', id: 'speed' })} />
    ),
    inspiration: (
      <button className={`s2-box s2-insp ${char.inspiration ? 'on' : ''}`} aria-pressed={!!char.inspiration}
        onClick={() => update((c) => ({ ...c, inspiration: !c.inspiration }))}>
        <span className="s2-insp-icon">{char.inspiration ? '★' : '☆'}</span>
        <span className="s2-label">Heroic Inspiration</span>
      </button>
    ),
    hp: (
      <HitPoints {...props} roller={roller} history={history} onDetails={(amount) => setDetail({ kind: 'stat', id: 'hp', amount })} />
    ),
    saves: (
      <section className="card">
        <div className="s2-saves">
          {reg.rules.abilities.map((a) => (
            <div key={a.id} className="s2-save" role="button" tabIndex={0} style={{ '--ab': comp.colors[a.id] } as React.CSSProperties}
              onClick={open({ kind: 'save', id: a.id })} onKeyDown={key(open({ kind: 'save', id: a.id }))}>
              {profDot(`save.${a.id}`)}
              <span className="s2-ab">{a.abbr}</span>
              {rollBtn(`save.${a.id}`, `${a.name} save`, 's2-val', K.save(a.id), K.save(''))}
            </div>
          ))}
        </div>
        {comp.saveWhen.length > 0 && <ul className="save-when">{comp.saveWhen.map((x) => (
          <li key={x.kind + x.text}><b className={`adv-tag ${x.kind === 'advantage' ? '' : 'dis'}`} title={`${x.kind === 'advantage' ? 'Advantage' : 'Disadvantage'}\nFrom ${x.from.map(short).join(', ')}`}>{x.kind === 'advantage' ? 'ADV' : 'DIS'}</b><span><RichText text={x.text} /></span></li>))}</ul>}
        <h3 className="s2-foot">Saving throws<RollTags comp={comp} keys={K.save('')} /></h3>
      </section>
    ),
    senses: (
      <section className="card">
        <span className="s2-label s2-group-label">Passive scores</span>
        {(['perception', 'investigation', 'insight'] as const).filter((s) => reg.rules.skills.some((x) => x.id === s)).map((s) => (
          <div key={s} className="s2-passive" role="button" tabIndex={0} onClick={open({ kind: 'passive', id: s })} onKeyDown={key(open({ kind: 'passive', id: s }))}><span className="s2-pval" {...statTip(comp, `passive.${s}`, `Passive ${reg.rules.skills.find((x) => x.id === s)!.name}`)}>{stat(`passive.${s}`)}</span><span>Passive {reg.rules.skills.find((x) => x.id === s)!.name}</span></div>
        ))}
        <div className="s2-senses">
          <span className="s2-label">Special senses</span>
          {senses.length === 0 ? <span className="muted small">None</span> : (
            <div className="s2-sense-grid">
              {senses.map((x) => (
                <div key={x.k} className="s2-sense" role="button" tabIndex={0} onClick={open({ kind: 'sense', id: x.k })} onKeyDown={key(open({ kind: 'sense', id: x.k }))}>
                  <span className="s2-sense-v" {...statTip(comp, `sense.${x.k}`, SENSE_NAMES[x.k], { fmt: comp.units.distance })}>{comp.units.distance(x.v)}</span><span className="s2-label">{SENSE_NAMES[x.k]}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <h3 className="s2-foot"><button className="s2-foot-btn" onClick={open({ kind: 'sense', id: 'all' })}>Senses ✎</button></h3>
      </section>
    ),
    profs: (
      <section className="card s2-profs">
        {([['Armor', 'armor'], ['Weapons', 'weapon'], ['Tools', 'tool'], ['Languages', 'language'], ['Other', 'other']] as const).map(([label, head]) => {
          const list = profGroup(head)
          if (head === 'other' && list.length === 0) return null
          return <div key={head}><h4>{label}</h4><p>{list.length ? list.map((x, i) => <span key={x.key}>{i > 0 && ', '}<span className={`prof-name ${x.removed ? 'removed' : ''} ${x.removed || (x.from.length === 1 && x.from[0] === 'Added on the sheet') ? 'sheet' : ''}`}
            title={x.removed ? `Removed on the sheet\nNormally from ${x.from.join(', ')}` : x.from.length ? `From ${x.from.join(', ')}` : undefined}>{x.name}{(x.removed || (x.from.length === 1 && x.from[0] === 'Added on the sheet')) && '*'}</span></span>) : <span className="muted">None</span>}</p></div>
        })}
        <h3 className="s2-foot"><button className="s2-foot-btn" onClick={open({ kind: 'custom', id: 'prof' })}>Proficiencies &amp; training ✎</button></h3>
      </section>
    ),
    skills: (
      <section className="card s2-col s2-skills">
        <table>
          <thead><tr><th>Prof</th><th>Mod</th><th>Skill</th><th className="num">Bonus</th></tr></thead>
          <tbody>
            {skillRows.map(({ s, ab, stat: k, split }) => {
              const ovr = !!char.skillAbility?.[s.id] && !s.abilities.includes(char.skillAbility[s.id])
              const picked = !!char.skillAbility?.[s.id] && !ovr && s.abilities.length > 1
              return (
                <tr key={k} onClick={open({ kind: 'skill', id: s.id })} style={{ '--ab': comp.colors[ab] } as React.CSSProperties}>
                  <td>{profDot(`skill.${s.id}`)}</td>
                  <td className={`s2-ab ${ovr ? 'ovr' : ''}`} title={ovr ? `Ability overridden on the sheet (normally ${s.abilities.map(abbr).join('/')})` : s.abilities.length > 1 ? (split ? `One of ${s.abilities.map(abbr).join('/')}` : picked ? `Chosen from ${s.abilities.map(abbr).join('/')}` : `Highest of ${s.abilities.map(abbr).join('/')}`) : undefined}>
                    {abbr(ab)}{ovr && '*'}{s.abilities.length > 1 && !split && !ovr && <sup>{picked ? '•' : '↑'}</sup>}</td>
                  <td>{s.name}{s.custom && <small className="muted"> · custom</small>}</td>
                  <td className={`num ${char.statAdjust?.override?.[`skill.${s.id}`] != null ? 'ovr-num' : ''}`} title={char.statAdjust?.override?.[`skill.${s.id}`] != null ? 'Set by hand on the sheet' : undefined}>{rollBtn(k, split ? `${s.name} (${abbr(ab)})` : s.name, 's2-bonus', K.skill(s.id, ab), K.check(''))}</td>
                </tr>
              )
            })}
            {tools.length > 0 && <tr className="s2-subhead"><td colSpan={4}>Tools</td></tr>}
            {tools.map((t) => (
              <tr key={t.id} onClick={open({ kind: 'tool', id: t.id })} className={t.prof ? '' : 'unprof'}
                title={[t.utilize && `Utilize: ${t.utilize}`, t.advantage && `Advantage from ${t.advSkills.map((s) => comp.skills.find((x) => x.id === s)?.name).join(', ')} proficiency`].filter(Boolean).join(' · ') || undefined}
                style={{ '--ab': t.ability ? comp.colors[t.ability] : undefined } as React.CSSProperties}>
                <td>{profDot(t.key)}</td>
                <td className={`s2-ab ${t.abilityOverridden ? 'ovr' : ''}`} title={t.abilityOverridden ? `Ability overridden on the sheet (normally ${t.defaultAbility ? abbr(t.defaultAbility) : 'none'})` : undefined}>{t.ability ? abbr(t.ability) : '—'}{t.abilityOverridden && '*'}</td>
                <td className={comp.profSources(t.key).join() === 'Added on the sheet' || t.profOverridden ? 'sheet' : ''}>{t.name}{(comp.profSources(t.key).join() === 'Added on the sheet' || t.profOverridden) && '*'}</td>
                <td className={`num ${t.setOverride ? 'ovr-num' : ''}`}>{toolRoll(t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className="s2-foot"><button className="s2-foot-btn" onClick={open({ kind: 'custom', id: 'skill' })}>Skills &amp; tools ✎</button><RollTags comp={comp} keys={K.check('')} /></h3>
      </section>
    ),
    initiative: (
      <div className="s2-box s2-init" role="button" tabIndex={0} onClick={open({ kind: 'stat', id: 'initiative' })} onKeyDown={key(open({ kind: 'stat', id: 'initiative' }))}>
        <span className="s2-label">Initiative</span>{fight.e && fight.e.init === null
          ? <span className="roll-box"><button className="s2-big s2-rollnum" data-d20 {...rollTip(comp, 'Initiative', stat('initiative'), comp.explain('initiative'), K.initiative, { mode: roller.mode })} onClick={(e) => { e.stopPropagation(); void rollInitiative(fight.campaign!, fight.e!, roller).catch(() => {}) }}>{signed(stat('initiative'))}</button>
            <RollTags comp={comp} keys={K.initiative} except={K.check('')} corner /></span>
          : rollBtn('initiative', 'Initiative', 's2-big s2-rollnum', K.initiative, K.check(''))}
        <span className="s2-init-prof">{profDot('initiative')}</span>
        <button className={`s2-tbm ${char.turnBased ? 'on' : ''}`} aria-pressed={!!char.turnBased}
          disabled={turnMode.busy || turnMode.locked || (!fight.e && !!char.fight)} title={turnMode.error || (turnMode.locked ? 'The DM put you in turn-based mode, and lets you out.' : '') || (char.turnBased ? 'In turn-based mode: actions and movement are counted. Click to leave it.' : 'Not in turn-based mode: actions and movement are free. Click to start it.')}
          onClick={(e) => { e.stopPropagation(); turnMode.toggle() }}>
          {char.turnBased ? 'Turn-based: on' : 'Turn-based: off'}</button>
      </div>
    ),
    ac: (
      <div className="s2-box s2-ac" role="button" tabIndex={0} onClick={open({ kind: 'stat', id: 'ac' })} onKeyDown={key(open({ kind: 'stat', id: 'ac' }))}><span className="s2-label">Armor</span><span className="s2-big" style={{ color: comp.acColor }} {...statTip(comp, 'ac', 'Armor Class')}>{stat('ac')}</span><span className="s2-label">Class</span></div>
    ),
    defenses: (
      <Defenses {...props} onEdit={open({ kind: 'defenses', id: 'all' })} />
    ),
    conditions: (
      <Conditions {...props} onEdit={open({ kind: 'conditions', id: 'all' })} />
    ),
    tabs: (
      <section className="card s2-tabs">
        <nav>
          {([...(barOnly ? [] : [['actions', 'Actions']]), ...(spellsOn ? [['spells', 'Spells']] : []), ['inventory', 'Inventory'], ...(comp.gear ? [['equipment', 'Equipment']] : []), ['features', 'Features & traits'], ['background', 'Background'], ['notes', 'Notes'], ['extras', 'Extras']] as [SheetTabId, string][]).map(([id, label]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        {barOnly && <SpentAmmo {...props} />}
        {tab === 'actions' && <Actions {...props} readied={readied.now} onSlots={open({ kind: 'stat', id: 'attunementSlots' })} history={history} onAct={history.onEvent} onRoll={history.onRoll} say={history.say} campaign={others ? undefined : campaign} />}
        {tab === 'spells' && <SpellsTab {...props} onStat={(id) => open({ kind: 'stat', id: id as SpellStat })()} onAct={history.onEvent} onRoll={history.onRoll} say={history.say} campaign={others ? undefined : campaign} />}
        {tab === 'inventory' && <SheetInventory {...props} onSlots={open({ kind: 'stat', id: 'attunementSlots' })} onCarry={(id) => open({ kind: 'stat', id })()} onProject={openProject} />}
        {tab === 'equipment' && <Equipment {...props} onItem={setWornItem} onSlots={open({ kind: 'stat', id: 'attunementSlots' })} />}
        {tab === 'equipment' && wornItem && <ItemSidePanel {...props} u={wornItem} onClose={() => setWornItem(null)} />}
        {tab === 'features' && <FeatureList {...props} />}
        {tab === 'background' && <CharacterDetails {...props} sheet />}
        {tab === 'extras' && <ExtrasTab {...props} />}
        {tab === 'notes' && <>
          <span className="seg notes-sub">{([['notes', 'Notes & journal'], ['quests', `Quests (${activeOf(mine.char) + activeOf(partys?.char)})`], ['projects', `Projects (${projectsOf(char).filter((p) => !p.finished).length})`]] as const).map(([k, n]) =>
            <button key={k} className={notesSub === k ? 'on' : ''} onClick={() => setNotesSub(k)}>{n}</button>)}</span>
          {notesSub === 'projects' ? <ProjectsTab {...{ char, update, reg }} openId={projectId} setOpen={setProjectId} /> : notesSub === 'notes' ? <><Section id="notes"><div className="s2-notes rich-field"><RichEditor value={char.notes ?? ''} minRows={8} placeholder="Notes" onChange={(v) => update((c) => ({ ...c, notes: v }))} /></div></Section><Section id="journal"><Journal char={char} update={update} reg={reg} /></Section></>
            : <>
              {partys && <span className="seg notes-sub">{([['mine', `Your quests (${activeOf(mine.char)})`], ['party', `Party quests (${activeOf(partys.char)})`]] as const).map(([k, n]) =>
                <button key={k} className={(inParty ? 'party' : 'mine') === k ? 'on' : ''} onClick={() => setWhose(k)}>{n}</button>)}</span>}
              {inParty && campaign ? <PartyQuestList campaign={campaign} openId={partyQuestId} setOpenId={setPartyQuestId} />
                : <Section id="quests"><QuestsTab {...mine} reg={reg} openId={questId} setOpenId={setQuestId} kind={campaign && questsShared(campaign) ? 'personal' : undefined} /></Section>}
            </>}
        </>}
      </section>
    ),
  }
  const layout = st.sheetLayout ? cleanLayout(st.sheetLayout) : undefined
  const own = wide ? layout : undefined
  const part = (id: string) => (layout?.hidden.includes(id) ? null : sections[id])
  if (arrange) return <SheetBoard sections={sections} abilities={reg.rules.abilities.length} layout={arrange.layout} onChange={arrange.onChange} />

  return (
    <div className="sheet2">
      {!own && part('head')}

      {(comp.warnings.length > 0 || comp.errors.length > 0) && (
        <section className="card warn">
          {comp.warnings.map((w) => <div key={w}>⚠ <ItemText text={w} /></div>)}
          {comp.errors.map((w) => <div key={w} className="err">Formula error: {w}</div>)}
        </section>
      )}

      <Reminders comp={comp} readied={readied.now} />{readied.dialogs}
      {!others && <ReactionPrompts {...props} campaign={campaign} onRoll={history.onRoll} say={history.say} />}
      {!others && <>
      <NoticeTray tray="sheet" />
      <HistoryWidget campaign={campaign} log={history.log} clear={history.clear} colors={lookOnTheme(st).historyColors} gameText={(g, len) => gameTimeText(char, reg, g, len)} />
      <Timeline char={char} update={update} reg={reg} campaign={campaign} />
      <QuestOverlay char={char} update={update} reg={reg} onOpen={openQuest} onProject={openProject} party={partyQuests && { ...partyQuests, char: { ...partyQuests.char, quests: partyQuests.char.quests?.filter((q) => !q.for || q.for === online) } }} />
      <RollAsked key={`roll-${char.id}`} {...{ char, comp, reg, update, roller, history, campaign, online }} />
      <OwnDeck {...{ char, reg, update }} say={history.say} online={!!campaign} />
      <AttuneSave {...{ char, comp, reg, update, roller, history }} />
      <GivenRest {...{ char, comp, reg, update, roller }} />
      <DailySaves char={char} comp={comp} update={update} roller={roller} />
      {st.hotbar && <Hotbar {...props} onStat={(id) => open({ kind: 'stat', id: id as SpellStat })()} onSlots={open({ kind: 'stat', id: 'attunementSlots' })} history={history} onAct={history.onEvent} onRoll={history.onRoll} say={history.say} campaign={campaign} />}
      </>}
      {own ? <SheetBoard sections={sections} abilities={reg.rules.abilities.length} layout={own} /> : <>
      <section className="s2-top">
        {part('abilities')}{part('prof')}{part('speed')}{part('inspiration')}{part('hp')}
      </section>

      <div className="s2-cols">
        <div className="s2-col">{part('saves')}{part('senses')}{part('profs')}</div>
        {part('skills')}

        <div className="s2-col s2-main">
          <div className="s2-combat">{part('initiative')}{part('ac')}{part('defenses')}{part('conditions')}</div>
          {part('tabs')}
        </div>
      </div>
      </>}
      {detail && <SheetDetail {...props} detail={detail} onClose={() => setDetail(null)} onOpen={setDetail} roller={roller} />}
    </div>
  )
}

function Box({ label, foot, value, tip, onClick }: { label: string; foot?: string; value: React.ReactNode; tip?: object; onClick?: () => void }) {
  return <div className="s2-box" role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick}><span className="s2-label">{label}</span><span className="s2-big" {...tip}>{value}</span>{foot && <span className="s2-label">{foot}</span>}</div>
}

/** Walking speed big; any other speeds as small coloured chips (C/S/F/B) so the box never grows. */
function SpeedBox({ comp, onClick }: TabProps & { onClick: () => void }) {
  const others = SPEED_KINDS.map((k) => ({ k, v: comp.stat(`speed.${k}`) })).filter((x) => x.v > 0)
  const num = (ft: number) => comp.units.distance(ft).replace(/\s*[a-z]+\.?$/i, '')
  return (
    <div className="s2-box s2-speed" role="button" tabIndex={0} onClick={onClick}
      style={{ '--sp': comp.speedColors.walk } as React.CSSProperties}>
      <span className="s2-label"><Icon name="speed" /> Walking</span>
      <span className="s2-big" {...statTip(comp, 'speed', 'Walking speed', { fmt: comp.units.distance })}>{comp.units.distance(comp.stat('speed'))}</span>
      {others.length === 0 ? <span className="s2-label">Speed</span> : (
        <span className={`sp-chips ${others.length > 1 ? 'two' : ''}`}>
          {others.map((x) => <span key={x.k} className="sp-chip" {...statTip(comp, `speed.${x.k}`, `${SPEED_NAMES[x.k]} speed`, { fmt: comp.units.distance })} style={{ '--sp': comp.speedColors[x.k] } as React.CSSProperties}><b>{SPEED_NAMES[x.k]}</b> {num(x.v)}</span>)}
        </span>
      )}
    </div>
  )
}

/** How many times they've come back from the dead, which can be corrected. */
export function Revived({ char, update }: Pick<TabProps, 'char' | 'update'>) {
  const n = timesRevived(char)
  return <span className="ds-revived"><span className="s2-label">Times revived</span><button className="small" aria-label="One revival less" disabled={!n} onClick={() => update((c) => setRevived(c, n - 1))}>−</button><b>{n}</b><button className="small" aria-label="One revival more" onClick={() => update((c) => setRevived(c, n + 1))}>+</button></span>
}
/** At 0 HP the HP box becomes death saves: three successes (Stable) or three failures (dead); healing brings you back. */
function DeathSaves({ char, update, comp, reg, roller }: TabProps & { roller: Roller }) {
  const ds = char.deathSaves ?? { success: 0, fail: 0 }, rolling = useDiceRolling()
  const [amount, setAmount] = useState('')
  const maxHp = comp.stat('hp')
  const set = (d: { success: number; fail: number }, why = BY_HAND) => update((c) => because(c, { ...c, deathSaves: { success: Math.min(3, Math.max(0, d.success)), fail: Math.min(3, Math.max(0, d.fail)) } }, why))
  const heal = () => {
    const n = parseInt(amount, 10) || 0; if (!n) return
    update((c) => because(c, healed(c, n, maxHp, reg), BY_HAND, { max: maxHp }))
    setAmount('')
  }
  const rollSave = () => {
    const t = d20Test(comp, roller.mode, 0, K.deathSave)
    const secret = settingsOf(char, reg).options.privateDeathSaves === true ? { dmOnly: true } : {}
    const roll = () => rollDice(t.expr, 'Death saving throw' + t.suffix)
    const valueOf = (r: ReturnType<typeof roll>) => { const nat = Math.max(r.natural ?? r.total, comp.deathSaveMin); return nat === 20 || nat === 1 ? nat : Math.max(r.total, comp.deathSaveMin) }
    let r = roll(), d = valueOf(r)
    if (d < 10 && comp.deathSaveAgain) { roller.push({ ...r, label: `Death saving throw${t.suffix}: failure, rolled again`, ...secret }); r = roll(); d = valueOf(r) }
    // the sheet shows what came of it once the dice have stopped
    if (d === 20) {
      roller.push({ ...r, label: `Death saving throw${t.suffix} — 20: you regain 1 HP`, ...secret })
      return afterDice(() => update((c) => because(c, healed(c, 1, maxHp, reg), 'A 20 on a death save', { max: maxHp })))
    }
    roller.push({ ...r, label: `Death saving throw${t.suffix} — ${d === 1 ? 'two failures' : d >= 10 ? 'success' : 'failure'}`, ...secret })
    afterDice(() => update((c) => { const now = c.deathSaves ?? { success: 0, fail: 0 }; return because(c, { ...c, deathSaves: d === 1 ? { ...now, fail: Math.min(3, now.fail + 2) } : d >= 10 ? { ...now, success: Math.min(3, now.success + 1) } : { ...now, fail: Math.min(3, now.fail + 1) } }, `Death save roll: ${r.total}`) }))
  }
  const dead = isDead(char, reg), stable = !dead && ds.success >= 3
  const pips = (kind: 'success' | 'fail') => [0, 1, 2].map((i) => (
    <button key={i} className={`ds-pip ${kind} ${ds[kind] > i ? 'on' : ''}`} aria-label={`${kind} ${i + 1}`}
      onClick={(e) => { e.stopPropagation(); set({ ...ds, [kind]: ds[kind] > i ? i : i + 1 }) }} />
  ))
  return (
    <div className="s2-box s2-hp s2-death">
      <div className="s2-hp-ctl">
        <button className="good" onClick={heal} title={dead ? 'Come back from the dead with this many Hit Points' : "Regain hit points: you're back up and the saves reset"}>{dead ? 'Revive' : 'Heal'}</button>
        <button className="temp" disabled title="Temporary hit points don't wake you up: heal first">Temp</button>
        <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} aria-label="Amount" onKeyDown={(e) => e.key === 'Enter' && heal()} />
        <button className="danger" disabled={dead} onClick={() => set({ ...ds, fail: ds.fail + 1 }, 'Damage at 0 Hit Points')} title="Taking damage at 0 HP is a death save failure (a critical hit is two)">Damage</button>
      </div>
      <div className="ds-body">
        {dead ? <div className="ds-state dead">Dead</div> : stable ? <div className="ds-state stable">Stable</div> : (
          <div className="ds-rows">
            <div><span className="s2-label">Successes</span>{pips('success')}</div>
            <div><span className="s2-label">Failures</span>{pips('fail')}</div>
          </div>
        )}
        {!dead && !stable && <button className="ds-roll" data-d20 disabled={rolling} onClick={rollSave}>Roll save</button>}
        {dead && <Revived char={char} update={update} />}
        {(dead || stable) && <button className="link small" title={dead ? "Not dead after all: it doesn't count as being revived" : undefined} onClick={() => update((c) => undie(c, reg))}>Reset</button>}
      </div>
      <span className="s2-label s2-hp-label">{dead ? '0 HP' : 'Death saves · 0 HP'}</span>
    </div>
  )
}

type HpProps = TabProps & { onDetails: (amount?: number) => void; roller: Roller; history: SheetHistory }
function HitPoints(props: HpProps) {
  if ((props.char.hp.current ?? 1) === 0 || isDead(props.char, props.reg)) return <DeathSaves {...props} />
  return <HitPointsBox {...props} />
}

function HitPointsBox({ char, update, comp, reg, onDetails, roller, history }: HpProps) {
  const mode = tempModeOf(settingsOf(char, reg).options)
  const maxHp = comp.stat('hp')
  const cur = char.hp.current ?? maxHp
  const [amount, setAmount] = useState('')
  const setHp = (current: number, temp = char.hp.temp) =>
    update((c) => because(c, { ...c, hp: { ...c.hp, current: Math.max(0, Math.min(maxHp, current)), temp: Math.max(0, temp) } }, BY_HAND, { max: maxHp }))
  const n = () => parseInt(amount, 10) || 0
  const { damage: take, dialogs } = useDamage({ char, update, comp, reg, roller, history })
  const [byType, setByType] = useState(false)
  const damage = (d = n(), why?: Cause) => { if (d) { setAmount(''); take(d, why) } }
  const heal = () => { if (n()) { setHp(cur + n()); setAmount('') } }
  // standard: keep the higher; source modes: open the panel to say where it comes from
  const [pick, setPick] = useState(false)
  useEffect(() => {
    if (!pick) return
    const close = (e: MouseEvent) => { if (!(e.target as Element).closest('.s2-hp-ctl')) setPick(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [pick])
  const sources = tempSourcesOf(char.hp)
  const act = activeSource(sources)
  const addTemp = () => {
    if (mode !== 'standard') {
      if (sources.length === 0) { onDetails(n() || undefined); setAmount('') } else setPick(!pick)
      return
    }
    if (n()) { update((c) => because(c, { ...c, hp: gainTemp(c.hp, mode, n()) }, BY_HAND)); setAmount('') }
  }
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  const pct = maxHp > 0 ? cur / maxHp : 0
  const curCls = cur === 0 ? 'hp-down' : pct <= 0.25 ? 'hp-low' : pct <= 0.5 ? 'hp-mid' : 'hp-ok'
  return (
    <div className="s2-box s2-hp s2-click" role="button" tabIndex={0} 
      onClick={() => onDetails()} onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && onDetails()}>
      {dialogs}
      {byType && <DamageMenu start={amount} char={char} comp={comp} reg={reg} roller={roller} onClose={() => setByType(false)}
        onTake={(d, spend, why) => { setByType(false); update(spend); damage(d, why) }} />}
      <div className="s2-hp-ctl" onClick={stop}>
        <button className="good" onClick={heal}>Heal</button>
        {pick && mode !== 'standard' && (
          <div className="temp-pick" onClick={stop}>
            <div className="muted small">{n() ? `Add ${n()} to…` : 'Type an amount, then pick a source'}</div>
            {sources.map((s, i) => (
              <button key={i} disabled={!n()} style={{ '--src': sourceColor(sources, i) } as React.CSSProperties}
                onClick={() => { update((c) => because(c, { ...c, hp: gainInto(c.hp, mode, i, n()) }, s.name)); setAmount(''); setPick(false) }}>
                <span className="dot" /> {s.name} <b>{s.amount}{mode === 'stacking' && s.max ? `/${s.max}` : ''}</b>
              </button>
            ))}
            <button className="linkish" onClick={() => { setPick(false); onDetails(n() || undefined); setAmount('') }}>New source</button>
          </div>
        )}
        <button className="temp" onClick={addTemp} title={mode === 'standard' ? 'Gain the amount as temporary hit points (keeps the higher)' : 'Add temporary hit points from a source'}>Temp</button>
        <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} aria-label="Amount"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); damage() } }} />
        <div className="dmg-split">
          <button className="danger" onClick={() => damage()}>Damage</button>
          <button className="danger" title="Damage by type" aria-label="Damage by type" onClick={() => setByType(true)}>▾</button>
        </div>
      </div>
      <div className="s2-hp-vals">
        <div><span className="s2-label">Current</span><span className={`s2-big ${curCls}`}>{cur}</span></div>
        <span className="s2-slash">/</span>
        <div><span className="s2-label">Max</span><span className="s2-big" {...statTip(comp, 'hp', 'Hit Point maximum')}>{maxHp}</span></div>
        <div><span className="s2-label">Temp</span>
          {mode === 'standard'
            ? <input className={`s2-temp ${char.hp.temp ? 'has' : ''}`} onClick={stop} value={char.hp.temp || ''} placeholder="--" inputMode="numeric"
                onChange={(e) => setHp(cur, parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)} />
            : <span className={`s2-temp s2-temp-sum ${char.hp.temp ? 'has' : ''}`} style={act >= 0 ? { color: sourceColor(sources, act), borderColor: sourceColor(sources, act) } : undefined} title={tempSourcesOf(char.hp).map((s) => `${s.name}: ${s.amount}`).join('\n') || 'No temporary hit points'}>
                {char.hp.temp || '--'}{tempSourcesOf(char.hp).filter((x) => x.amount > 0).length > 1 && <small>{tempSourcesOf(char.hp).filter((x) => x.amount > 0).length} sources</small>}
              </span>}</div>
        <span className="s2-label s2-hp-label"><Icon name="hp" /> Hit points</span>
      </div>
    </div>
  )
}

/** Resistances, immunities, vulnerabilities and condition immunities; sheet-added ones in italics with *. */
function Defenses({ comp, reg, onEdit }: TabProps & { onEdit: () => void }) {
  const list = comp.defenses.filter((d) => !d.suppressed)
  const label = (key: string) => {
    const [kind, type, magic] = key.split('.')
    const name = kind === 'conditionImmune' ? (reg.glossary[`condition:${type}`]?.name ?? type) : type === 'all' ? 'All damage' : type[0].toUpperCase() + type.slice(1)
    return { kind, name, magic: magic === 'magical' ? ' (magical)' : magic === 'nonmagical' ? ' (non-magical)' : '' }
  }
  const ICON: Record<string, string> = { resist: '½', immune: '∅', vulnerable: '×2', conditionImmune: '∅' }
  return (
    <PopBox className="s2-defenses" onEdit={onEdit} label="Defenses" count={list.length}>
        {list.length === 0 && <span className="muted small">None</span>}
        {list.map((d) => {
          const { kind, name, magic } = label(d.key)
          const what = { resist: 'Resistance', immune: 'Immunity', vulnerable: 'Vulnerability', conditionImmune: 'Condition immunity' }[kind]
          return <span key={d.key} className={`def-chip def-${kind} ${d.manual ? 'sheet' : ''}`} title={`${what} to ${name}${magic}${d.manual ? ' · added on the sheet' : ` · from ${d.sources.join(', ')}`}`}>
            <b>{ICON[kind]}</b> {kind === 'conditionImmune' ? name : <DmgText text={name} />}{magic && <small>{magic}</small>}{d.manual && '*'}
          </span>
        })}
    </PopBox>
  )
}

/**
 * Defenses / Conditions: the size of the boxes beside them, scrolling when the list is long. ⤢ opens the
 * whole list over what's below (nothing moves); click outside or ⤡ to close.
 */
function PopBox({ className, label, count, onEdit, children }: { className: string; label: string; count: number; onEdit: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [over, setOver] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const check = () => setOver(el.scrollHeight > el.clientHeight + 2)
    check()
    const ro = new ResizeObserver(check); ro.observe(el)
    return () => ro.disconnect()
  })
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(`.s2-pop.${className}-pop`)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open, className])
  return (
    <div className={`s2-pop ${className}-pop`}>
      <div className={`s2-box ${className} ${open ? 'popped' : ''}`} role="button" tabIndex={0} onClick={onEdit}>
        <span className="s2-label">{label}{count > 0 && <span className="s2-count">{count}</span>} ✎</span>
        {(over || open) && <button className="s2-pop-btn" title={open ? 'Close' : 'Show them all'} aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{open ? '⤡' : '⤢'}</button>}
        <div className="s2-def-list" ref={list}>{children}</div>
      </div>
    </div>
  )
}

/** rounds left as a short label: 9 → '9 rd', 100 → '10 min' */
/** Rounds as time, largest unit first, at most `units` units (rounding the last one down): 14 → "1 min 4 rd". */
export const roundsText = (n: number, units = 2) => {
  const parts: string[] = []
  let left = n
  for (const [size, name] of [[roundsPerDay(), 'day'], [600, 'hr'], [10, 'min'], [1, 'rd']] as const) {
    if (parts.length >= units) break
    const k = Math.floor(left / size)
    if (k > 0 || (size === 1 && !parts.length)) { parts.push(`${k} ${name}${name === 'day' && k !== 1 ? 's' : ''}`); left -= k * size }
    else if (parts.length) parts.push('') // keep the units next to each other: 1 hr 4 rd shows as "1 hr"
  }
  return parts.filter(Boolean).join(' ')
}

const castBy = (char: Character, on: string) => { const by = (char.effectFrom ?? []).filter((f) => f.on === on && f.by).map((f) => f.by); return by.length ? by : undefined }

function Conditions({ comp, reg, char, update, onEdit }: TabProps & { onEdit: () => void }) {
  // one that's on more than once is one tag, the time that ends first in front
  const left = (id: string) => char.effectRounds?.[id] ?? 0, stacks = new Map<string, string[]>()
  for (const id of comp.activeEffects) { const key = stackId(id); stacks.set(key, [...(stacks.get(key) ?? []), id]) }
  const effs = [...stacks.values()].flatMap((l) => { const ids = [...l].sort((a, b) => left(a) - left(b)), d = effectDef(reg, ids[0]); return d ? [{ d: { ...d, name: itemSpellName(char, reg, ids[0]) ?? d.name }, ids }] : [] }).sort((a, b) => a.d.name.localeCompare(b.d.name))
  const condName = (id: string) => reg.glossary[`condition:${id}`]?.name ?? id
  // conditions and effects you added yourself come off with one click; ones the sheet applies open the editor
  const removeCond = (id: string) => update((c) => id === 'exhaustion'
    ? { ...c, exhaustion: Math.max(0, (c.exhaustion ?? 0) - 1) }
    : { ...c, conditions: endCondition(reg, c.conditions, id) })
  const removeEffect = (id: string) => update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== id) }))
  const st = settingsOf(char, reg), look = st.conditionLook, days = dayTags(char, st.options)
  return (
    <PopBox className="s2-conditions" onEdit={onEdit} label="Conditions" count={comp.conditions.length + effs.length + days.length}>
        {comp.conditions.length + effs.length + days.length === 0 && <span className="muted small">None</span>}
        {[...comp.conditions].sort((a, b) => condName(a.id).localeCompare(condName(b.id))).map((c) => {
          const g = reg.glossary[`condition:${c.id}`]
          const tip = conditionTip(reg, c.id, c.manual ? castBy(char, `c:${c.id}`) : c.from)
          const label = <ConditionLabel id={`c:${c.id}`} name={g?.name ?? c.id} level={c.id === 'exhaustion' ? char.exhaustion : undefined} look={look} />
          return c.manual
            ? <button key={c.id} className="def-chip cond-chip removable" {...tip} title={c.id === 'exhaustion' ? `${tip.title}\nClick to lower the level by 1` : tip.title}
              onClick={(e) => { e.stopPropagation(); removeCond(c.id) }}>{label}<span className="x">×</span></button>
            : <span key={c.id} className="def-chip cond-chip brought" {...tip}>{label}</span>
        })}
        {effs.map(({ d, ids }) => {
          const manual = (char.activeEffects ?? []).includes(d.id)
          const on = d.id === 'concentrating' ? char.concentratingOn?.name : undefined, from = castBy(char, `e:${d.id}`), times = ids.length
          const tip = effectTip(reg, times > 1 ? { ...d, name: `${d.name} ×${times}` } : d, on ? `On ${on}: ending it ends that for everyone it was cast on` : from ? `From ${from.join(', ')}` : manual ? undefined : 'On automatically', timesLeft(ids.map(left), st.durationUnits))
          const label = <ConditionLabel id={`e:${d.id}`} name={d.name} times={times} look={look} own={effectIcon(reg, d.id, char)} />
          return manual
            ? <button key={d.id} className="def-chip eff-chip removable" {...tip} onClick={(e) => { e.stopPropagation(); removeEffect(d.id) }}>{label}<span className="x">×</span></button>
            : <span key={d.id} className="def-chip eff-chip" {...tip}>{label}</span>
        })}
        {days.map((t) => <span key={t.id} className="def-chip eff-chip day-chip" title={`${t.name} · ${t.days}\n${t.tip}`}><ConditionLabel id={`d:${t.id}`} name={t.name} look={look} /></span>)}
    </PopBox>
  )
}

/** Whether there's anything for the Spells tab: a spell, or one going that someone else cast. Without one it's hidden, while the hotbar can add one. */
const hasSpells = (char: TabProps['char'], comp: TabProps['comp'], reg: TabProps['reg']) => { const going = ongoingOf(char, comp, reg); return going.length > 0 || !!concentratingApart(char, going) || spellsOf(char, comp, reg).length > 0 }

interface Doing { roller: Roller; history: SheetHistory; onAct: (event: string, what: string) => void; onRoll: (keys: string[], what: string) => void; say: (text: string, quiet?: boolean) => void; campaign?: Campaign }
function Actions({ onSlots, readied, ...props }: TabProps & Doing & { onSlots: () => void; readied?: ReadiedNow }) {
  const { char, update, comp, reg, roller } = props
  const st = settingsOf(char, reg)
  const [itemPanel, setItemPanel] = useState<string | null>(null)
  const [featPanel, setFeatPanel] = useState<FeatureTarget | null>(null)
  const [atkMenu, setAtkMenu] = useState<false | 'action' | 'reaction'>(false), [menuFor, setMenuFor] = useState<string>()
  const ammoOn = ammoCounts(char, reg)
  // damage something you used does to you
  const harm = useHurt(props)
  const gear = comp.gear, { drawn, hold, note: gearNote } = useGear(props), [equipping, setEquipping] = useState(false)
  const { gripOf, setTwoH } = useGrip(props)
  const nameOf = (u: string) => itemOf(reg, char.inventory.find((e) => e.uid === u) ?? {})?.name ?? ''
  const iconOf = (uid?: string) => { const e = char.inventory.find((x) => x.uid === uid); return e && weaponIcon(reg, e) }
  const tintOf = (uid?: string) => (uid ? weaponTint(reg, char.inventory.find((x) => x.uid === uid)) : undefined)
  const crit = critRuleOf(st.options)
  // crit is a switch on each attack: while it's on, that attack's damage rolls as a critical hit
  const [armed, setArmed] = useState<Set<string>>(new Set())
  const arm = (name: string, on: boolean) => setArmed((s) => { const n = new Set(s); if (on) n.add(name); else n.delete(name); return n })
  // what's added to a critical hit is one too
  const [foes, setFoes] = useState<Set<string>>(new Set())
  const [wasCrit, setWasCrit] = useState('')
  const critRange = comp.stat('critRange') || 20
  // with the setting on, an attack roll that crits switches on crit for that attack's damage
  useEffect(() => {
    if (!st.autoCrit) return
    const on = (e: Event) => {
      const r = (e as CustomEvent<{ label: string; natural?: number }>).detail
      const a = comp.attacks.find((x) => r.label.startsWith(`${x.name} attack`))
      if (a && r.natural !== undefined) arm(a.name, r.natural >= Math.min(critRange, a.crit ?? 20))
    }
    window.addEventListener('dnd-roll', on)
    return () => window.removeEventListener('dnd-roll', on)
  }, [st.autoCrit, comp.attacks, critRange])
  const rollDamage = (name: string, dmg0: string, label: string) => {
    setWasCrit(armed.has(name) ? name : '')
    const at = comp.attacks.find((x) => x.name === name), dmg = comp.damageDice(dmg0, at?.damageKeys ?? [], at?.damageType?.split(' + ')[0])
    const isCrit = armed.has(name), ex = isCrit ? critExpr(dmg, crit.rule) : dmg, out = rollHit(dmg, label, isCrit && crit)
    // one that can't be written as a formula is rolled at once
    if (ex === null || out.hit?.less) roller.push(out)
    else roller.roll(ex, isCrit ? `${label} (Crit)` : label)
    if (isCrit) arm(name, false)
  }
  // the panel follows the live numbers (overrides change them while it's open)
  const fresh = (t: FeatureTarget): FeatureTarget => t.kind === 'attack' ? { kind: 'attack', attack: comp.attacks.find((x) => x.name === t.attack.name) ?? t.attack }
    : t.kind === 'resource' ? { kind: 'resource', resource: comp.resources.find((x) => x.name === t.resource.name) ?? t.resource }
    : { ...t, resource: t.resource && (comp.resources.find((x) => x.name === t.resource!.name) ?? t.resource) }
  // limited uses that aren't part of an action entry below
  const loose = comp.resources.filter((r) => !r.slot && !r.spell && !comp.actions.some((x) => x.resource?.name === r.name))
  return (
    <div>
      <Economy char={char} comp={comp} reg={reg} update={update} />
      <FormButton comp={comp} at="formTab" /><FormMenu {...props} at="formTab" className="s2-form-card" />
      <h3 className="s2-sec s2-sec-row">Attacks <button className="atk-open" onClick={() => setAtkMenu('action')}><Icon name="attack" tint={TINTS.attack} /> Attack</button>
        <span className="atk-per" title={`Each Attack action lets you make ${comp.attacksPerAction} attack${comp.attacksPerAction > 1 ? 's' : ''}${comp.attacksPerAction > 1 ? ' (Extra Attack)' : ''}`}>{comp.attacksPerAction} attack{comp.attacksPerAction > 1 ? 's' : ''} per action{(char.turnUsed?.attacksLeft ?? 0) > 0 ? ` · ${char.turnUsed!.attacksLeft} left this action` : ''}</span></h3>
      {gear && !(comp.shape && !comp.shape.rule.gear) && <div className="eq-strip">
        <button onClick={() => setEquipping(true)}><Icon name={iconOf(gear.hands.find((u) => u)) ?? 'slotHand'} tint={tintOf(gear.hands.find((u) => u))} /> {[...new Set(gear.hands.filter((u): u is string => !!u))].map(nameOf).join(' + ') || 'Empty hands'}</button>
        <HandToggles {...props} words />
        {gear.side.map((u) => <span key={u} className="eq-side"><Icon name={iconOf(u) ?? 'slotSide'} tint={tintOf(u)} /> {nameOf(u)} <button className="small" onClick={() => void hold(u)}>Draw</button></span>)}
        {gear.afloat.map((u) => <span key={u} className="eq-side"><Icon name={isShield(itemOf(reg, char.inventory.find((e) => e.uid === u) ?? {})) ? 'ac' : iconOf(u) ?? 'slotSide'} tint={tintOf(u)} /> {nameOf(u)}</span>)}
        {gearNote && <small className="muted" role="status">{gearNote}</small>}
      </div>}
      <SpentAmmo {...props} />
      {equipping && <EquipmentPanel {...props} onItem={(u) => { setEquipping(false); setItemPanel(u) }} onSlots={() => { setEquipping(false); onSlots() }} onClose={() => setEquipping(false)} />}
      {atkMenu && <AttackMenu {...props} foes={foes} setFoes={setFoes} onAct={props.onAct} gripOf={gripOf} initialUses={atkMenu} initialAttack={menuFor} onClose={() => { setAtkMenu(false); setMenuFor(undefined) }} />}
      <table className="s2-attacks">
        <thead><tr><th>Attack</th><th>Range</th><th>Hit / DC</th><th>Damage</th><th>Notes</th></tr></thead>
        <tbody>
          {comp.attacks.map((plain, i) => {
            const a = against(plain, (n) => foes.has(`${plain.name}:${n}`), comp)
            const grip = a.altDamage && a.itemUid ? gripOf(a.itemUid) : undefined, two = !!grip?.two
            const dmg = two ? a.altDamage! : a.damage
            return (
            <tr key={i} className={a.sideArm ? 'side-arm' : undefined}>
              <td className="s2-att-name clickable" onClick={() => (a.itemUid ? setItemPanel(a.itemUid) : setFeatPanel({ kind: 'attack', attack: a }))}>
                {a.toHit !== null && <DefaultStar name={a.name} {...{ char, update }} />}
                <strong className={a.overridden?.length ? 'ovr' : ''}><ItemText text={a.name} />{a.overridden?.length ? '*' : ''}</strong><small className="muted block"><ItemText text={a.source} />{a.sideArm && (a.sheathed ? ' · sheathed' : ' · side arm')}{ammoOn && a.ammo && !(a.makesAmmo && !shotsFor(char, reg, a.ammo).length) && ` · ${shotsFor(char, reg, a.ammo).reduce((n, s) => n + s.e.qty, 0)} ${a.ammo}`}</small></td>
              <td>{a.range ? comp.units.range(a.range) : <span className="muted">{comp.units.distance(5)} reach</span>}</td>
              <td className="s2-attack-hit">{a.toHit === null ? '—' : (
                <span className="roll-box"><button className="s2-bonus" data-d20 {...hitTip(comp, a, { mode: roller.mode })} onClick={async () => {
                  const shots = ammoOn && !a.makesAmmo ? shotsFor(char, reg, a.ammo) : [], none = noAmmo(char, reg, a)
                  if (mustPick(shots)) { setMenuFor(a.name); setAtkMenu('action'); return }
                  if (none && !await ask({ title: `Attack with ${a.name} anyway?`, yes: 'Attack anyway', body: <p>You have {none}.</p> })) return
                  const ready = await drawn(a.itemUid, true); if (!ready) return; /* one that hovers attacks by its own power */ const take = takeAttack(ready.char, comp, a.itemUid && gear?.afloat.includes(a.itemUid) ? 'free' : 'action'), now = take.ok ? take.char : ready.char; if (now !== char) update(put(gear && !ready.note ? attacked(now) : now)); if (shots.length) { const s = await trueShot(reg, comp, shots[0]); update((c) => fire(c, reg, s, s.it.fades === 'hit')) } if (ready.note) props.say(ready.note, true); props.onAct('attack', `your ${a.name} attack roll`); const t = d20Test(comp, roller.mode, a.toHit!, K.attackOf(a), a.adv, a.dis); roller.roll(t.expr, `${a.name} attack${t.suffix}`) }}>{signed(a.toHit)}{(() => { const bt = bonusText(comp, K.attackOf(a)); return bt && <small className="in-bonus">{bt.text}</small> })()}</button><RollTags comp={comp} keys={K.attackOf(a)} extraAdv={a.adv} extraDis={a.dis} noBonus corner /></span>
              )}</td>
              <td>
                <span className="dmg-wrap">
                <button className={`s2-dmg ${armed.has(a.name) ? 'crit-on' : ''}`} {...damageTip(a, two, armed.has(a.name) ? critExpr(dmg, crit.rule) : undefined)} onClick={() => rollDamage(a.name, dmg, `${a.name} damage${two ? ' (two-handed)' : ''}`)}>
                  <DmgLabel expr={armed.has(a.name) ? (critExpr(dmg, crit.rule) ?? dmg) : dmg} type={a.damageType} bare={!!a.damageParts.length} />{armed.has(a.name) && !critExpr(dmg, crit.rule) && ' crit'}</button>
                <button className={`roll crit dmg-badge ${armed.has(a.name) ? 'on' : ''}`} aria-pressed={armed.has(a.name)}
                  title={`Critical hit: the next damage roll for this attack is a crit (${crit.rule === "normal" ? "double dice" : crit.rule === "floor" ? "double dice, extra dice floored" : crit.rule === "crunchy" ? "dice + their maximum" : "dice + their average"})`}
                  onClick={() => arm(a.name, !armed.has(a.name))}>crit</button>
                {a.altDamage && a.itemUid && <span className="seg hands dmg-hands">
                  <button className={!two ? 'on' : ''} onClick={() => { if (two) setTwoH(a.itemUid!, false) }}>1H</button>
                  <button className={two ? 'on' : ''} disabled={!grip?.can} title={grip?.can ? undefined : 'Your other hand is full'} onClick={() => setTwoH(a.itemUid!, true)}>2H</button></span>}
                </span>
              </td>
              <td><small><DmgText text={a.notes ?? ''} /></small>
                {foesOf(a).map((h) => { const on = foes.has(`${a.name}:${h.name}`); return <button key={h.name} className={`s2-extra ${on ? 'on' : ''}`} aria-pressed={on} title={beforeText(comp, h)} onClick={() => setFoes(flip(foes, `${a.name}:${h.name}`))}>{h.name}{h.bonus ? ` ${signed(h.bonus)}` : ''}</button> })}
                {tableHits(char, comp, reg, a).map((h) => <Fragment key={h.key}>{isPress(h)
                  ? <button className="s2-extra" disabled={!!h.stop} title={[h.save, h.note, 'Roll it when it applies'].filter(Boolean).join('\n')} onClick={() => takeHitExtra(h, `${a.name}: ${h.name}`, { char, comp, reg, update, roller, damage: (expr, label) => rollHit(expr, label, (!!h.on20 || armed.has(a.name) || wasCrit === a.name) && crit) })}>{h.on20 && `${h.on20}${h.on20 < 20 ? '+' : ''}: `}{h.name}{h.dice && <> +<DmgText text={h.dice} /></>}</button>
                  : <small className="s2-extra-note" title={h.note}>{h.on20 && `${h.on20}${h.on20 < 20 ? '+' : ''}: `}{h.name}{h.save && `: ${h.save}`}</small>}</Fragment>)}</td>
            </tr>
          )})}
        </tbody>
      </table>
      {comp.attacks.length === 0 && <p className="muted">Equip a weapon in Build → Equipment to see it here.</p>}
      {itemPanel && <ItemSidePanel {...props} u={itemPanel} onClose={() => setItemPanel(null)} />}
      {harm.dialogs}
      {featPanel && <FeaturePanel {...props} target={fresh(featPanel)} onClose={() => setFeatPanel(null)} />}

      <ActionGroup title="Actions" kind="action" onAttack={() => setAtkMenu('action')} std={STD_ACTIONS} list={comp.actions.filter((x) => x.type === 'action')} open={setFeatPanel} onItem={setItemPanel} hurt={harm.hurt} {...props} />
      <ActionGroup title="Bonus Actions" kind="bonus" onAttack={() => setAtkMenu('action')} list={comp.actions.filter((x) => x.type === 'bonus')} open={setFeatPanel} onItem={setItemPanel} hurt={harm.hurt} {...props} />
      <ActionGroup title="Reactions" kind="reaction" readied={readied} onAttack={() => setAtkMenu('reaction')} std={['Opportunity Attack']} list={comp.actions.filter((x) => x.type === 'reaction')} open={setFeatPanel} onItem={setItemPanel} hurt={harm.hurt} {...props} />
      <ActionGroup title="Other" list={comp.actions.filter((x) => x.type === 'other')} open={setFeatPanel} onItem={setItemPanel} hurt={harm.hurt} {...props} />

      {loose.length > 0 && (
        <>
          <h3 className="s2-sec">Limited use</h3>
          {loose.map((r) => (
            <div key={r.name} className="resource">
              <span className="s2-res-name" onClick={() => setFeatPanel({ kind: 'resource', resource: r })}><span className={char.resourceMax?.[r.name] !== undefined ? 'ovr' : ''}>{r.name}{char.resourceMax?.[r.name] !== undefined ? '*' : ''}</span> <small className="muted">{r.reset}</small></span>
              <Pips r={r} char={char} update={update} />
            </div>
          ))}
        </>
      )}
    </div>
  )
}

/** One Actions group: the standard ones as a line of names, then each feature with its book text and uses. */
function ActionGroup({ title, kind, std, list, open, char, update, reg, comp, roller, onAttack, onRoll, say, campaign, onItem, hurt, readied }: TabProps & Omit<Doing, 'history'> & {
  readied?: ReadiedNow
  hurt: (damage: DamagePart[], name: string) => void
  onItem: (uid: string) => void
  onAttack?: () => void; title: string; /** what these take; "Other" ones take nothing */ kind?: Kind; std?: string[]; list: TabProps['comp']['actions']; open: (t: FeatureTarget) => void
}) {
  const known = (std ?? []).filter((n) => Object.values(reg.glossary).some((g) => g.name === n))
  const acts = useActs({ char, update, reg, comp, roller, onRoll, say, campaign })
  const tips = useRichTip((key) => {
    const at = key.indexOf(':'), k = key.slice(0, at) as Kind, n = key.slice(at + 1), g = Object.values(reg.glossary).find((x) => x.name === n), a = n === 'Attack' || n === 'Opportunity Attack' ? undefined : acts.common(n, k)
    return <TipCard name={n} sub={KIND_NAME[k]} text={g && <RichDoc text={g.short ?? g.description} />} lines={[a?.tip]} from={!a && 'Opens the attack menu'} note={a?.toggles && 'Toggleable'} />
  })
  const minus = (a: Act) => a.end && <button className="act-info" title={`Undo one ${a.name}`} aria-label={`Undo one ${a.name}`} onClick={a.end}>−</button>
  const count = (a: Act) => (a.times > 1 ? ` ×${a.times}` : '')
  /** One of the actions everyone has: its name takes it, and the i opens its rules. */
  const chip = (n: string, k: Kind) => {
    const info = <button className="act-info" aria-label={`${n} rules`} onClick={() => open({ kind: 'feature', name: n })}>i</button>
    if ((n === 'Attack' || n === 'Opportunity Attack') && onAttack) return (
      <span key={n} className="act-chip split"><button {...tips.tip(`${k}:${n}`)} onClick={onAttack}><Icon name="attack" tint={TINTS.attack} /> {n}</button>{info}</span>
    )
    const a = acts.common(n, k)
    return (
      <span key={n} className={`act-chip split ${a.on ? 'on' : ''} ${a.did ? 'did' : ''} ${a.why ? 'blocked' : ''}`}>
        <button {...tips.tip(`${k}:${n}`)} aria-pressed={a.effect ? a.on : undefined} disabled={!!a.why} onClick={a.use}>{a.on || a.did ? '✓ ' : ''}{n}{count(a)}</button>{minus(a)}{info}
      </span>
    )
  }
  /** Getting up, which only shows while you're Prone */
  const standChip = () => {
    const a = acts.stand()
    if (!comp.conditions.some((c) => c.id === 'prone')) return null
    return <span className={`act-chip split ${a.why ? 'blocked' : ''}`}>
      <button title={a.tip} disabled={!!a.why} onClick={a.use}><Icon name="prone" tint={TINTS.common} /> {STAND}</button>
      <button className="act-info" aria-label="Prone rules" onClick={() => open({ kind: 'feature', name: reg.glossary['condition:prone']?.name ?? 'Prone' })}>i</button>
    </span>
  }
  /** Ending your form, where its spell lets you (Animal Shapes) */
  const unform = acts.unform(), unformHere = !!kind && unform?.kind === kind
  const unformChip = () => unform && <span className={`act-chip ${unform.why ? 'blocked' : ''}`}>
    <button title={unform.tip} disabled={!!unform.why} onClick={unform.use}><Icon name="rolePaw" tint={TINTS.common} /> {END_FORM}</button></span>
  const items = powersFor(comp, kind ?? 'other')
  if (!known.length && !list.length && !items.length && !unformHere) return null
  return (
    <section className="act-group">
      <h3 className="s2-sec">{title}</h3>
      {(known.length > 0 || unformHere) && kind && (
        <div className="act-std">
          {known.length > 0 && <strong>{title === 'Reactions' ? 'Reactions everyone has' : 'Actions in combat'}</strong>}
          <div className="act-chips">{known.map((n) => chip(n, kind))}{kind === 'action' && standChip()}{unformHere && unformChip()}</div>
        </div>
      )}
      {readied && <article className="act-entry readied">
        <header><strong className="act-name"><Icon name={readied.icon} tint={readied.tint} /> Readied: <ItemText text={readied.name} /></strong>
          {readied.why && <small className="act-blocked">Can't: {readied.why}</small>}
          <button className="act-use" disabled={!!readied.why} onClick={readied.use}>Use</button><button className="act-use readied-end" onClick={readied.end}>Let it go</button></header>
        {readied.when && <div className="act-text">When {readied.when}</div>}
      </article>}
      {list.map((entry) => {
        const { feature: f, resource: own } = entry, ft = f.feature, a = acts.own(entry, kind)
        return (
          <article key={f.key} className="act-entry">
            <header>
              <button className="linkish act-name" onClick={() => open({ kind: 'feature', name: ft.name, feature: f, resource: own })}>{ft.name}</button>
              {usable(entry, kind) && <>{a.why && <small className="act-blocked">Can't: {a.why}</small>}
                <button className={`act-use ${a.on ? 'on' : ''}`} aria-pressed={a.effect ? a.on : undefined} disabled={a.none || !!a.why} title={a.tip}
                  onClick={a.use}>{a.on ? `✓ ${effectName(reg, a.effect!)}${count(a)}` : a.did ? '✓ Use' : a.others ? 'Use on' : 'Use'}</button>{a.end && <button className="act-use" title={`Undo one ${effectName(reg, a.effect!)}`} aria-label={`Undo one ${effectName(reg, a.effect!)}`} onClick={a.end}>−</button>}</>}
              {ft.use?.resource && a.res && <small className="muted">uses your {a.res.name} ({a.left} left)</small>}
              <small className="muted"><FeatureSource f={f} /></small>
            </header>
            {ft.takes && kind && <div className="act-chips">{ft.takes.map((n) => chip(n, kind))}</div>}
            <div className="act-text"><PartsText parts={featureText(f, comp.features, reg).short} /></div>
            {comp.features.filter((x) => x.feature.trigger?.on === 'use' && x.feature.trigger.of === ft.name && !x.feature.action).map((x) =>
              <div key={x.key} className="act-text act-added"><button className="linkish" onClick={() => open({ kind: 'feature', name: x.feature.name, feature: x })}>+ {x.feature.name}:</button> <PartsText parts={featureText(x, comp.features, reg).short} /></div>)}
            {own && <div className="act-uses"><Pips r={own} char={char} update={update} /><small className="muted">/ {own.reset}</small></div>}
          </article>
        )
      })}
      {items.map((l) => <ItemPowers key={l[0].uid} {...{ char, update, reg, comp, roller, say, onItem, onRoll, hurt, campaign }} list={l} />)}
      {acts.dialog}{tips.layer}
    </section>
  )
}

function FeatureList(props: TabProps) {
  const { comp, reg } = props
  const [editing, setEditing] = useState<string | null>(null), [whole, setWhole] = useState<TabProps['comp']['features'][number] | null>(null)
  if (comp.features.length === 0) return <p className="muted">None yet.</p>
  const groups = new Map<string, typeof comp.features>()
  for (const f of comp.features) groups.set(f.source, [...(groups.get(f.source) ?? []), f])
  // the choices this feature asks for (not ones nested inside an option)
  const choicesOf = (f: TabProps['comp']['features'][number]) => comp.choices.filter((c) => c.choice.choose !== 0 && c.source === f.source && c.feature === f.feature.name && !/\/\d+\//.test(c.key.slice(c.key.lastIndexOf('/choice') + 1)))
  const optName = (c: TabProps['comp']['choices'][number], id: string) => c.options.find((o) => (o.id ?? o.name) === id)?.name ?? id
  return (
    <div className="features">
      {[...groups].map(([src, list]) => (
        <div key={src}>
          <h3 className="s2-sec">{src}</h3>
          {list.map((f) => {
            const text = featureText(f, comp.features, reg), chs = choicesOf(f), own = f.key.startsWith('custom/') ? f.feature : undefined, short = own && inShort(own, reg)
            return (
              <details key={f.key} className="feature">
                <summary>
                  <span>{f.feature.name}</span>
                  {short && <small className="feat-pick">{short}</small>}
                  {chs.map((c) => {
                    const n = c.choice.choose ?? 1, picked = c.selected.map((x) => optName(c, x))
                    return <small key={c.key} className={`feat-pick ${picked.length < n && !c.choice.unlimited ? 'todo' : ''}`}>{picked.length ? picked.join(', ') : c.choice.unlimited ? 'Any to choose' : `${n} to choose`}</small>
                  })}
                  {f.feature.level ? <small className="muted">Level {f.feature.level}</small> : null}
                </summary>
                {text.short.length > 0 && <div className="feat-desc"><PartsText parts={text.short} />{text.more && <button className="small feat-more" onClick={() => setWhole(f)}>Full text</button>}</div>}
                {chs.map((c) => {
                  const fixed = !c.choice.allowDuplicates && !c.choice.unlimited && c.options.length > 0 && c.options.length <= (c.choice.choose ?? 1)
                  return (
                    <div key={c.key} className="feat-choice">
                      <div className="feat-choice-head">
                        <strong>{c.choice.name ?? 'Your choice'}:</strong> {c.selected.length ? c.selected.map((x) => optName(c, x)).join(', ') : <span className="muted">nothing chosen yet</span>}
                        {!fixed && <button className="linkish small" onClick={() => setEditing(editing === c.key ? null : c.key)}>{editing === c.key ? 'Done' : 'Change'}</button>}
                      </div>
                      {editing === c.key && <ChoiceBlock {...props} ch={c} />}
                    </div>
                  )
                })}
                {!text.short.length && chs.length === 0 && <p className="muted small">No description.</p>}
                {own?.id && <OwnFeature {...props} id={own.id} />}
              </details>
            )
          })}
        </div>
      ))}
      {whole && <FeaturePanel {...props} target={{ kind: 'feature', name: whole.feature.name, feature: whole }} onClose={() => setWhole(null)} />}
    </div>
  )
}

/** Reminders: things the sheet can't do for you, in a tab hanging from the top of the screen that opens or hides. */
function Reminders({ comp, readied }: { comp: TabProps['comp']; readied?: ReadiedNow }) {
  const [open, setOpenState] = useState(() => localStorage.getItem('dnd.remindersOpen') === '1')
  const setOpen = (v: boolean) => { setOpenState(v); localStorage.setItem('dnd.remindersOpen', v ? '1' : '0') }
  if (comp.notes.length === 0 && !readied) return null
  const short = (s: string) => s.replace(/^(Effect|Condition): /, '')
  return inBody(<div className={`reminders ${open ? 'open' : ''}`}>
      {open && (
        <div className="reminders-panel">
          <ul>{comp.notes.map((n, i) => <li key={i}><RichText text={n.text} /> <small className="muted">· {short(n.source)}</small></li>)}</ul>
        </div>
      )}
      <div className="reminders-row">{comp.notes.length > 0 && <button className="reminders-tab" onClick={() => setOpen(!open)} aria-expanded={open}>
        Reminders <b>{comp.notes.length}</b> {open ? '▴' : '▾'}
      </button>}
      {readied && <div className="readied-strip" role="status">
        <Icon name={readied.icon} tint={readied.tint} /><span className="readied-what"><b>Readied: <ItemText text={readied.name} /></b>{readied.when && <span> when {readied.when}</span>}</span>
        <button className="on" disabled={!!readied.why} title={readied.why ? `Can't: ${readied.why}` : 'Uses your Reaction'} onClick={readied.use}>Use</button>
        <button className="linkish" aria-label="Let it go" title="Let it go" onClick={readied.end}>✕</button>
      </div>}</div>
    </div>)
}

/**
 * Constitution saves the timeline asks for (going without a Long Rest or food): rolled straight away,
 * shown in the roll log, and a failure adds 1 Exhaustion level.
 */
function DailySaves({ char, comp, update, roller }: { char: TabProps['char']; comp: TabProps['comp']; update: TabProps['update']; roller: Roller }) {
  const list = char.pendingSaves
  useEffect(() => {
    if (!list?.length) return
    let fails = 0
    const notes: string[] = []
    for (const p of list) {
      const t = d20Test(comp, 'normal', comp.stat('save.con'), K.save('con'))
      const dcs = p.tiers ?? [p.dc]
      const dcText = dcs.length > 1 ? `DCs ${dcs.join(', ')}` : `DC ${dcs[0]}`
      const r = rollDice(t.expr, `Constitution save (${dcText}): ${p.why}${t.suffix}`)
      roller.push(r)
      const missed = dcs.filter((dc) => r.total < dc).length
      fails += missed
      notes.push(`${p.why}: Constitution save ${r.total} vs ${dcText}, ${missed ? `failed ${dcs.length > 1 ? `${missed} ` : ''}(+${missed} Exhaustion)` : 'passed'}`)
    }
    for (const n of notes) endNotices.say.add(n)
    update((c) => ({ ...c, pendingSaves: undefined, exhaustion: fails ? clampExh((c.exhaustion ?? 0) + fails, { exhaustionRule: comp.vars('option.exhaustionRule.custom') ? 'custom' : comp.vars('option.exhaustionRule.homebrew') ? 'homebrew' : '', exhLevels: comp.vars('option.exhLevels') }) : c.exhaustion }))
  }, [list, comp, update, roller])
  return null
}
