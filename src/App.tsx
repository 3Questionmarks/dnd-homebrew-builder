import { setRuneLook } from './ui/spells/runeLook'
import { tempStarted } from './engine/tempGiven'
import { SheetFight } from './ui/Fight'
import { OwnPartyQuests } from './ui/PartyQuests'
import { applyBackground, applyTheme } from './ui/theme'
import { applyUiColours, lookOnTheme, paintSheet } from './ui/uiColours'
import { applyDamageColors } from './ui/DmgText'
import { useEffect, useMemo, useState } from 'react'
import { buildRegistry } from './engine/loader'
import { compute } from './engine/compute'
import type { Character, CharacterSettings } from './engine/types'
import { roll, type RollMode, type RollResult } from './engine/dice'
import { heldMode, useHolding } from './ui/rolls'
import { download, newCharacter, uid, useStored, type LocalFile } from './state'
import { getImage, imageIdsIn, putImage, sweepImages } from './engine/images'
import { dicePictures } from './engine/diceLook'
import { AskPopup, ask, tell } from './ui/Ask'
import { BuildTab } from './ui/BuildTab'
import { SheetTab } from './ui/SheetTab'
import { HomebrewTab } from './ui/HomebrewTab'
import { DiceLog, QuickDice } from './ui/DiceLog'
import { SettingsTab, settingsPart } from './ui/SettingsTab'
import { StandardPage } from './ui/StandardPage'
import { dayOf, hoursIn, yearDays } from './engine/calendar'
import { setDayHours, setYear } from './engine/timed'
import { fitRules } from './engine/clock'
import { seedStandard, settingsOf, standardSettings, viewFor } from './engine/settings'
import { hasStandard, useStandard } from './engine/standard'
import { DrawNotice, DrawWatch } from './ui/DeckWatch'
import { RichCtx } from './ui/RichText'
import { setRng } from './engine/random'
import { AccountPage, ConflictDialog, OnlineNotices, SavedChip } from './ui/AccountPage'
import { deleting, linked } from './online/session'
import { campaignOf, campaignRegistry, sheetRegistry, useCampaigns } from './online/campaigns'
import { setRollAs, type OthersRoll } from './online/party'
import { rollerOn } from './online/rollTo'
import { rollDice, rollOthers, setDice, warmDice } from './dice3d'
import { useOwnCampaigns, useSeen } from './online/view'
import { setCurrencies } from './engine/coins'
import { CampaignsPage } from './ui/CampaignsPage'
import { CharacterFace, CharactersPage } from './ui/CharactersPage'
import { NewCharacter } from './ui/NewCharacter'
import { HomePage } from './ui/HomePage'
import { HostPage } from './ui/HostPage'
import { Jukebox } from './ui/Jukebox'
import { MyMusic } from './ui/Music'
import { Link } from './ui/Link'
import { ReportsPage } from './ui/ReportsPage'
import { RulesPage } from './ui/RulesPage'
import { TopNav } from './ui/TopNav'
import { SITE_NAME } from './site'
import { go, useRoute, type Page } from './route'
import { Mismatches, PartyBar } from './ui/PartyBar'
import { PartyCasts } from './ui/PartyCasts'
import { GroupPrompts, SheetGroup } from './ui/PartyGroups'
import { PartyRestPrompt } from './ui/PartyTime'
import { DowntimeBars } from './ui/Downtime'
import { RestAsked, RestBars, RestDone } from './ui/Rest'
import { GiftMenu, GiftNotice } from './ui/GiftMenu'
import { TimeAsksMenu, TimeNotice } from './ui/TimeAsks'
import { RollCards } from './ui/RollAsked'
import { NoticeTray } from './ui/Notices'
import { ViewBanner } from './ui/ViewAs'
import { ifUnlocked } from './online/lock'
import { ItemNamesCtx, useItemNames } from './ui/ItemText'

/** A character's own pages. */
const TABS = ['settings', 'build', 'sheet'] as const
const TITLES: Record<Page, string> = { home: '', characters: 'My characters', campaigns: 'My campaigns', rules: 'Rules', homebrew: 'Homebrew', settings: 'Settings', host: 'Host your own copy', profile: 'Profile', reports: 'Reports', music: 'My music' }

export interface Roller {
  mode: RollMode
  roll: (expr: string, label: string) => void
  /** roll straight away, whatever the 'clicking a roll' setting says (the roll panel's own Roll button) */
  rollNow: (expr: string, label: string) => void
  /** put a roll in the roll panel, ready to roll, whatever the 'clicking a roll' setting says */
  prepare: (expr: string, label: string) => void
  /** Add an already-made roll to the log (e.g. a crit under a house rule). */
  push: (r: RollResult) => void
  /** The last D20 Test rolled. */
  last: () => RollResult | undefined
}

