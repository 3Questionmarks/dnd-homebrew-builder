import { offSummary } from './Sources'
import { useEffect, useMemo, useState } from 'react'
import type { Roller } from '../App'
import { allRules, RULE_GROUPS, ruleName, rulesUnder, type CampaignRules } from '../engine/campaignRules'
import { setCurrencies, walletCp } from '../engine/coins'
import { compute } from '../engine/compute'
import { signed } from '../engine/dice'
import { homebrewEntries } from '../engine/homebrew'
import { lendImage } from '../engine/images'
import { buildRegistry, type LocalFile } from '../engine/loader'
import { settingsOf, viewFor } from '../engine/settings'
import { getStandard, pick } from '../engine/standard'
import type { AbilityDef, Character, CharacterSettings, Registry } from '../engine/types'
import type { Units } from '../engine/units'
import { campaignRegistry, useCampaigns, type Campaign, type CampaignHomebrew, type Member, registryFor } from '../online/campaigns'
import { HAS_ACCOUNTS } from '../online/config'
import { createCampaign, decideHomebrew, deleteCampaign, findCampaign, getPartyPicture, joinCampaign, leaveCampaign, markSeen, newInvite, removeHomebrew, saveCampaign, savePartyTime, setDmAt, setLooking, setPrefs, setVisibility, submitHomebrew, unread, useParty } from '../online/party'
import { SECTIONS, type Who } from '../online/sections'
import { addCoins, coinsAt, may, stashOf, whoMay } from '../online/stash'
import { onlineState, saveOnline, useOnline } from '../online/session'
import { homebrewSeen, useSeen } from '../online/view'
import { go } from '../route'
import { newCharacter } from '../state'
import { NoAccounts } from './HostPage'
import { CampaignSettings } from './CampaignSettings'
import { Cp } from './Coin'
import { Link } from './Link'
import { GiftsFrom } from './Gifts'
import { PartyCasts } from './PartyCasts'
import { PartyHistory, PopupChoice } from './PartyHistory'
import { PartyQuests } from './PartyQuests'
import { PartyRoles } from './PartyRoles'
import { PartySheet } from './PartySheet'
import { CoinList, PartyInventory, useCampaignView } from './PartyStash'
import { PartyTimePage } from './PartyTime'
import { SettingsTab } from './SettingsTab'
import { ask } from './Ask'
import { askLeave } from './askLeave'
import { usePicture } from './usePicture'
import { useTask } from './useTask'
import { GroupPrompts } from './PartyGroups'
import { RestBars } from './Rest'
import { ViewBanner, ViewSwitch } from './ViewAs'

const PARTS = ['party', 'inventory', 'time', 'quests', 'roles', 'settings', 'rules', 'homebrew', 'history', 'manage'] as const
type Part = (typeof PARTS)[number]
export interface CampaignsProps { chars: Character[]; homebrew: LocalFile[]; roller: Roller; /** the campaign open, its part and the sheet open in it (from the address) */ at?: string; part?: string; character?: string }

