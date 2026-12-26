import { useMemo, useState } from 'react'
import { dayLength } from '../engine/calendar'
import { clockAt } from '../engine/clock'
import { isPartys, partysToPersonal, tagsAs, withoutPartys } from '../engine/questKinds'
import type { Character, Quest, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { sayError } from '../online/party'
import { BACKUP_LIMIT } from '../online/config'
import { changeQuests, questError, questsFor, questsShared, questsUnsent, useQuestDrafts } from '../online/quests'
import { backUp } from '../online/session'
import { may, whoMay, type Perm } from '../online/stash'
import { ask } from './Ask'
import { NotesAbout } from './DmNotes'
import { campaignRules } from './PartyTime'
import { QuestRewardsBox } from './QuestRewards'
import { QuestsTab, type QuestRights } from './Quests'
import { useTask } from './useTask'

type Up = (f: (c: Character) => Character) => void

/** The campaign's quests, the party's and the personal ones the DM gave out, on a stand-in character, so the quest pages work on them as they do on a player's own. */
export function usePartyQuests(c: Campaign | undefined): { char: Character; reg: Registry; update: Up; rights: QuestRights & { rewards: boolean }; any: boolean; /** the DM is viewing as another player */ looking: boolean; time: boolean } | undefined {
  const tick = useQuestDrafts()
  const at = useMemo(() => {
    if (!c) return
    const { reg, char, st } = campaignRules(c)
    return { reg, char: { ...char, ...questsFor(c), clock: clockAt(c.time?.clock ?? 0, dayLength(st.calendar)) } }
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

/** The party's quests, or for the DM the personal ones they gave out. */
export function PartyQuestList({ campaign: c, openId, setOpenId, personal }: { campaign: Campaign; openId?: string; setOpenId: (id?: string) => void; personal?: boolean }) {
  const p = usePartyQuests(c)!, err = questError(c.id), now = typeof c.notes === 'number' // the database keeps who sees each quest
  const nameOf = (id: string) => c.members.find((m) => m.character === id)?.name ?? 'someone who left'
  const set = (id: string, x: Partial<Quest>) => p.update((k) => ({ ...k, quests: k.quests?.map((q) => (q.id === id ? { ...q, ...x } : q)) }))
  const list = p.char.quests?.filter((q) => !!q.for === !!personal), first = c.members[0]?.character
  return (
    <>
      {!p.any && <p className="muted small">{p.looking ? `They're added by ${whoMay(c, 'quests_add')}. You're only looking.` : `They're added by ${whoMay(c, 'quests_add')}. You can pin them for yourself.`}</p>}
      {err && <p className="err small" role="alert">{sayError(new Error(err))}</p>}
      <QuestsTab char={{ ...p.char, quests: list }} kind={personal ? 'personal' : questsShared(c) ? 'party' : undefined} update={p.update} reg={p.reg} openId={openId} setOpenId={setOpenId} shared={{ ...p.rights, time: p.time, saving: questsUnsent(c.id), hides: c.is_dm && now && !personal,
        // a new personal one stays hidden until the DM has said who it's for
        ...(personal && { add: p.rights.add && !!first, start: { for: first, hidden: true } }),
        only: (q) => [q.for && nameOf(q.for), q.hidden && 'Hidden'].filter(Boolean).join(' · ') || undefined,
        about: (q) => <>
          {c.is_dm && now && <div className="row wrap">
            <label className="q-who">For<select value={q.for ?? ''} onChange={(e) => { const v = e.target.value || undefined; set(q.id, { for: v, tags: v ? tagsAs(q, 'personal') : questsShared(c) ? tagsAs(q, 'party') : q.tags }) }}>
              <option value="">The party</option>{c.members.map((m) => <option key={m.character} value={m.character}>{m.name}</option>)}{q.for && !c.members.some((m) => m.character === q.for) && <option value={q.for}>Someone who left</option>}</select></label>
            <label className="q-who"><input type="checkbox" checked={!!q.hidden} onChange={(e) => set(q.id, { hidden: e.target.checked || undefined })} />Hidden</label></div>}
          {c.is_dm && <NotesAbout campaign={c} link={{ kind: 'quest', id: q.id }} />}
        </>,
        rewards: (q) => <QuestRewardsBox key={q.id} campaign={c} quest={q} edit={p.rights.edit(q.id)} give={p.rights.rewards} set={(rewards) => set(q.id, { rewards })} /> }} />
    </>
  )
}

/** The campaign page's Quests part. */
export function PartyQuests({ campaign: c, openId }: { campaign: Campaign; openId?: string }) {
  const [open, setOpen] = useState<string | undefined>(openId), [side, setSide] = useState(false), p = usePartyQuests(c)!
  // the open quest says which list it's in: the DM can move it to the other
  const all = p.char.quests ?? [], q = all.find((x) => x.id === open), personal = c.is_dm && (q ? !!q.for : side), n = (own: boolean) => all.filter((x) => x.status === 'active' && !!x.for === own).length
  const turn = (to: boolean) => { setSide(to); setOpen(undefined) }
  return (
    <section className="card"><h2>Quests</h2>
      {c.is_dm && <span className="seg notes-sub"><button className={personal ? '' : 'on'} onClick={() => turn(false)}>Party quests ({n(false)})</button><button className={personal ? 'on' : ''} onClick={() => turn(true)}>Personal quests ({n(true)})</button></span>}
      <PartyQuestList key={String(personal)} campaign={c} openId={open} setOpenId={(id) => { setSide(personal); setOpen(id) }} personal={personal} />
    </section>
  )
}

/** A player's own quests: the character's, and those the DM gave it, which are kept with the campaign. */
export function ownQuests(p: ReturnType<typeof usePartyQuests>, c: Campaign | undefined, character: string | undefined, char: Character, update: Up, openId?: string) {
  if (!p || !c || !character) return { char, update, shared: undefined }
  const given = (p.char.quests ?? []).filter((q) => q.for === character), is = (id: string) => given.some((q) => q.id === id)
  if (!given.length) return { char, update, shared: undefined }
  const both = (x: Character): Character => ({ ...x, quests: [...given, ...(x.quests ?? [])] })
  return {
    char: both(char),
    update: (fn: (x: Character) => Character) => {
      update((x) => { const n = fn(both(x)); return { ...n, quests: n.quests?.filter((q) => !is(q.id)) } })
      p.update((k) => { const had = new Set(k.quests?.map((q) => q.id)), n = fn(k); return { ...k, quests: n.quests?.filter((q) => had.has(q.id)), questTags: n.questTags } })
    },
    shared: {
      add: true, edit: (id: string) => !is(id) || p.rights.edit(id), complete: (id: string) => !is(id) || p.rights.complete(id), own: (id: string) => !is(id), time: !openId || !is(openId) || p.time,
      rewards: (q: Quest) => is(q.id) && <QuestRewardsBox key={q.id} campaign={c} quest={q} edit={p.rights.edit(q.id)} give={p.rights.rewards} set={(rewards) => p.update((k) => ({ ...k, quests: k.quests?.map((x) => (x.id === q.id ? { ...x, rewards } : x)) }))} />,
    },
  }
}

const names = (list: Quest[]) => <ul>{list.map((q) => <li key={q.id}>{q.name.trim() || 'Untitled quest'}</li>)}</ul>
/** Ask before a character's main and side quests are taken off it. */
export const askToRemove = (name: string, list: Quest[], yes: string) => ask({ title: `Remove ${name}'s main and side quests?`, yes, danger: true, body: <>
  <p>This campaign has party quests, so {name} can only have personal ones. {list.length === 1 ? 'This one is' : 'These are'} removed:</p>{names(list)}<p>A backup of {name} is made first.</p></> })
export async function backUpFirst(id: string, name: string) {
  if (!await backUp(id)) throw new Error(`${name} already has ${BACKUP_LIMIT} backups of your own, so another can't be made. Delete one on your profile page first.`)
}

/** A character that's already in the campaign, or was changed outside it, has main or side quests of its own. */
export function OwnPartyQuests({ campaign: c, char, update }: { campaign: Campaign; char: Character; update: Up }) {
  const t = useTask(), list = (char.quests ?? []).filter(isPartys)
  if (!list.length || !questsShared(c)) return null
  return (
    <section className="card q-join"><h3>Main and side quests now belong to the party</h3>
      <p>{char.name} still has {list.length === 1 ? 'one' : 'some'}:</p>{names(list)}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row mt"><button className="primary" disabled={t.busy} onClick={() => update(partysToPersonal)}>Make {list.length === 1 ? 'it' : 'them'} personal</button>
        <button className="danger" disabled={t.busy} onClick={() => void askToRemove(char.name, list, 'Remove them').then((ok) => { if (ok) void t.run(async () => { await backUpFirst(char.id, char.name); update(withoutPartys) }) })}>Remove {list.length === 1 ? 'it' : 'them'}</button></div>
    </section>
  )
}
