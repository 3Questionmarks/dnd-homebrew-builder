import { useMemo } from 'react'
import type { Campaign } from '../online/campaigns'
import { MAX_MUSIC, MAX_OWN, type Change, type NowPlaying, type Playlist, type QueueChange, type Repeat } from '../online/music'
import { act, stepMusic, setMusic, playMusic, queueMusic, songEnded, voteSong } from '../online/party'
import { onlineState } from '../online/session'
import { may } from '../online/stash'
import { own, saveArgs, useOwn } from './own'

// A campaign's music and a player's own, the same way for the jukebox and the music pages.

export interface Shelf {
  /** the folder its uploads are in, which is the campaign's or the player's id */ id: string
  campaign?: Campaign; name: string
  /** missing for those who don't see them */ lists?: Playlist[]
  now: NowPlaying | null
  /** uploads used by playlists this player doesn't see */ held: string[]
  /** thumbs up and down for each song, by songKey */ votes?: Record<string, [number, number]>
  /** bytes of uploads it can hold */ room: number
  /** the database has tags, favourites, artists and the rest */ full: boolean
  may: { play: boolean; skip: boolean; queue: boolean; pick: boolean; edit: boolean }
  /** `base`: the version it was changed from, or null for a new one, whose id is made up here */ save(id: string, base: number | null, p: Change): Promise<void>
  remove(id: string): Promise<void>
  order(ids: string[]): Promise<void>
  pin(id: string, on: boolean): Promise<void>
  /** without a song: from its first one, or any when shuffled */ play(list: string, song?: string): Promise<unknown>
  /** `play`: the song it's about, so pressing just as it changes doesn't skip another */ step(play: number, what: 'next' | 'prev'): Promise<unknown>
  ended(play: number, secs?: number): Promise<unknown>
  set(play: number, s: { paused?: boolean; at?: number; stop?: true; repeat?: Repeat; shuffle?: boolean }): Promise<unknown>
  queue(q: QueueChange): Promise<unknown>
  vote?(play: number, up: boolean | null): Promise<unknown>
}

export function campaignShelf(c: Campaign): Shelf | null {
  const t = c.tunes
  if (!t) return null
  return {
    id: c.id, campaign: c, name: c.name, lists: t.lists, now: t.now, held: t.held ?? [], votes: t.votes, room: MAX_MUSIC, full: !!t.held || t.now?.vote !== undefined,
    may: { play: may(c, 'music_play'), skip: may(c, 'music_skip'), queue: may(c, 'music_queue'), pick: may(c, 'music_pick'), edit: may(c, 'music_edit') },
    save: (id, base, p) => act('save_playlist', saveArgs(c.id, id, base, p)), remove: (id) => act('delete_playlist', { p_campaign: c.id, p_id: id }),
    order: (ids) => act('order_playlists', { p_campaign: c.id, p_ids: ids }), pin: (id, on) => act('pin_playlist', { p_id: id, p_on: on }),
    play: (list, song) => playMusic(c.id, list, song), step: (play, what) => stepMusic(c.id, play, what), ended: (play, secs) => songEnded(c.id, play, secs),
    set: (play, s) => setMusic(c.id, play, s), queue: (q) => queueMusic(c.id, q),
    ...(t.now?.vote !== undefined ? { vote: (play: number, up: boolean | null) => voteSong(c.id, play, up) } : {}),
  }
}

const ALL = { play: true, skip: true, queue: true, pick: true, edit: true }
/** The player's own. Null when they aren't signed in, or the database hasn't got this yet. */
export function useOwnShelf(): Shelf | null {
  const { lists, now } = useOwn(), id = onlineState().user?.id
  return useMemo(() => (lists && id ? { ...own, ended: (play: number) => own.step(play, 'ended'), id, name: 'My playlists', lists, now, held: [], room: MAX_OWN, full: true, may: ALL } : null), [lists, now, id])
}
/** The shelf a campaign's pages show, kept while nothing has changed. */
export const useCampaignShelf = (c: Campaign | undefined) => useMemo(() => (c ? campaignShelf(c) : null), [c])
