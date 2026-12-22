import { applyBackground, applyTheme } from './ui/theme'
import { applyDamageColors } from './ui/DmgText'
import { useEffect, useMemo, useState } from 'react'
import { buildRegistry } from './engine/loader'
import { compute } from './engine/compute'
import type { Character, CharacterSettings } from './engine/types'
import { roll, type RollMode, type RollResult } from './engine/dice'
import { heldMode, useHolding } from './ui/rolls'
import { download, newCharacter, useStored, type LocalFile } from './state'
import { getImage, imageIdsIn, putImage, sweepImages } from './engine/images'
import { BuildTab } from './ui/BuildTab'
import { SheetTab } from './ui/SheetTab'
import { HomebrewTab } from './ui/HomebrewTab'
import { DiceLog, QuickDice } from './ui/DiceLog'
import { SettingsTab } from './ui/SettingsTab'
import { StandardPage } from './ui/StandardPage'
import { DEFAULT_QUICK_DICE, seedStandard, settingsOf, viewFor } from './engine/settings'
import { hasStandard, useStandard } from './engine/standard'
import { RichCtx } from './ui/RichText'
import { DEFAULT_RNG, setRng } from './engine/random'
import { AccountPage, ConflictDialog, OnlineNotices, SavedChip } from './ui/AccountPage'
import { deleting, linked } from './online/session'
import { campaignOf, sheetRegistry, useCampaigns } from './online/campaigns'
import { setCurrencies } from './engine/coins'
import { CampaignsPage, type CampaignsProps } from './ui/CampaignsPage'
import { Mismatches, PartyBar } from './ui/PartyBar'
import { PartyCasts } from './ui/PartyCasts'
import { PartyRestPrompt } from './ui/PartyTime'
import { PartyToasts } from './ui/PartyHistory'
import { joinCode } from './online/join'
import { ifUnlocked } from './online/lock'
import { ItemNamesCtx, useItemNames } from './ui/ItemText'

type Tab = 'sheet' | 'build' | 'settings' | 'homebrew' | 'standard' | 'account' | 'campaigns'


export interface Roller {
  mode: RollMode
  roll: (expr: string, label: string) => void
  /** roll straight away, whatever the 'clicking a roll' setting says (the roll panel's own Roll button) */
  rollNow: (expr: string, label: string) => void
  /** put a roll in the roll panel, ready to roll, whatever the 'clicking a roll' setting says */
  prepare: (expr: string, label: string) => void
  /** Add an already-made roll to the log (e.g. a crit under a house rule). */
  push: (r: RollResult) => void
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
  const [tab, setTab] = useState<Tab>(() => (joinCode() ? 'account' : 'build'))
  const [menu, setMenu] = useState(false)
  const [mode, setMode] = useState<RollMode>('normal')
  const holding = useHolding()   // Shift / Ctrl held: the toggle shows what a click will roll with
  const [rolls, setRolls] = useState<RollResult[]>([])
  // unsaved Settings edits, per character
  const [drafts, setDrafts] = useState<Record<string, CharacterSettings>>({})