export default function App() {
  const [homebrew, setHomebrew] = useStored<LocalFile[]>('homebrew', [])
  const ownReg = useMemo(() => buildRegistry(homebrew), [homebrew])
  const abilityIds = ownReg.rules.abilities.map((a) => a.id)

  const [chars, setChars] = useStored<Character[]>('chars', [])
  const [saveError, setSaveError] = useState<string | null>(null)
  useEffect(() => { const on = (e: Event) => setSaveError((e as CustomEvent<string>).detail || 'storage full'); window.addEventListener('dnd-save-failed', on); return () => window.removeEventListener('dnd-save-failed', on) }, [])
  // clear pictures nothing uses any more, soon after opening and every 10 minutes; never once a save has failed
  // (the saved data might then be missing a picture that's still in use)
  useEffect(() => {
    let failed = false
    const fail = () => { failed = true }
    window.addEventListener('dnd-save-failed', fail)
    const run = () => { if (!failed) ifUnlocked(sweepImages).catch(() => {}) }
    const t0 = setTimeout(run, 30_000), t = setInterval(run, 10 * 60_000)
    return () => { clearTimeout(t0); clearInterval(t); window.removeEventListener('dnd-save-failed', fail) }
  }, [])
  const [activeId, setActiveId] = useStored<string | null>('active', null)
  const { page, parts } = useRoute()
  const [mode, setMode] = useState<RollMode>('normal')
  const holding = useHolding()   // Shift / Ctrl held: the toggle shows what a click will roll with
  const [rolls, setRolls] = useState<RollResult[]>([])
  // unsaved Settings edits, per character
  const [drafts, setDrafts] = useState<Record<string, CharacterSettings>>({})

  // a character is only open on its own pages; everywhere else the general settings decide how things look and roll
  const char = page === 'characters' && parts[0] ? chars.find((c) => c.id === parts[0]) : undefined
  const last = chars.find((c) => c.id === activeId) ?? chars[0]
  const tab = TABS.find((t) => t === parts[1]) ?? 'sheet'
  const opened = char?.id
  useEffect(() => { if (opened) setActiveId(opened) }, [opened, setActiveId])
  // in a campaign, a character uses the campaign's homebrew and required rules instead of this browser's homebrew
  const party = useOwnCampaigns(), campaign = campaignOf(char?.id, party)
  const reg = campaign?.full ? sheetRegistry(campaign, party.ids[char!.id]) : ownReg
  const regFor = (c: Character) => { const its = campaignOf(c.id, party); return its?.full ? campaignRegistry(its) : ownReg }
  // standard settings: re-render when they change; created from the current character the first time
  const standard = useStandard()
  useEffect(() => { if (!hasStandard()) setChars((cs) => seedStandard(cs, last, ownReg)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const update = (fn: (c: Character) => Character) =>
    setChars((cs) => cs.map((c) => (c.id === char?.id ? tempStarted(c, fn(structuredClone(c)), regFor(c)) : c)))

  // the length of a day may have changed in the rules since this character was last open
  const fitted = char && (!campaign || campaign.full) ? dayOf(fitRules(char, reg)) : undefined
  useEffect(() => { if (char && fitted !== undefined && fitted !== dayOf(char)) update((c) => fitRules(c, reg)) }, [char?.id, fitted]) // eslint-disable-line react-hooks/exhaustive-deps

  // content from books switched off in this character's settings is hidden everywhere
  const view = useMemo(() => (char ? viewFor(reg, settingsOf(char, reg)) : reg), [char, reg, standard])
  const comp = useMemo(() => (char ? paintSheet(compute(char, view), settingsOf(char, view)) : null), [char, view, standard])
  const itemNames = useItemNames(view, char)
  // on a campaign's pages, rolls and money follow the rules that campaign requires
  const pageCampaign = page === 'campaigns' ? party.campaigns.find((c) => c.id === parts[0]) : undefined
  // who the rolls made here are sent as
  const seenCampaign = useSeen(useCampaigns().campaigns.find((c) => c.id === pageCampaign?.id)), rollCampaign = char ? campaign : seenCampaign
  const rollAs = rollerOn(rollCampaign, char && party.ids[char.id], last && party.ids[last.id]), rollFrom = rollAs?.campaign, rollBy = rollAs?.character ?? null
  useEffect(() => { setRollAs(rollFrom ? { campaign: rollFrom, character: rollBy } : null); return () => setRollAs(null) }, [rollFrom, rollBy])
  const look = lookOnTheme(char ? settingsOf(char, reg) : standardSettings(pageCampaign?.full ? campaignRegistry(pageCampaign) : ownReg))
  setRng(look.rng)
  setCurrencies(look.currencyDefs, look.currencyLook)
  setDayHours(hoursIn(look.calendar))
  setYear(yearDays(look.calendar), look.calendar.months.length)
  applyDamageColors(look.damageColors)
  applyTheme(look.themeColors)
  applyUiColours(look.uiColors, look.themeColors, look.plainIcons)
  setRuneLook(look.spellRunes, look.runeStyle)
  applyBackground(look.sheetBackground, look.themeColors)
  setDice(look.dice, look.themeColors, comp?.stat('critRange') ?? 20)
  document.documentElement.style.setProperty('--effect-color', look.historyColors.effectName)
  const title = [char ? char.name : pageCampaign ? pageCampaign.name : TITLES[page], SITE_NAME].filter(Boolean).join(' · ')
  useEffect(() => { document.title = title }, [title])

  // every roll goes to the dice log, and is announced so the character's history can record it
  const addRoll = (res: RollResult) => {
    rollDice(res)
    setRolls((r) => [res, ...r].slice(0, 50))
    window.dispatchEvent(new CustomEvent('dnd-roll', { detail: res }))
  }
  // other players' rolls in the campaign on screen, unless this player would rather not see theirs
  const watched = rollCampaign?.id
  useEffect(() => {
    const on = (e: Event) => {
      const by = new Map<string, OthersRoll[]>()
      for (const r of (e as CustomEvent<OthersRoll[]>).detail) if (r.campaign === watched) by.set(r.who, [...(by.get(r.who) ?? []), r])
      for (const [who, rolls] of by) rollOthers(who, rolls.map((r) => r.data))
    }
    window.addEventListener('dnd-others-roll', on)
    return () => window.removeEventListener('dnd-others-roll', on)
  }, [watched])
  const canRoll = !!(char || pageCampaign), dice3d = look.dice.on
  useEffect(() => {
    if (!canRoll || !dice3d) return
    const t = setTimeout(warmDice, 1500)
    return () => clearTimeout(t)
  }, [canRoll, dice3d])
  // with "set it up in the roll panel" on, clicking a roll fills in the panel instead of rolling
  const [pending, setPending] = useState<{ expr: string; label: string; seq: number } | null>(null)
  const prepare = look.rollClick === 'prepare'
  const roller: Roller = {
    // Shift-click rolls with Advantage, Ctrl-click (or ⌘ / Alt) with Disadvantage, whatever the toggle says
    get mode() { return heldMode() ?? mode },
    roll: (expr, label) => (prepare ? setPending({ expr, label, seq: Date.now() }) : addRoll(roll(expr, label))),
    rollNow: (expr, label) => addRoll(roll(expr, label)),
    prepare: (expr, label) => setPending({ expr, label, seq: Date.now() }),
    push: (res) => addRoll(res),
    last: () => rolls.find((r) => r.natural !== undefined),
  }

  const setDraft = (d: CharacterSettings | null) => char && setDrafts((all) => {
    const next = { ...all }
    if (d) next[char.id] = d
    else delete next[char.id]
    return next
  })

  // the menu that asks for a name, species and class; it offers what a new character could pick in the Builder
  const [creating, setCreating] = useState<Character | null>(null)
  const newReg = useMemo(() => (creating ? viewFor(ownReg, settingsOf(creating, ownReg)) : ownReg), [creating, ownReg, standard])
  const create = () => setCreating(newCharacter(abilityIds))
  const createFrom = (c: Character) => {
    setCreating(null)
    setChars((cs) => [...cs, c])
    go('characters', c.id, 'build')
  }
  const copy = (c: Character) => setChars((cs) => [...cs, { ...structuredClone(c), id: uid(), name: `${c.name} (copy)` }])
  const remove = async (c: Character) => {
    const online = linked(c.id)
    const also = online === 'yes' ? ' Its online copy and backups are deleted too. Other computers it was open on keep their copy.'
      : online === 'elsewhere' ? " It's also saved online in an account you're not signed in to, and that copy stays." : ''
    const its = online === 'yes' && campaignOf(c.id, party)
    if (!await ask({ title: `Delete ${c.name || 'this character'}?`, yes: 'Delete character', danger: true, typeName: c.name,
      body: <><CharacterFace char={c} reg={regFor(c)} /><p>This can't be undone.{also}{its && ` It also leaves ${its.name}.`}</p></> })) return
    deleting(c.id)
    setChars((cs) => cs.filter((x) => x.id !== c.id))
    setActiveId((id) => (id === c.id ? null : id))
  }
  const exportChar = async (c: Character) => {
    // pictures live outside the character: put the ones it uses in the file
    const images: Record<string, string> = {}
    const pt = c.portrait, sb = settingsOf(c, regFor(c)).sheetBackground
    for (const id of [...imageIdsIn(JSON.stringify(c)), ...[pt?.img, pt?.orig, sb.img, sb.orig, ...dicePictures(settingsOf(c, regFor(c)).dice, true)].filter((x): x is string => !!x)]) { const v = await getImage(id); if (v) images[id] = v }
    download(`${c.name}.json`, JSON.stringify(Object.keys(images).length ? { ...c, images } : c, null, 2))
  }
  const importChar = async (file: File) => {
    try {
      const c = JSON.parse(await file.text()) as Character & { images?: Record<string, string> }
      if (c.images) { for (const [id, url] of Object.entries(c.images)) await putImage(id, url); delete c.images }
      c.id = uid()
      // a character from elsewhere keeps the settings it came with
      if (c.settings && c.ownRules === undefined) { c.ownRules = true; c.ownDisplay = true }
      setChars((cs) => [...cs, c])
      go('characters', c.id, 'sheet')
    } catch (e) {
      void tell("That file couldn't be imported", <p>{(e as Error).message}</p>)
    }
  }
  const playing = char && comp && tab !== 'settings'

  return (
    <>
    <TopNav page={page} errors={ownReg.errors.length} />
    <div className={`app ${char || (pageCampaign && parts[2]) ? 'with-sheet' : ''}`}>
      {saveError && <div className="save-error" role="alert">Your changes could not be saved in this browser ({saveError}). The browser's storage may be full: export your characters to keep them safe, then remove anything you don't need. <button className="linkish" onClick={() => setSaveError(null)}>Dismiss</button></div>}
      <OnlineNotices />
      <ConflictDialog />
      <AskPopup />
      {creating && <NewCharacter blank={creating} reg={newReg} create={createFrom} close={() => setCreating(null)} />}
      <NoticeTray tray="party"><GiftNotice /><TimeNotice /><DrawNotice openSheet={(id) => go('characters', id, 'sheet')} /><RollCards open={tab === 'sheet' ? char?.id : undefined} openSheet={(id) => go('characters', id, 'sheet')} /></NoticeTray>
      <GiftMenu />
      <TimeAsksMenu />
      <Jukebox campaign={rollCampaign?.id} on={look.jukebox} />
      <RestAsked openSheet={(id) => go('characters', id, 'sheet')} />
      {char && (
        <header className="charbar">
          <Link to={['characters']} className="crumb">‹ My characters</Link>
          <select aria-label="Character" value={char.id} onChange={(e) => go('characters', e.target.value, tab)}>
            {chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <SavedChip id={char.id} open={() => go('profile')} />
          <nav className="tabs" aria-label="Character pages">
            {TABS.map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => go('characters', char.id, t)}>
                {t[0].toUpperCase() + t.slice(1)}
                {t === 'build' && drafts[char.id] && <span className="badge" title="Unsaved rule changes">•</span>}
              </button>
            ))}
          </nav>
          <span className="spacer" />
          <button onClick={() => void exportChar(char)}>Export</button>
          <RollModes mode={mode} setMode={setMode} holding={holding} />
        </header>
      )}

      <ItemNamesCtx.Provider value={itemNames}>
      <RichCtx.Provider value={{ reg: view, comp: comp ?? undefined, roll: roller.roll, bookText: !look.liveValues }}>
      {campaign && playing && <ViewBanner campaign={campaign} />}
      {campaign && playing && <PartyBar campaign={campaign} reg={view} settings={look} character={party.ids[char.id]} open={(character) => go('campaigns', campaign.id, 'party', character)} openHistory={() => go('campaigns', campaign.id, 'history')}><SheetGroup key={char.id} campaign={campaign} character={party.ids[char.id]} /></PartyBar>}
      {campaign && playing && reg.party && <PartyCasts key={char.id} campaign={campaign} reg={view} caster={{ char, comp }} roller={roller} />}
      {campaign && playing && <OwnPartyQuests key={`quests-${char.id}`} campaign={campaign} char={char} update={update} />}
      {campaign && playing && <SheetFight key={`fight-${char.id}`} campaign={campaign} char={char} character={party.ids[char.id]} roller={roller} />}
      {campaign && playing && <GroupPrompts campaign={campaign} />}
      {campaign && playing && <PartyRestPrompt key={`rest-${char.id}`} campaign={campaign} reg={view} {...{ char, comp, roller, update }} />}
      {campaign && playing && <RestBars key={`rests-${char.id}`} campaign={campaign} sheet={{ char, comp, roller, update, reg: view }} />}
      {campaign && playing && <RestDone char={char} />}
      {playing && <DowntimeBars key={`days-${char.id}`} char={char} update={update} reg={view} campaign={campaign} />}
      <DrawWatch />
      <main className={char ? undefined : 'page'}>
        {campaign && playing && <Mismatches char={char} reg={reg} ownReg={ownReg} />}
        {page === 'home' ? (
          <HomePage chars={chars} last={last} regFor={regFor} create={create} />
        ) : page === 'host' ? (
          <HostPage />
        ) : page === 'homebrew' ? (
          <HomebrewTab reg={ownReg} files={homebrew} setFiles={setHomebrew} part={parts[0]} />
        ) : page === 'settings' ? (
          <StandardPage reg={ownReg} sample={last && { char: last, reg: regFor(last) }} part={parts[0] === 'rules' ? 'rules' : settingsPart(parts[0])} setPart={(p) => go('settings', p === 'cosmetic' ? undefined : p)} />
        ) : page === 'profile' ? (
          <AccountPage chars={chars} regFor={regFor} />
        ) : page === 'music' ? (
          <MyMusic />
        ) : page === 'reports' ? (
          <ReportsPage />
        ) : page === 'rules' ? (
          <RulesPage reg={ownReg} homebrew={homebrew} section={parts[0]} entry={parts[1]} />
        ) : page === 'campaigns' ? (
          <>
            {pageCampaign && <div className="roll-modes"><RollModes mode={mode} setMode={setMode} holding={holding} /></div>}
            <CampaignsPage chars={chars} change={(id, fn) => setChars((cs) => cs.map((c) => (c.id === id ? fn(structuredClone(c)) : c)))} homebrew={homebrew} roller={roller} at={parts[0]} part={parts[1]} character={parts[2]} />
          </>
        ) : !parts[0] ? (
          <CharactersPage {...{ chars, regFor, create, importChar, copy }} remove={(c) => void remove(c)} exportChar={(c) => void exportChar(c)} />
        ) : !char || !comp ? (
          <section className="card empty">
            <p>This character isn't in this browser.</p>
            <p className="muted">It may have been deleted, or be saved online in an account you're not signed in to.</p>
            <Link to={['characters']}>See my characters</Link>
          </section>
        ) : tab === 'build' ? (
          <BuildTab char={char} update={update} reg={view} comp={comp} rulesDirty={!!drafts[char.id]}
            rulesPage={<SettingsTab mode="rules" char={char} update={update} reg={view} fullReg={reg} comp={comp}
              draft={drafts[char.id] ?? null} setDraft={setDraft} />} />
        ) : tab === 'sheet' ? (
          <SheetTab char={char} update={update} reg={view} comp={comp} roller={roller} />
        ) : (
          <SettingsTab mode={settingsPart(parts[2])} setPart={(p) => go('characters', char.id, 'settings', p === 'cosmetic' ? undefined : p)} char={char} update={update} reg={view} fullReg={reg} comp={comp}
            draft={drafts[char.id] ?? null} setDraft={setDraft} />
        )}
      </main>

      {(char || pageCampaign) && <>
        <QuickDice roller={roller} dice={look.quickDice} />
        <DiceLog rolls={rolls} pending={pending} roller={roller} critRange={comp?.stat('critRange') ?? 20} sendTo={rollAs && rollCampaign && { campaign: rollCampaign, as: rollAs }} />
      </>}
      </RichCtx.Provider>
      </ItemNamesCtx.Provider>
    </div>
    </>
  )
}

/** Advantage or Disadvantage on every d20 roll. */
function RollModes({ mode, setMode, holding }: { mode: RollMode; setMode: (m: RollMode) => void; holding: RollMode | null | undefined }) {
  return (
    <div className="seg" title="Applies to every d20 roll">
      {(['disadvantage', 'normal', 'advantage'] as RollMode[]).map((m) => (
        <button key={m} className={`${(holding ?? mode) === m ? 'on' : ''} ${holding === m ? 'held' : ''}`} onClick={() => setMode(m)}>
          {m === 'normal' ? 'Normal' : m === 'advantage' ? 'Adv' : 'Dis'}
        </button>
      ))}
    </div>
  )
}
