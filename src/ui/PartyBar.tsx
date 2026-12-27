import type { ReactNode } from 'react'
import { mismatches } from '../engine/campaignRules'
import { makeUnits } from '../engine/units'
import { pointCost, settingsOf } from '../engine/settings'
import type { Character, CharacterSettings, Registry } from '../engine/types'
import type { Campaign, Member } from '../online/campaigns'
import { unread } from '../online/party'
import { hpClass, PartyTags } from './ConditionTag'
import { initials, useMemberPicture } from './Face'
import { GiftsButton } from './GiftMenu'
import { Icon } from './Icon'
import { TimeAsksButton } from './TimeAsks'

/** Above a character that's in a campaign: the rest of the party at a glance. */
export function PartyBar({ campaign: c, reg, settings, character, open, openHistory, children }: { campaign: Campaign; reg: Registry; settings: CharacterSettings; /** the one on screen */ character?: string; children?: ReactNode; open: (character?: string) => void; openHistory: () => void }) {
  const others = c.members.filter((m) => !m.mine), news = unread(c).length
  return (
    <div className="party-bar">
      <button className="pb-name" onClick={() => open()}><Icon name="party" />{c.name}</button>
      {others.map((m) => <PartyMember key={m.character} m={m} reg={reg} settings={settings} open={() => open(m.character)} />)}
      {others.length === 0 && <span className="muted small">Nobody else has joined yet.</span>}
      {news > 0 && <button className="pb-news" onClick={openHistory}>{news} new in the history</button>}
      <GiftsButton campaign={c} character={character} />
      <TimeAsksButton campaign={c} character={character} />
      {children}
    </div>
  )
}

/** One of them: portrait, hit points, AC, and what's on them. */
function PartyMember({ m, reg, settings: st, open }: { m: Member; reg: Registry; settings: CharacterSettings; open: () => void }) {
  const k = m.card, pic = useMemberPicture(m), units = makeUnits(st.units)
  return (
    <button className={`pb-one ${hpClass(k)}`} onClick={open}
      title={[`${m.name} · ${m.player}`, k && `${k.what || 'No class yet'}, level ${k.level}`, k?.speed !== undefined && `Speed ${units.distance(k.speed)}`, k?.passive !== undefined && `Passive Perception ${k.passive}`, m.group && 'Split off'].filter(Boolean).join('\n')}>
      <span className="pb-pic">{pic ? <img src={pic} alt="" /> : initials(m.name) || '?'}</span>
      <span className="pb-info">
        <span className="pb-top"><strong>{m.name}</strong>{k && <span className="pb-ac" title="Armor Class"><Icon name="ac" /><b>{k.ac}</b></span>}</span>
        {k && <span className="pb-hp"><span className="pb-fill" style={{ width: `${k.max > 0 ? Math.max(0, Math.min(1, k.hp / k.max)) * 100 : 0}%` }} /><b>{k.dying ?? `${k.hp}/${k.max}`}{k.temp > 0 && <span className="pc-temp" title="Temporary hit points"> +{k.temp}</span>}</b></span>}
        {k && <PartyTags card={k} reg={reg} look={st.conditionLook} units={st.durationUnits} max={st.conditionLook === 'icon' ? 5 : 2} />}
      </span>
    </button>
  )
}

/** What doesn't fit the campaign's rules. Nothing has been changed: the player decides what to do. */
export function Mismatches({ char, reg, ownReg }: { char: Character; reg: Registry; ownReg: Registry }) {
  const list = mismatches(char, settingsOf(char, reg), reg, ownReg, pointCost)
  if (!list.length) return null
  return <section className="card warn"><strong>Doesn't fit {reg.campaign!.name}'s rules yet</strong><ul className="join-notes">{list.map((m) => <li key={m}>{m}</li>)}</ul></section>
}