  const char = chars.find((c) => c.id === activeId) ?? chars[0]
  // in a campaign, a character uses the campaign's homebrew and required rules instead of this browser's homebrew
  const party = useCampaigns(), campaign = campaignOf(char?.id, party)
  const reg = campaign?.full ? sheetRegistry(campaign, party.ids[char!.id]) : ownReg
  const [campaignAt, setCampaignAt] = useState<CampaignsProps['start'] & { n: number }>()
  const openCampaign = (at?: CampaignsProps['start']) => { setCampaignAt(at && { ...at, n: Date.now() }); setTab('campaigns') }
  // standard settings: re-render when they change; created from the current character the first time
  const standard = useStandard()
  useEffect(() => { if (!hasStandard()) setChars((cs) => seedStandard(cs, char, ownReg)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const update = (fn: (c: Character) => Character) =>
    setChars((cs) => cs.map((c) => (c.id === char?.id ? fn(structuredClone(c)) : c)))

  // content from books switched off in this character's settings is hidden everywhere
  const view = useMemo(() => (char ? viewFor(reg, settingsOf(char, reg)) : reg), [char, reg, standard])
  const comp = useMemo(() => (char ? compute(char, view) : null), [char, view, standard])
  const itemNames = useItemNames(view, char)
  const rng = char ? settingsOf(char, reg).rng : DEFAULT_RNG
  setRng(rng)
  if (char) setCurrencies(settingsOf(char, reg).currencyDefs, settingsOf(char, reg).currencyLook)
  applyDamageColors(char ? settingsOf(char, reg).damageColors : {})
  applyTheme(char ? settingsOf(char, reg).themeColors : (standard?.themeColors ?? {}))
  applyBackground(char ? settingsOf(char, reg).sheetBackground : standard?.sheetBackground, char ? settingsOf(char, reg).themeColors : (standard?.themeColors ?? {}))
  document.documentElement.style.setProperty('--effect-color', (char && settingsOf(char, reg).historyColors.effectName) || '#c69cff')

  // every roll goes to the dice log, and is announced so the character's history can record it
  const addRoll = (res: RollResult) => {
    setRolls((r) => [res, ...r].slice(0, 50))
    window.dispatchEvent(new CustomEvent('dnd-roll', { detail: res }))
  }
  // with "set it up in the roll panel" on, clicking a roll fills in the panel instead of rolling
  const [pending, setPending] = useState<{ expr: string; label: string; seq: number } | null>(null)
  const prepare = char ? settingsOf(char, reg).rollClick === 'prepare' : false
  const roller: Roller = {
    // Shift-click rolls with Advantage, Ctrl-click (or ⌘ / Alt) with Disadvantage, whatever the toggle says
    get mode() { return heldMode() ?? mode },
    roll: (expr, label) => (prepare ? setPending({ expr, label, seq: Date.now() }) : addRoll(roll(expr, label))),
    rollNow: (expr, label) => addRoll(roll(expr, label)),
    prepare: (expr, label) => setPending({ expr, label, seq: Date.now() }),
    push: (res) => addRoll(res),
  }

  const setDraft = (d: CharacterSettings | null) => char && setDrafts((all) => {
    const next = { ...all }
    if (d) next[char.id] = d
    else delete next[char.id]
    return next
  })

  const create = () => {
    const c = newCharacter(abilityIds)
    setChars((cs) => [...cs, c])
    setActiveId(c.id)
    setTab('build')
  }
  const remove = () => {
    if (!char) return
    const online = linked(char.id)
    const also = online === 'yes' ? ' Its online copy and older versions are deleted too. Other computers it was open on keep their copy.'
      : online === 'elsewhere' ? " It's also saved online in an account you're not signed in to, and that copy stays." : ''
    if (!confirm(`Delete ${char.name}? This cannot be undone.${also}`)) return
    deleting(char.id)
    setChars((cs) => cs.filter((c) => c.id !== char.id))
    setActiveId(null)
  }
  const importChar = async (file: File) => {
    try {
      const c = JSON.parse(await file.text()) as Character & { images?: Record<string, string> }
      if (c.images) { for (const [id, url] of Object.entries(c.images)) await putImage(id, url); delete c.images }
      c.id = Math.random().toString(36).slice(2, 10)
      // a character from elsewhere keeps the settings it came with
      if (c.settings && c.ownRules === undefined) { c.ownRules = true; c.ownDisplay = true }
      setChars((cs) => [...cs, c])
      setActiveId(c.id)
    } catch (e) {
      alert(`Could not import: ${(e as Error).message}`)
    }
  }

  return (
    <div className="app">
      {saveError && <div className="save-error" role="alert">Your changes could not be saved in this browser ({saveError}). The browser's storage may be full: export your characters to keep them safe, then remove anything you don't need. <button className="linkish" onClick={() => setSaveError(null)}>Dismiss</button></div>}
      <OnlineNotices />
      <ConflictDialog />
      <PartyToasts />
      <header className="topbar">
        <strong className="brand">Homebrew Builder</strong>
        <select value={char?.id ?? ''} onChange={(e) => setActiveId(e.target.value)}>
          {chars.length === 0 && <option value="">No characters</option>}
          {chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {char && <SavedChip id={char.id} open={() => setTab('account')} />}
        <button onClick={create}>+ New</button>
        {char && <button onClick={async () => {
          // pictures live outside the character: put the ones it uses in the file
          const text = JSON.stringify(char)
          const images: Record<string, string> = {}
          const pt = char.portrait, sb = settingsOf(char, reg).sheetBackground
          for (const id of [...imageIdsIn(text), ...[pt?.img, pt?.orig, sb.img, sb.orig].filter((x): x is string => !!x)]) { const v = await getImage(id); if (v) images[id] = v }
          download(`${char.name}.json`, JSON.stringify(Object.keys(images).length ? { ...char, images } : char, null, 2))
        }}>Export</button>}
        <label className="button">Import<input type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && importChar(e.target.files[0])} /></label>
        {char && <button className="danger" onClick={remove}>Delete</button>}
        <span className="spacer" />
        <div className="seg" title="Applies to every d20 roll">
          {(['disadvantage', 'normal', 'advantage'] as RollMode[]).map((m) => (
            <button key={m} className={`${(holding ?? mode) === m ? 'on' : ''} ${holding === m ? 'held' : ''}`} onClick={() => setMode(m)}>
              {m === 'normal' ? 'Normal' : m === 'advantage' ? 'Adv' : 'Dis'}
            </button>
          ))}
        </div>
        <div className="app-menu">
          <button className={`menu-btn ${menu || tab === 'homebrew' || tab === 'standard' || tab === 'account' || tab === 'campaigns' ? 'on' : ''}`} aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            ☰{ownReg.errors.length > 0 && <span className="badge">{ownReg.errors.length}</span>}
          </button>
          {menu && (
            <>
              <div className="menu-backdrop" onClick={() => setMenu(false)} />
              <div className="menu-pop" role="menu">
                <button role="menuitem" className={tab === 'standard' ? 'on' : ''} onClick={() => { setTab('standard'); setMenu(false) }}>
                  <strong>Standard settings & rules</strong><small>Shared by every character that doesn't have its own</small>
                </button>
                <button role="menuitem" className={tab === 'homebrew' ? 'on' : ''} onClick={() => { setTab('homebrew'); setMenu(false) }}>
                  <strong>Homebrew {ownReg.errors.length > 0 && <span className="badge">{ownReg.errors.length}</span>}</strong><small>Your own content files</small>
                </button>
                <button role="menuitem" className={tab === 'campaigns' ? 'on' : ''} onClick={() => { openCampaign(); setMenu(false) }}>
                  <strong>Campaigns</strong><small>Play with friends, or run a game as DM</small>
                </button>
                <button role="menuitem" className={tab === 'account' ? 'on' : ''} onClick={() => { setTab('account'); setMenu(false) }}>
                  <strong>Account & online saves</strong><small>Use your characters on other computers</small>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <nav className="tabs">
        {(['settings', 'build', 'sheet'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
            {t === 'build' && char && drafts[char.id] && <span className="badge" title="Unsaved rule changes">•</span>}
          </button>
        ))}
      </nav>

      <ItemNamesCtx.Provider value={itemNames}>
      <RichCtx.Provider value={{ reg: view, comp: comp ?? undefined, roll: roller.roll, bookText: char ? !settingsOf(char, reg).liveValues : false }}>
      {campaign && (tab === 'sheet' || tab === 'build') && <PartyBar campaign={campaign} open={(character) => openCampaign({ id: campaign.id, character })} openHistory={() => openCampaign({ id: campaign.id, part: 'history' })} />}
      {campaign && char && comp && reg.party && (tab === 'sheet' || tab === 'build') && <PartyCasts key={char.id} campaign={campaign} reg={view} caster={{ char, comp }} roller={roller} />}
      {campaign && char && comp && (tab === 'sheet' || tab === 'build') && <PartyRestPrompt key={`rest-${char.id}`} campaign={campaign} reg={view} {...{ char, comp, roller, update }} />}
      <main>
        {campaign && char && (tab === 'sheet' || tab === 'build') && <Mismatches char={char} reg={reg} ownReg={ownReg} />}
        {tab === 'homebrew' ? (
          <HomebrewTab reg={ownReg} files={homebrew} setFiles={setHomebrew} />
        ) : tab === 'standard' ? (
          <StandardPage reg={ownReg} />
        ) : tab === 'account' ? (
          <AccountPage chars={chars} />
        ) : tab === 'campaigns' ? (
          <CampaignsPage key={campaignAt?.n} chars={chars} homebrew={homebrew} roller={roller} start={campaignAt} openAccount={() => setTab('account')} openOwn={(id) => { setActiveId(id); setTab('sheet') }} />
        ) : !char || !comp ? (
          <div className="empty">
            <p>No character yet.</p>
            <button onClick={create}>Create a character</button>
          </div>
        ) : tab === 'build' ? (
          <BuildTab char={char} update={update} reg={view} comp={comp} rulesDirty={!!drafts[char.id]}
            rulesPage={<SettingsTab mode="rules" char={char} update={update} reg={view} fullReg={reg} comp={comp}
              draft={drafts[char.id] ?? null} setDraft={setDraft} />} />
        ) : tab === 'sheet' ? (
          <SheetTab char={char} update={update} reg={view} comp={comp} roller={roller} />
        ) : (
          <SettingsTab mode="cosmetic" char={char} update={update} reg={view} fullReg={reg} comp={comp}
            draft={drafts[char.id] ?? null} setDraft={setDraft} />
        )}
      </main>

      <QuickDice roller={roller} dice={char ? settingsOf(char, reg).quickDice : [...DEFAULT_QUICK_DICE]} />
      <DiceLog rolls={rolls} pending={pending} roller={roller} critRange={comp?.stat('critRange') ?? 20} />
      </RichCtx.Provider>
      </ItemNamesCtx.Provider>
    </div>
  )
}
