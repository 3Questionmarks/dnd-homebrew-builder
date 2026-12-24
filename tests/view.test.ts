import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { Campaign, Member, PartyEvent } from '../src/online/campaigns'
import type { PartySheet } from '../src/online/party'
import { partyQuests } from '../src/online/quests'
import { may, NO_STASH } from '../src/online/stash'
import { homebrewSeen, playersOf, redactSheet, seenBy, type View } from '../src/online/view'
import { makeDb, rpc, signUp } from './support/db'

const m = (character: string, folder: string, mine: boolean, extra = {}) => ({ character, folder, mine, player: folder, name: character, coins: { gp: 5 }, visibility: null, ...extra }) as unknown as Member
const e = (id: number, who: string, character: string | null, priv: boolean) => ({ id, who, character, private: priv, mine: who === 'dm', about_me: character === 'own', kind: 'dm', text: `e${id}` }) as unknown as PartyEvent
const camp = {
  id: 'c', name: 'C', dm: 'dm', is_dm: true, invite: 'code', waiting: 2, seen: 0, version: 1,
  members: [m('vex', 'ann', false), m('bix', 'bob', false, { coins: null }), m('own', 'dm', true)],
  events: [e(4, 'bob', 'bix', true), e(3, 'dm', 'vex', true), e(2, 'ann', 'vex', true), e(1, 'bob', 'bix', false)],
  casts: [{ id: 'x', mine: true, from: null }, { id: 'y', mine: true, from: 'own' }], gifts: [],
  things: { ...NO_STASH, roles: [{ id: 'r', name: 'Gold keeper', perms: ['gold_take'], holders: ['vex'] }] },
  full: { version: 1, rules: { values: {}, required: [] }, homebrew: [{ id: '1', author: 'ann', approved: null, text: 'a' }, { id: '2', author: 'bob', approved: null, text: 'b' }, { id: '3', author: 'bob', approved: 'ok', text: 'changed' }] },
} as unknown as Campaign
const view = (player: string, sees: View['sees'] = {}): View => ({ player, sees })

describe('a campaign seen as a player', () => {
  it('takes the DM out and follows the player\'s roles', () => {
    const ann = seenBy(camp, view('ann')), bob = seenBy(camp, view('bob'))
    expect(ann).toMatchObject({ is_dm: false, invite: null, waiting: null, view: { name: 'ann', own: false } })
    expect(ann.members.filter((x) => x.mine).map((x) => x.character)).toEqual(['vex'])
    expect([may(ann, 'gold_take'), may(bob, 'gold_take'), may(ann, 'roles')]).toEqual([true, false, false])
    expect(ann.gifts).toBeUndefined()
  })
  it('leaves out other people\'s private history and unapproved homebrew', () => {
    const ann = seenBy(camp, view('ann'))
    expect(ann.events.map((x) => x.id)).toEqual([3, 2, 1])
    // but not a roll they were sent
    const sent = { ...camp, events: camp.events.map((x) => (x.id === 4 ? { ...x, shown_to: ['ann'] } : x)) }
    expect(seenBy(sent, view('ann')).events.map((x) => x.id)).toEqual([4, 3, 2, 1])
    expect(homebrewSeen(ann).map((h) => [h.id, h.text])).toEqual([['1', 'a'], ['3', null]])
    expect(homebrewSeen(camp)).toHaveLength(3)
  })
  it('leaves out the quests and notes only the DM has', () => {
    const quest = (id: string, more = {}) => ({ version: 1, data: { id, name: id, objectives: [], status: 'active' as const, ...more } })
    const c = { ...camp, notes: 3, board: { version: 1, quests: [quest('all'), quest('later', { hidden: true }), quest('hers', { for: 'vex' })] } } as Campaign, ids = (x: Campaign) => partyQuests(x).map((q) => q.id)
    expect([ids(c), ids(seenBy(c, view('ann'))), ids(seenBy(c, view('bob')))]).toEqual([['all', 'later', 'hers'], ['all', 'hers'], ['all']])
    expect(seenBy(c, view('ann')).notes).toBeUndefined()
  })
  it('hides coins the player may not see', () => {
    const coins = (c: Campaign) => c.members.map((x) => x.coins)
    expect(coins(seenBy(camp, view('bob', { vex: { coins: 'dm' } })))).toEqual([null, null, { gp: 5 }])
    expect(coins(seenBy(camp, view('ann', { vex: { coins: 'dm' } })))).toEqual([{ gp: 5 }, null, { gp: 5 }])
  })
  it('works for the DM\'s own character, and gives up when the player has left or it isn\'t the DM\'s campaign', () => {
    const own = seenBy(camp, view('dm'))
    expect(own.view?.own).toBe(true); expect(own.casts?.map((x) => x.id)).toEqual(['y']); expect(own.events.map((x) => x.id)).toEqual([3, 1])
    expect(seenBy(camp, view('gone'))).toBe(camp)
    const played = { ...camp, is_dm: false }; expect(seenBy(played, view('ann'))).toBe(played)
    expect(playersOf(camp).map((p) => p.id)).toEqual(['dm', 'ann', 'bob'])
  })
  it('takes hidden sections out of a sheet', () => {
    const s = { owner: 'ann', can_edit: true, hidden: ['journal'], pictures: { imgback: 'a', imgface: 'b' },
      data: { name: 'Vex', notes: 'n', currency: { gp: 1 }, portrait: { img: 'imgface' }, details: { age: '30', backstory: 'imgback' } } } as unknown as PartySheet
    const bob = redactSheet(s, 'vex', view('bob', { vex: { coins: 'dm', notes: 'all' } }))
    expect(bob.data).toEqual({ name: 'Vex', notes: 'n', portrait: { img: 'imgface' }, details: { age: '30' } })
    expect(bob.pictures).toEqual({ imgface: 'b' }); expect(bob.can_edit).toBe(false); expect(bob.hidden).toEqual(expect.arrayContaining(['coins', 'backstory', 'journal']))
    const ann = redactSheet(s, 'vex', view('ann'))
    expect(ann.data).toEqual(s.data); expect(ann.hidden).toEqual(['journal']); expect(ann.can_edit).toBe(false)
  })
})

describe('party_visibility', () => {
  let db: PGlite
  beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
  it('tells the DM, and only them, who sees what', async () => {
    const [dm, ann] = [await signUp(db, 'viewdm', 'long-enough'), await signUp(db, 'viewann', 'long-enough')]
    const camp = await rpc(db, dm, 'create_campaign', { p_name: 'V' }), code = (await rpc(db, dm, 'party_state'))[0].invite, id = crypto.randomUUID()
    await rpc(db, ann, 'create_character', { p_id: id, p_data: { name: 'Vex' }, p_history: {}, p_pictures: {}, p_format: 1 })
    await rpc(db, ann, 'join_campaign', { p_code: code, p_character: id })
    await rpc(db, ann, 'set_visibility', { p_character: id, p_visibility: { coins: 'me' } })
    const { SECTIONS } = await import('../src/online/sections')
    expect(await rpc(db, dm, 'party_visibility', { p_campaign: camp })).toEqual({ [id]: { ...Object.fromEntries(SECTIONS.map((s) => [s.id, s.start])), coins: 'me' } })
    await expect(rpc(db, ann, 'party_visibility', { p_campaign: camp })).rejects.toThrow('not_found')
    await expect(rpc(db, null, 'party_visibility', { p_campaign: camp })).rejects.toThrow()
  })
})