export function CampaignsPage(props: CampaignsProps) {
  const online = useOnline(), { campaigns } = useCampaigns(), party = useParty()
  const [adding, setAdding] = useState<'create' | 'join' | null>(null)
  const real = campaigns.find((c) => c.id === props.at), cur = useSeen(real)
  if (!HAS_ACCOUNTS) return <NoAccounts title="My campaigns" />
  if (online.phase !== 'in') return (
    <section className="card account"><h2>My campaigns</h2>
      <p>Play with friends: a DM sets the rules, and everyone sees the party's hit points, conditions and sheets as they change.</p>
      {online.phase === 'starting' ? <p className="muted">Signing you in…</p> : <button className="on" onClick={() => go('profile')}>Sign in or create an account first</button>}
    </section>
  )
  if (party.missing) return <section className="card account"><h2>My campaigns</h2><p>Campaigns aren't switched on yet. Whoever runs the site has to set them up.</p></section>
  const error = party.error && <p className="err" role="alert">Couldn't check for changes: {party.error}</p>
  if (props.at) {
    return (
      <div className="campaigns">
        <div className="row crumb"><Link to={['campaigns']}>‹ My campaigns</Link>{cur && <strong>{cur.name}</strong>}</div>
        {real?.is_dm && <ViewSwitch campaign={real} />}
        {cur && <ViewBanner campaign={cur} />}
        {error}
        {cur ? <One key={`${cur.id} ${cur.view?.player ?? ''}`} {...props} campaign={cur} /> : <section className="card"><p>This campaign isn't in your list. It may have been deleted, or you're no longer in it.</p></section>}
      </div>
    )
  }
  const done = (id: string) => { setAdding(null); go('campaigns', id) }
  return (
    <div className="campaigns">
      <div className="page-head">
        <h1>My campaigns</h1><span className="spacer" />
        <button className={adding === 'join' ? 'on' : ''} onClick={() => setAdding(adding === 'join' ? null : 'join')}>Join a campaign</button>
        <button className={adding === 'create' ? 'on' : ''} onClick={() => setAdding(adding === 'create' ? null : 'create')}>Start one as DM</button>
      </div>
      {error}
      {adding && <section className="card"><h2>{adding === 'create' ? 'Start a campaign' : 'Join a campaign'}</h2>{adding === 'create' ? <Create onDone={done} /> : <Join chars={props.chars} onDone={done} />}</section>}
      {!campaigns.length && !adding && <section className="card empty"><p>You're not in a campaign yet.</p><p className="muted">To join one, ask its DM for the invite code.</p></section>}
      <div className="camp-cards">{campaigns.map((c) => <CampaignCard key={c.id} c={c} />)}</div>
    </div>
  )
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('')
function CampaignCard({ c }: { c: Campaign }) {
  const news = unread(c).length, waiting = c.waiting ?? 0, players = new Set(c.members.map((m) => m.player)).size, mine = c.members.filter((m) => m.mine)
  return (
    <article className="card camp-card">
      <div className="camp-faces">{c.members.slice(0, 7).map((m) => <Face key={m.character} m={m} />)}{c.members.length > 7 && <span>+{c.members.length - 7}</span>}</div>
      <h2><Link to={['campaigns', c.id]}>{c.name}</Link></h2>
      <p><b>{c.members.length}</b> character{c.members.length === 1 ? '' : 's'}{players > 0 && <> · <b>{players}</b> player{players === 1 ? '' : 's'}</>}</p>
      <p className="muted">{c.is_dm ? "You're the DM" : `Run by ${c.dm}`}{mine.length > 0 && <> · playing {mine.map((m) => m.name).join(', ')}</>}</p>
      <div className="card-acts">
        <Link to={['campaigns', c.id]}>Open</Link>
        <Link to={['campaigns', c.id, 'history']}>History{news > 0 && <span className="badge">{news}</span>}</Link>
        {c.is_dm && <Link to={['campaigns', c.id, 'homebrew']}>Homebrew{waiting > 0 && <span className="badge">{waiting}</span>}</Link>}
        <Link to={['campaigns', c.id, 'manage']}>{c.is_dm ? 'Manage' : 'Leave'}</Link>
      </div>
    </article>
  )
}

function Create({ onDone }: { onDone: (id: string) => void }) {
  const [name, setName] = useState(''), t = useTask()
  return (
    <form className="account-form" onSubmit={(e) => { e.preventDefault(); void t.run(async () => {
      const id = await createCampaign(name.trim())
      // it starts from the DM's own standard rules, all of them required
      await saveCampaign(id, name.trim(), { values: pick(getStandard(), 'rules'), required: allRules(registryFor('')) })
      // party time starts on, at the first morning of the DM's own calendar. It can be changed or switched off under Settings
      const { year, month, day } = settingsOf(newCharacter([]), registryFor('')).startDate
      await savePartyTime(id, true, 8 * 3600, { year, month, day })
      onDone(id)
    }) }}>
      <label>Campaign name<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <button className="on" disabled={t.busy || !name.trim()}>{t.busy ? 'Creating…' : 'Start the campaign'}</button>
    </form>
  )
}

function Join({ chars, onDone }: { chars: Character[]; onDone: (id: string) => void }) {
  const [code, setCode] = useState(''), [found, setFound] = useState<{ name: string; dm: string }>(), [who, setWho] = useState('')
  const t = useTask(), { byChar } = useCampaigns()
  const free = chars.filter((c) => !byChar[c.id])
  const join = async () => {
    if (!onlineState().links?.chars[who]) await saveOnline(who)
    const l = onlineState().links?.chars[who]
    if (!l?.version) throw new Error("That character couldn't be saved online, which campaigns need. Try again in a moment.")
    onDone(await joinCampaign(code, l.id))
  }
  return (
    <form className="account-form" onSubmit={(e) => { e.preventDefault(); void t.run(async () => { if (found) await join(); else setFound(await findCampaign(code)) }) }}>
      <label>Invite code<input required autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={(e) => { setCode(e.target.value); setFound(undefined) }} /><small>From the DM.</small></label>
      {found && <>
        <p><strong>{found.name}</strong>, run by {found.dm}.</p>
        <ul className="join-notes">
          <li>The DM can change your character. You're told when they do, and the version from before is kept.</li>
          <li>Everyone in the party can open its sheet. Only the DM sees your notes, journal, quests, backstory, personality, ideals, bonds, flaws, organizations, allies and enemies. After joining you can hide any of these from the DM too, or show them to everyone.</li>
          <li>The rules the DM requires apply while it's in the campaign. Its own rules come back if it leaves.</li>
          <li>Homebrew the DM hasn't approved stops working on this character until they do.</li>
        </ul>
        <label>Character<select required value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose one…</option>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          {!free.length && <small>All your characters are already in campaigns. Make a new one first.</small>}</label>
      </>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <button className="on" disabled={t.busy || (!!found && !who)}>{t.busy ? 'One moment…' : found ? 'Join with this character' : 'Find the campaign'}</button>
    </form>
  )
}

// ---------- one campaign ----------

function One({ campaign: c, chars, homebrew, roller, part: asked, character }: CampaignsProps & { campaign: Campaign }) {
  const part: Part = PARTS.find((p) => p === asked && (p !== 'settings' || c.is_dm)) ?? 'party'
  const setPart = (p: Part) => go('campaigns', c.id, p), setOpen = (id: string | null) => go('campaigns', c.id, 'party', id ?? undefined)
  const openOwn = (id: string) => go('characters', id, 'sheet')
  const { prefs } = useParty(), links = useOnline().links?.chars ?? {}
  useEffect(() => { if (!c.is_dm) return; setDmAt(c.id); return () => setDmAt(null) }, [c.id, c.is_dm])
  const looking = !!c.view && !c.view.own
  useEffect(() => { setLooking(looking); return () => setLooking(false) }, [looking])
  const last = c.events[0]?.id
  useEffect(() => { if (part === 'history' && !looking) return () => markSeen(c.id) }, [part, c.id, last, looking])
  if (character) return <PartySheet key={character} campaign={c} character={character} roller={roller} onClose={() => setOpen(null)} />
  const news = unread(c).length, waiting = c.waiting ?? 0
  const parts: [Part, string, number][] = [['party', 'Party', 0], ['inventory', 'Inventory', 0], ['time', 'Time', 0], ['quests', 'Quests', 0], ['roles', 'Roles', 0], ...(c.is_dm ? [['settings', 'Settings', 0] as [Part, string, number]] : []), ['rules', 'Rules', 0], ['homebrew', 'Homebrew', waiting], ['history', 'History', news], ['manage', c.is_dm ? 'Manage' : 'Leave', 0]]
  const openMember = (m: Member) => { const local = Object.keys(links).find((k) => links[k].id === m.character); if (m.mine && local) openOwn(local); else setOpen(m.character) }
  return (
    <>
      <nav className="seg camp-parts">{parts.map(([id, name, n]) => <button key={id} className={part === id ? 'on' : ''} onClick={() => setPart(id)}>{name}{n > 0 && <span className="badge">{n}</span>}</button>)}</nav>
      <GroupPrompts campaign={c} />
      <RestBars campaign={c} openSheet={(character) => { const local = Object.keys(links).find((k) => links[k].id === character); if (local) openOwn(local) }} />
      {part === 'party' && <>
        <section className="card">
          <h2>{c.name} <small className="muted">run by {c.is_dm ? 'you' : c.dm}</small></h2>
          {c.is_dm && <InviteCode campaign={c} />}
          {c.members.length === 0 ? <p className="muted">Nobody has joined yet. Send your players the invite code.</p> : <PartyCards campaign={c} open={openMember} />}
          {c.is_dm && c.full && <PartyCasts campaign={c} reg={campaignRegistry(c)} roller={roller} />}
          {c.is_dm && <div className="row"><button className={`switch ${prefs.shareRolls.includes(c.id) ? 'on' : ''}`} aria-pressed={prefs.shareRolls.includes(c.id)} aria-label="Share my rolls"
            onClick={() => setPrefs({ shareRolls: prefs.shareRolls.includes(c.id) ? prefs.shareRolls.filter((x) => x !== c.id) : [...prefs.shareRolls, c.id] })}><span /></button>
            <span>Share my rolls <small className="muted">What you roll on this page goes in the party's history. Off, your rolls stay yours.</small></span></div>}
        </section>
        {c.members.filter((m) => m.mine).map((m) => <div key={m.character}><Privacy m={m} /><GiftsFrom campaign={c} m={m} /></div>)}
      </>}
      {part === 'inventory' && <PartyInventory campaign={c} />}
      {part === 'time' && <PartyTimePage campaign={c} />}
      {part === 'quests' && <PartyQuests campaign={c} />}
      {part === 'roles' && <PartyRoles campaign={c} />}
      {part === 'settings' && c.is_dm && <CampaignSettings campaign={c} />}
      {part === 'rules' && (c.is_dm ? <Rules campaign={c} /> : <RulesRead campaign={c} />)}
      {part === 'homebrew' && <Homebrew campaign={c} files={homebrew} />}
      {part === 'history' && <section className="card"><h2>History</h2><PartyHistory campaign={c} /><PopupChoice /></section>}
      {part === 'manage' && <Manage campaign={c} chars={chars} />}
    </>
  )
}

/** Another player's portrait, fetched the first time it's needed. */
function useMemberPicture(m: Member) {
  const img = m.portrait?.img, file = m.portrait?.file, path = `${m.folder}/${m.character}/${file}`
  useEffect(() => { if (img && file) void lendImage(img, file, () => getPartyPicture(path)).catch(() => {}) }, [img, file, path])
  return usePicture(img)
}

function Face({ m }: { m: Member }) {
  const pic = useMemberPicture(m)
  return <span className={pic ? 'has-pic' : undefined} title={`${m.name} (${m.mine ? 'you' : m.player})`}>{pic ? <img src={pic} alt="" /> : initials(m.name)}</span>
}

/** Everyone in the party at a glance, under the gold they have between them. */
function PartyCards({ campaign: c, open }: { campaign: Campaign; open: (m: Member) => void }) {
  const { comp, reg, st } = useCampaignView(c), s = stashOf(c)
  setCurrencies(st.currencyDefs, st.currencyLook) // the coin table is shared with the player's own sheet
  const party = walletCp(addCoins(s.purses.map((p) => p.coins))), own = walletCp(addCoins(c.members.map((m) => m.coins ?? {})))
  const hidden = c.members.filter((m) => m.coins === null), known = c.members.every((m) => m.coins !== undefined)
  return <>
    {known && <div className="party-total">
      <span><small>Total gold</small><b><Cp cp={party + own} /></b></span>
      <span><small>Party gold</small><Cp cp={party} /></span>
      <span><small>Characters' own</small><Cp cp={own} /></span>
      {hidden.length > 0 && <small className="muted">Not counting {hidden.map((m) => m.name).join(', ')}, whose coins are hidden from you.</small>}
    </div>}
    <div className="party-cards">{c.members.map((m) => <PartyCard key={m.character} m={m} abilities={reg.rules.abilities} units={comp.units}
      roles={s.roles.filter((r) => r.holders.includes(m.character)).map((r) => r.name)} group={c.time?.groups?.find((g) => g.id === m.group)?.name} forParty={walletCp(coinsAt(s, { carrier: m.character }))} open={() => open(m)} />)}</div>
  </>
}

function PartyCard({ m, roles, abilities, units, group, forParty, open }: { m: Member; roles: string[]; /** who it has split off with */ group?: string; abilities: AbilityDef[]; units: Units; /** party gold they carry, in copper */ forParty: number; open: () => void }) {
  const k = m.card, pct = k && k.max > 0 ? Math.max(0, Math.min(1, k.hp / k.max)) : 0, pic = useMemberPicture(m)
  const cls = !k ? '' : k.hp <= 0 ? 'pc-down' : pct <= 0.25 ? 'pc-low' : pct <= 0.5 ? 'pc-mid' : 'pc-ok'
  return (
    <button className={`party-card ${cls}`} onClick={open} title={m.mine ? 'Open your sheet' : `Open ${m.name}'s sheet`}>
      <span className="pc-head">
        <span className="cc-pic">{pic ? <img src={pic} alt="" /> : initials(m.name) || '?'}</span>
        <span className="pc-who">
          <span className="pc-name"><strong>{m.name}</strong><small className="muted">{m.mine ? 'you' : m.player}</small></span>
          {k && <small className="muted">{k.what || 'No class yet'}, level {k.level}</small>}
          {roles.length > 0 && <span className="pc-roles">{roles.join(' · ')}</span>}
          {group && <span className="pc-group">Split off: {group}</span>}
        </span>
      </span>
      {k ? <>
        <span className="pc-hp"><b>{k.dying ?? `${k.hp} / ${k.max}`}</b>{k.temp > 0 && <span className="pc-temp">+{k.temp} temp</span>}</span>
        <span className="pc-bar"><span style={{ width: `${pct * 100}%` }} /></span>
        <span className="pc-stats">
          <span><small>AC</small><b>{k.ac}</b></span>
          {k.speed !== undefined && <span><small>Speed</small><b>{units.distance(k.speed)}</b></span>}
          {k.passive !== undefined && <span title="Passive Perception"><small>Passive Perc.</small><b>{k.passive}</b></span>}
        </span>
        {k.scores && <span className="pc-scores">{k.scores.map((s) => { const a = abilities.find((x) => x.id === s.id); return a && <span key={s.id} title={`${a.name} ${s.score}`} style={{ '--ab': a.color } as React.CSSProperties}><small>{a.abbr}</small><b>{signed(s.mod)}</b><small>{s.score}</small></span> })}</span>}
        {(k.conditions.length > 0 || k.effects.length > 0) && <span className="pc-tags">{k.conditions.map((x) => <span key={`c${x}`} className="def-chip cond-chip">{x}</span>)}{k.effects.map((x) => <span key={`e${x}`} className="def-chip eff-chip">{x}</span>)}</span>}
      </> : <small className="muted">Waiting for their app to send its numbers.</small>}
      {m.coins !== undefined && <span className="pc-gold">{m.coins ? <CoinList coins={m.coins} /> : <span className="muted">Coins hidden</span>}{forParty > 0 && <small className="muted">and <Cp cp={forParty} /> for the party</small>}</span>}
    </button>
  )
}

const WHO: [Who, string][] = [['all', 'Everyone'], ['dm', 'DM only'], ['me', 'Only me']]
function Privacy({ m }: { m: Member }) {
  const t = useTask(), v = m.visibility ?? {}
  return (
    <section className="card">
      <h2>Who can see {m.name}</h2>
      <p className="muted small">Hidden parts are never sent to other players, or to the DM for "Only me". The rest of the sheet, such as hit points, features and inventory, is open to the whole party. The DM can change anything they can see.</p>
      <div className="privacy">{SECTIONS.map((s) => (
        <div key={s.id} className="setting-row"><strong>{s.name}</strong>
          <div className="seg">{WHO.map(([id, name]) => <button key={id} disabled={t.busy} className={(v[s.id] ?? s.start) === id ? 'on' : ''} onClick={() => t.run(() => setVisibility(m.character, { ...v, [s.id]: id }))}>{name}</button>)}</div></div>
      ))}</div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}

function InviteCode({ campaign: c }: { campaign: Campaign }) {
  const [copied, setCopied] = useState(false)
  return <p className="row wrap invite">Invite code: <code>{c.invite}</code><button onClick={() => { void navigator.clipboard?.writeText(c.invite ?? '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }) }}>{copied ? 'Copied' : 'Copy'}</button>
    <small className="muted">Players use it under My Campaigns → Join a campaign.</small></p>
}

// ---------- rules ----------

const NO_RULES: CampaignRules = { values: {}, required: [] }

/** The normal rules page, on a stand-in character that holds the campaign's rules. */
function Rules({ campaign: c }: { campaign: Campaign }) {
  const rules = c.full?.rules ?? NO_RULES, t = useTask()
  const [draft, setDraft] = useState<CharacterSettings | null>(null)
  const reg = useMemo((): Registry => ({ ...campaignRegistry(c), campaign: undefined }), [c])
  const char = useMemo((): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), id: `rules-${c.id}`, name: c.name, ownRules: true, settings: rules.values }), [reg, c.id, c.name, rules])
  const view = useMemo(() => viewFor(reg, settingsOf(char, reg)), [char, reg]), comp = useMemo(() => compute(char, view), [char, view])
  const every = allRules(reg)
  const save = (next: CampaignRules) => t.run(() => saveCampaign(c.id, c.name, next))
  return (
    <div className={t.busy ? 'saving' : undefined}>
      <SettingsTab mode="rules" standalone char={char} reg={view} fullReg={reg} comp={comp} draft={draft} setDraft={setDraft}
        update={(fn) => void save({ ...rules, values: JSON.parse(JSON.stringify(pick(fn(structuredClone(char)).settings, 'rules'))) })}
        required={rules.required} setRequired={(required) => void save({ ...rules, required })}
        intro={<section className="card scope-card"><h2>Rules for {c.name}</h2>
          <p>Set each rule as you want it, then use the lock above it to say who it's for:</p>
          <ul className="join-notes">
            <li><strong>🔒 Required for players:</strong> every character in the campaign uses the rule as set here. Players see it locked.</li>
            <li><strong>🔓 Players choose their own:</strong> each player's own rule applies, and what's set here does nothing.</li>
          </ul>
          <p className="row wrap"><span>{every.filter((id) => rules.required.includes(id)).length} of {every.length} rules are required.</span>
            <button onClick={() => void save({ ...rules, required: every })}>Require all</button>
            <button onClick={() => void save({ ...rules, required: [] })}>Let players choose all</button></p>
          <p className="muted small">Nothing on a character is reset: if their scores or hit points don't fit, their sheet says so.</p>
          {t.error && <p className="err" role="alert">{t.error}</p>}</section>} />
    </div>
  )
}

function RulesRead({ campaign: c }: { campaign: Campaign }) {
  const reg = campaignRegistry(c), req = c.full?.rules.required ?? []
  const st = settingsOf({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, settings: {} }, reg)
  const say = (id: string) => {
    const o = reg.rules.options?.find((x) => `option.${x.id}` === id), v = o && st.options[o.id]
    if (o) return o.type === 'select' ? o.values?.find((x) => x.id === v)?.name ?? '' : typeof v === 'boolean' ? (v ? 'On' : 'Off') : String(v ?? 'As in the book')
    const names: Record<string, string> = {
      advancement: st.advancement === 'xp' ? 'Experience points' : 'Milestone', hp: { fixed: 'Fixed', rolled: 'Rolled', manual: 'Manual' }[st.hpMode],
      scores: { manual: 'Manual', rolled: 'Rolled', standard: `Standard array (${st.standardArray.join(', ')})`, pointbuy: `Point buy (${st.pointBuy.budget} points)` }[st.abilityMethod],
      dice: { fair: 'Fair dice', basic: 'Basic dice', karmic: 'Karmic dice' }[st.rng.method], calendar: `${st.calendar.months.length} months`,
      books: offSummary(st.sourcesOff, reg, false), homebrew: offSummary(st.homebrewOff, reg, true),
      exhaustion: reg.rules.options?.find((x) => x.id === 'exhaustionRule')?.values?.find((x) => x.id === st.options.exhaustionRule)?.name ?? '',
    }
    return names[id] ?? 'As set by the DM'
  }
  return (
    <section className="card"><h2>Rules {c.dm} requires</h2>
      {req.length === 0 ? <p className="muted">None yet. Your own rules apply.</p> : RULE_GROUPS.map((g) => {
        const ids = rulesUnder(g, reg).filter((id) => req.includes(id))
        return ids.length > 0 && <div key={g.name}><h3>{g.name}</h3>{ids.map((id) => <div key={id} className="setting-row"><strong>{ruleName(id, reg)}</strong><span>{say(id)}</span></div>)}</div>
      })}
      <p className="muted small mt">They apply to your character in this campaign only, and show as locked under Build → Rules. Everything else follows your own rules.</p>
    </section>
  )
}

// ---------- homebrew ----------

const KIND: Record<string, string> = { class: 'Class', subclass: 'Subclass', species: 'Species', background: 'Background', feat: 'Feat', item: 'Item', rules: 'Core rules', glossary: 'Glossary' }
const COLL: Record<string, keyof Registry> = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats', item: 'items', glossary: 'glossary' }

function Homebrew({ campaign: c, files }: { campaign: Campaign; files: LocalFile[] }) {
  const list = homebrewSeen(c), looking = !!c.view && !c.view.own, mine = useMemo(() => looking ? [] : homebrewEntries(files), [files, looking])
  const waiting = c.is_dm ? list.filter((h) => h.status === 'waiting') : [], used = list.filter((h) => h.approved)
  return (
    <>
      {c.is_dm && <section className="card"><h2>Waiting for you {waiting.length > 0 && <span className="badge">{waiting.length}</span>}</h2>
        {waiting.length === 0 && <p className="muted">Nothing to approve.</p>}
        {waiting.map((h) => <Decide key={h.id + h.text} h={h} list={list} campaign={c} />)}</section>}
      <section className="card"><h2>In use</h2>
        <p className="muted small">Everyone in the campaign has these, on their characters in it.</p>
        {used.length === 0 && <p className="muted">None yet.</p>}
        {used.map((h) => <InUse key={h.id} h={h} dm={c.is_dm} campaign={c.id} />)}</section>
      {!may(c, 'homebrew') ? <p className="muted">Your roles don't let you send in homebrew. {whoMay(c, 'homebrew')} can.</p> : <section className="card"><h2>{c.is_dm ? 'Add your homebrew' : 'Send in your homebrew'}</h2>
        <p className="muted small">{c.is_dm ? 'Each thing from your Homebrew page. What you add is in use straight away.' : `Each thing from your Homebrew page. ${c.dm} approves it before anyone can use it here. Then the whole party gets it.`}</p>
        {looking ? <p className="muted">{c.view!.name}'s own homebrew is only on their computer and account, so it can't be shown here.</p> : mine.length === 0 && <p className="muted">You have no homebrew yet. Add some on the Homebrew page.</p>}
        {mine.map((e) => <Send key={e.key} e={e} sent={list.find((h) => h.mine && h.key === e.key)} campaign={c} />)}
      </section>}
    </>
  )
}

function Send({ e, sent, campaign: c }: { e: ReturnType<typeof homebrewEntries>[number]; sent?: CampaignHomebrew; campaign: Campaign }) {
  const t = useTask(), changed = !!sent && sent.text !== e.text
  const say = !sent ? '' : changed ? (sent.approved ? 'Changed since it was approved. The approved version stays in use.' : 'Changed since you sent it.')
    : sent.status === 'waiting' ? (sent.approved ? 'Your change is waiting for the DM. The approved version stays in use.' : 'Waiting for the DM.')
    : sent.status === 'approved' ? 'In use.' : `Declined${sent.note ? `: ${sent.note}` : '.'}${sent.approved ? ' The approved version stays in use.' : ''}`
  return (
    <div className="hb-row">
      <div className="row wrap"><strong>{e.name}</strong><span className="muted small">{KIND[e.kind]} · {e.file}</span><span className={`small ${sent?.status === 'declined' && !changed ? 'err' : 'muted'}`}>{say}</span><span className="spacer" />
        {(!sent || changed) && <button className="on" disabled={t.busy} onClick={() => t.run(() => submitHomebrew(c.id, e))}>{c.is_dm ? (sent ? 'Update' : 'Add') : sent ? 'Send the change' : 'Send in'}</button>}
        {sent && !c.is_dm && sent.status === 'waiting' && <button disabled={t.busy} onClick={() => t.run(() => removeHomebrew(c.id, sent.id))}>Take back</button>}</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}

function Decide({ h, list, campaign: c }: { h: CampaignHomebrew; list: CampaignHomebrew[]; campaign: Campaign }) {
  const [note, setNote] = useState(''), t = useTask()
  const clash = list.find((x) => x.id !== h.id && x.key === h.key && x.approved)
  const check = useMemo(() => {
    const core = buildRegistry(), before = core.errors.length, reg = buildRegistry([{ name: h.name, text: h.text ?? '' }])
    const coll = COLL[h.kind], id = h.key.slice(h.key.indexOf(':') + 1)
    return { errors: reg.errors.slice(before).map((e) => e.message), core: !!coll && id in (core[coll] as Record<string, unknown>) }
  }, [h])
  return (
    <div className="hb-row">
      <div className="row wrap"><strong>{h.name}</strong><span className="muted small">{KIND[h.kind]} from {h.author}{h.approved ? ' · a change to one in use' : ''}</span></div>
      {h.kind === 'rules' && <p className="warn-text small">This changes the core rules for everyone in the campaign.</p>}
      {check.core && <p className="warn-text small">This replaces the app's own version for everyone in the campaign.</p>}
      {clash && <p className="warn-text small">{clash.author} already has a {KIND[h.kind].toLowerCase()} with this name in use. Approving this one replaces it.</p>}
      {check.errors.map((e) => <p key={e} className="err small">It has a mistake in it: {e}</p>)}
      <details><summary>What's in it</summary><pre className="hb-text">{h.text}</pre>{h.approved && <><strong>In use now</strong><pre className="hb-text">{h.approved}</pre></>}</details>
      <div className="row wrap"><button className="good" disabled={t.busy} onClick={() => t.run(() => decideHomebrew(c.id, h.id, true, note))}>Approve</button>
        <button className="danger" disabled={t.busy} onClick={() => t.run(() => decideHomebrew(c.id, h.id, false, note))}>Decline</button>
        <input className="grow" maxLength={500} placeholder="A note for the player (optional)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}

function InUse({ h, dm, campaign }: { h: CampaignHomebrew; dm: boolean; campaign: string }) {
  const t = useTask()
  const out = async () => {
    if (await ask({ title: `Take ${h.name} out of the campaign?`, yes: 'Take out', danger: true, body: <p>Characters using it lose it until it's added again.</p> })) void t.run(() => removeHomebrew(campaign, h.id))
  }
  return (
    <div className="hb-row">
      <div className="row wrap"><strong>{h.name}</strong><span className="muted small">{KIND[h.kind]} by {h.author}</span><span className="spacer" />
        {dm && <button className="danger" disabled={t.busy} onClick={() => void out()}>Take out</button>}</div>
      <details><summary>What's in it</summary><pre className="hb-text">{h.approved}</pre></details>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}

// ---------- running it ----------

function Manage({ campaign: c }: { campaign: Campaign; chars: Character[] }) {
  const [name, setName] = useState(c.name), t = useTask()
  const mine = c.members.filter((m) => m.mine)
  const out = async (m: Member) => {
    if (await (m.mine ? askLeave(m.name, c.name) : ask({ title: `Remove ${m.name} from ${c.name}?`, yes: 'Remove', danger: true, body: <p>The character stays with {m.player}.</p> }))) void t.run(() => leaveCampaign(m.character))
  }
  const newCode = async () => {
    if (await ask({ title: 'Make a new invite code?', yes: 'Make a new code', body: <p>The old one stops working. Players already in the campaign stay.</p> })) void t.run(() => newInvite(c.id))
  }
  const remove = async () => {
    if (await ask({ title: `Delete ${c.name} for everyone?`, yes: 'Delete campaign', danger: true, typeName: c.name,
      body: <p>This can't be undone. Its rules, homebrew, roles, quests, history and party inventory go, with every item and coin in it. Every player keeps their characters.</p> })) void t.run(() => deleteCampaign(c.id))
  }
  return (
    <section className="card">
      {c.is_dm && <>
        <h2>Manage {c.name}</h2>
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveCampaign(c.id, name.trim(), c.full?.rules ?? NO_RULES)) }}>
          <label className="grow">Name<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label><button disabled={t.busy || !name.trim() || name.trim() === c.name}>Rename</button></form>
        <InviteCode campaign={c} />
        <p><button disabled={t.busy} onClick={() => void newCode()}>Make a new code</button></p>
        <h3>Characters</h3>
        {c.members.length === 0 && <p className="muted">Nobody yet.</p>}
        {c.members.map((m) => <div key={m.character} className="setting-row"><span><strong>{m.name}</strong> <span className="muted">{m.mine ? 'yours' : m.player}</span></span><button className="danger" disabled={t.busy} onClick={() => void out(m)}>Remove</button></div>)}
        <h3>Delete the campaign</h3>
        <p className="muted small">Its rules, homebrew, roles, quests, history and party inventory go. Every player keeps their characters.</p>
        <button className="danger" disabled={t.busy} onClick={() => void remove()}>Delete {c.name}</button>
      </>}
      {!c.is_dm && <><h2>Leave {c.name}</h2>{mine.map((m) => <div key={m.character} className="setting-row"><strong>{m.name}</strong><button className="danger" disabled={t.busy} onClick={() => void out(m)}>Take out of the campaign</button></div>)}</>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}
