import { useMemo, useState } from 'react'
import { clockAt } from '../engine/partyTime'
import type { Character, Quest, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { sayError } from '../online/party'
import { changeQuests, partyQuests, questError, questsFor, questsUnsent, useQuestDrafts } from '../online/quests'
import { may, whoMay, type Perm } from '../online/stash'
import { uid } from '../state'
import { ask } from './Ask'
import { NotesAbout } from './DmNotes'
import { campaignRules } from './PartyTime'
import { QuestRewardsBox } from './QuestRewards'
import { BASE_TAGS, QuestsTab, type QuestRights } from './Quests'

type Up = (f: (c: Character) => Character) => void

/** The party's quests on a stand-in character, so the quest pages work on them as they do on a player's own. */
export function usePartyQuests(c: Campaign | undefined): { char: Character; reg: Registry; update: Up; rights: QuestRights & { rewards: boolean }; any: boolean; /** the DM is viewing as another player */ looking: boolean; time: boolean } | undefined {
  const tick = useQuestDrafts()
  const at = useMemo(() => {
    if (!c) return
    const { reg, char } = campaignRules(c)
    return { reg, char: { ...char, ...questsFor(c), clock: clockAt(c.time?.clock ?? 0) } }
  }, [c, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c || !at) return
  const looking = !!c.view && !c.view.own, can = (p: Perm) => may(c, p) && !looking
  const add = can('quests_add'), edit = can('quests_edit'), complete = can('quests_complete'), rewards = can('rewards')
  // one that isn't online yet is the player's own
  const mine = (id: string) => c.board?.quests.find((q) => q.data.id === id)?.mine ?? true
  // a personal quest is finished by whoever it's for
  const theirs = (q?: Quest) => !looking && !!q?.for && c.members.some((m) => m.mine && m.character === q.for)
  const any = add || edit || complete || rewards || !!at.char.quests?.some(theirs)
  return { ...at, rights: { add, edit: (id) => edit || (add && mine(id)), complete: (id) => complete || theirs(at.char.quests?.find((q) => q.id === id)), rewards }, any, looking, time: !!c.time, update: (fn) => { if (looking) return; const now = { ...at.char, ...questsFor(c) }; changeQuests(c, now, fn(structuredClone(now)), any) } }
}

export function PartyQuestList({ campaign: c, openId, setOpenId }: { campaign: Campaign; openId?: string; setOpenId: (id?: string) => void }) {
  const p = usePartyQuests(c)!, err = questError(c.id), now = typeof c.notes === 'number' // the database keeps who sees each quest
  const nameOf = (id: string) => c.members.find((m) => m.character === id)?.name ?? 'someone who left'
  const set = (id: string, x: Partial<Quest>) => p.update((k) => ({ ...k, quests: k.quests?.map((q) => (q.id === id ? { ...q, ...x } : q)) }))
  return (
    <>
      <p className="muted small">{p.any ? null : p.looking ? `They're added by ${whoMay(c, 'quests_add')}. You're only looking.` : `They're added by ${whoMay(c, 'quests_add')}. You can pin them for yourself.`} {questsUnsent(c.id) && <span role="status">Saving…</span>}</p>
      {err && <p className="err small" role="alert">{sayError(new Error(err))}</p>}
      <QuestsTab char={p.char} update={p.update} reg={p.reg} openId={openId} setOpenId={setOpenId} shared={{ ...p.rights, time: p.time, hides: c.is_dm && now,
        only: (q) => (q.hidden ? 'Hidden' : q.for && (c.is_dm ? `Only ${nameOf(q.for)}` : 'Only you')),
        about: (q) => <>
          {c.is_dm && now && <label className="q-who">Who sees it<select value={q.for ?? (q.hidden ? 'hidden' : '')} onChange={(e) => { const v = e.target.value; set(q.id, { hidden: v === 'hidden' || undefined, for: v && v !== 'hidden' ? v : undefined }) }}>
            <option value="">Everyone</option><option value="hidden">Only you, for now</option>{c.members.map((m) => <option key={m.character} value={m.character}>Only {m.name}</option>)}{q.for && !c.members.some((m) => m.character === q.for) && <option value={q.for}>Someone who left</option>}</select></label>}
          {c.is_dm && <NotesAbout campaign={c} link={{ kind: 'quest', id: q.id }} />}
        </>,
        rewards: (q) => <QuestRewardsBox key={q.id} campaign={c} quest={q} edit={p.rights.edit(q.id)} give={p.rights.rewards} set={(rewards) => set(q.id, { rewards })} /> }} />
    </>
  )
}

/** The campaign page's Quests part. */
export function PartyQuests({ campaign: c, openId }: { campaign: Campaign; openId?: string }) {
  const [open, setOpen] = useState<string | undefined>(openId)
  return <section className="card"><h2>Party quests</h2><PartyQuestList campaign={c} openId={open} setOpenId={setOpen} /></section>
}

/** Give the party its own copy of a player's quests. Pictures, and links to quests that don't come along, stay behind. Gives the new ids. */
function shareQuests(c: Campaign, char: Character, list: Quest[]): string[] {
  const now = questsFor(c), ids = new Map(list.map((q) => [q.id, `q${uid()}`]))
  const made = list.map((q): Quest => {
    const { links, parent: _p, ledFrom: _f, pinned: _i, overdueNoted: _o, endedAt, deadline, description, ...rest } = q
    void [_p, _f, _i, _o]
    const box = document.createElement('template')
    box.innerHTML = description ?? ''
    box.content.querySelectorAll('img').forEach((x) => x.remove())
    const kept = (links ?? []).flatMap((l) => { const id = ids.get(l.id); return id ? [{ ...l, id }] : [] })
    return { ...rest, id: ids.get(q.id)!, description: box.innerHTML, ...(kept.length && { links: kept }), ...(c.time ? { deadline, endedAt } : {}) }
  })
  const tags = (char.questTags ?? []).filter((t) => list.some((q) => q.tags?.includes(t.name)) && !BASE_TAGS.some((b) => b.name === t.name) && !now.questTags?.some((x) => x.name === t.name))
  changeQuests(c, now, { quests: [...made, ...(now.quests ?? [])], questTags: [...(now.questTags ?? []), ...tags] }, true)
  return [...ids.values()]
}
const without = (ids: string[]) => (c: Character): Character => ({ ...c, quests: c.quests?.filter((q) => !ids.includes(q.id)).map((q) => (q.links?.some((l) => ids.includes(l.id)) ? { ...q, links: q.links.filter((l) => !ids.includes(l.id)) } : q)) })
const PARTYS = ['Main', 'Side']
const sharesNew = (c: Campaign) => typeof c.notes !== 'undefined' && c.settings?.questShare !== 'own' && may(c, 'quests_add')

/** Make one of the player's own quests a party quest too. */
export function ShareQuest({ campaign: c, char, quest: q, open }: { campaign: Campaign; char: Character; quest: Quest; open: (id: string) => void }) {
  if (!may(c, 'quests_add')) return null
  return <p><button onClick={() => open(shareQuests(c, char, [q])[0])} title="The party gets its own copy. Yours stays as it is.">Copy to the party's quests</button></p>
}

/** A quest of the player's own has just been marked Main or Side, which are the party's unless the campaign says otherwise. */
export async function offerToShare(c: Campaign, char: Character, update: Up, q: Quest, tag: string, open: (id: string) => void) {
  if (!PARTYS.includes(tag) || !sharesNew(c) || q.tags?.some((t) => PARTYS.includes(t) && t !== tag)) return
  noted(c, char.id) // so the card for quests a character came with doesn't ask about this one too
  if (!await ask({ title: 'Share it with the party?', yes: 'Share it', body: <p>{q.name || 'This quest'} moves to the party's quests.{q.description?.includes('<img') && " Its pictures don't."}</p> })) return
  const [id] = shareQuests(c, char, [q])
  update(without([q.id])); open(id)
}

const ASKED = 'dndb.quests.shared'
const askedAt = (): string[] => { try { return JSON.parse(localStorage.getItem(ASKED) ?? '[]') } catch { return [] } }
const noted = (c: Campaign, char: string) => { const k = `${c.id}/${char}`; if (!askedAt().includes(k)) localStorage.setItem(ASKED, JSON.stringify([...askedAt(), k])) }
/** Once for each character in a campaign: which of the main and side quests it came with are the party's too. */
export function ShareOnJoin({ campaign: c, char, update }: { campaign: Campaign; char: Character; update: Up }) {
  const list = (char.quests ?? []).filter((q) => q.status === 'active' && q.name.trim() && q.tags?.some((t) => PARTYS.includes(t)) && !partyQuests(c).some((p) => p.name === q.name))
  const [done, setDone] = useState(false), [out, setOut] = useState<string[]>([])
  if (done || askedAt().includes(`${c.id}/${char.id}`) || !list.length || !sharesNew(c)) return null
  const on = (q: Quest) => !out.includes(q.id), picked = list.filter(on)
  const end = () => { noted(c, char.id); setDone(true) }
  return (
    <section className="card q-join"><h3>Share these quests with the party?</h3>
      <div className="cast-kinds">{list.map((q) => <button key={q.id} className={`role-chip ${on(q) ? 'on' : ''}`} aria-pressed={on(q)} onClick={() => setOut(on(q) ? [...out, q.id] : out.filter((x) => x !== q.id))}>{q.name}</button>)}</div>
      <div className="row mt"><button className="primary" disabled={!picked.length} onClick={() => { shareQuests(c, char, picked); update(without(picked.map((q) => q.id))); end() }}>Share {picked.length}</button><button onClick={end}>Keep them all</button></div>
    </section>
  )
}
