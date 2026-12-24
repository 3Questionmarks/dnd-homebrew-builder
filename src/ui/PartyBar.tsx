import type { ReactNode } from 'react'
import { mismatches } from '../engine/campaignRules'
import { pointCost, settingsOf } from '../engine/settings'
import type { Character, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { unread } from '../online/party'
import { GiftsButton } from './GiftMenu'

/** Above a character that's in a campaign: the rest of the party at a glance. */
export function PartyBar({ campaign: c, character, open, openHistory, children }: { campaign: Campaign; /** the one on screen */ character?: string; children?: ReactNode; open: (character?: string) => void; openHistory: () => void }) {
  const others = c.members.filter((m) => !m.mine), news = unread(c).length
  return (
    <div className="party-bar">
      <button className="linkish" onClick={() => open()}>{c.name}</button>
      {others.map((m) => {
        const k = m.card, pct = k && k.max > 0 ? k.hp / k.max : 1
        return (
          <button key={m.character} className={`pb-one ${!k ? '' : k.hp <= 0 ? 'pc-down' : pct <= 0.25 ? 'pc-low' : pct <= 0.5 ? 'pc-mid' : 'pc-ok'}`} onClick={() => open(m.character)}
            title={[`${m.name} (${m.player})`, k && `AC ${k.ac}`, m.group && 'Split off', ...(k?.conditions ?? []), ...(k?.effects ?? [])].filter(Boolean).join('\n')}>
            <span>{m.name}</span>{k && <b>{k.dying ?? `${k.hp}/${k.max}`}</b>}{k && k.temp > 0 && <span className="pc-temp">+{k.temp}</span>}{k && k.conditions.length > 0 && <small>{k.conditions.length} condition{k.conditions.length > 1 ? 's' : ''}</small>}
          </button>
        )
      })}
      {others.length === 0 && <span className="muted small">Nobody else has joined yet.</span>}
      {news > 0 && <button className="pb-news" onClick={openHistory}>{news} new in the history</button>}
      <GiftsButton campaign={c} character={character} />
      {children}
    </div>
  )
}

/** What doesn't fit the campaign's rules. Nothing has been changed: the player decides what to do. */
export function Mismatches({ char, reg, ownReg }: { char: Character; reg: Registry; ownReg: Registry }) {
  const list = mismatches(char, settingsOf(char, reg), reg, ownReg, pointCost)
  if (!list.length) return null
  return <section className="card warn"><strong>Doesn't fit {reg.campaign!.name}'s rules yet</strong><ul className="join-notes">{list.map((m) => <li key={m}>{m}</li>)}</ul></section>
}
