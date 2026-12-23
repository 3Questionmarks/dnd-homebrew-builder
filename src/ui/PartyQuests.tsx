import { useMemo, useState } from 'react'
import { clockAt } from '../engine/partyTime'
import type { Character, Quest, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { sayError } from '../online/party'
import { changeQuests, questError, questsFor, questsUnsent, useQuestDrafts } from '../online/quests'
import { may, stashOf, whoMay } from '../online/stash'
import { uid } from '../state'
import { AccessCtx } from './access'
import { campaignRules } from './PartyTime'
import { BASE_TAGS, QuestsTab } from './Quests'

type Up = (f: (c: Character) => Character) => void

/** The party's quests on a stand-in character, so the quest pages work on them as they do on a player's own. */
export function usePartyQuests(c: Campaign | undefined): { char: Character; reg: Registry; update: Up; edit: boolean; /** the DM is viewing as another player */ looking: boolean; time: boolean } | undefined {
  const tick = useQuestDrafts()
  const at = useMemo(() => {
    if (!c) return
    const { reg, char } = campaignRules(c)
    return { reg, char: { ...char, ...questsFor(c), clock: clockAt(c.time?.clock ?? 0) } }
  }, [c, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c || !at) return
  const looking = !!c.view && !c.view.own, edit = may(c, 'quests') && !looking
  return { ...at, edit, looking, time: !!c.time, update: (fn) => { if (looking) return; const now = { ...at.char, ...questsFor(c) }; changeQuests(c, now, fn(structuredClone(now)), edit) } }
}

export function PartyQuestList({ campaign: c, openId, setOpenId }: { campaign: Campaign; openId?: string; setOpenId: (id?: string) => void }) {
  const p = usePartyQuests(c)!, w = whoMay(stashOf(c), 'quests'), err = questError(c.id)
  const keepers = w === 'dm' || w === 'all' ? c.dm : `${w.map((x) => c.members.find((m) => m.character === x)?.name ?? 'Someone').join(', ')} and ${c.dm}`
  return (
    <AccessCtx.Provider value={{ readOnly: !p.edit, hidden: [] }}>
      <p className="muted small">Everyone in {c.name} sees these. {p.looking ? (may(c, 'quests') ? `${c.view!.name} can change them. You're only looking.` : `They're kept by ${keepers}.`) : p.edit ? 'What you change is shared as you go.' : `They're kept by ${keepers}. You can pin them for yourself.`} {questsUnsent(c.id) && <span role="status">Saving…</span>}</p>
      {err && <p className="err small" role="alert">{sayError(new Error(err))}</p>}
      <div className={p.edit ? undefined : 'q-looking'}><QuestsTab char={p.char} update={p.update} reg={p.reg} openId={openId} setOpenId={setOpenId} shared={{ edit: p.edit, time: p.time }} /></div>
    </AccessCtx.Provider>
  )
}

/** The campaign page's Quests part. */
export function PartyQuests({ campaign: c }: { campaign: Campaign }) {
  const [open, setOpen] = useState<string>()
  return <section className="card"><h2>Party quests</h2><PartyQuestList campaign={c} openId={open} setOpenId={setOpen} /></section>
}

/** Make one of the player's own quests a party quest too. Pictures, and links to their other quests, stay behind. */
export function ShareQuest({ campaign: c, char, quest: q, open }: { campaign: Campaign; char: Character; quest: Quest; open: (id: string) => void }) {
  if (!may(c, 'quests')) return null
  const share = () => {
    const now = questsFor(c), id = `q${uid()}`, { links: _l, parent: _p, ledFrom: _f, pinned: _i, overdueNoted: _o, endedAt, deadline, description, ...rest } = q
    void [_l, _p, _f, _i, _o]
    const box = document.createElement('template')
    box.innerHTML = description ?? ''
    box.content.querySelectorAll('img').forEach((x) => x.remove())
    const mine: Quest = { ...rest, id, description: box.innerHTML, ...(c.time ? { deadline, endedAt } : {}) }
    const tags = (char.questTags ?? []).filter((t) => q.tags?.includes(t.name) && !BASE_TAGS.some((b) => b.name === t.name) && !now.questTags?.some((x) => x.name === t.name))
    changeQuests(c, now, { quests: [mine, ...(now.quests ?? [])], questTags: [...(now.questTags ?? []), ...tags] }, true)
    open(id)
  }
  return <p><button onClick={share} title="The party gets its own copy. Yours stays as it is.">Copy to the party's quests</button></p>
}
