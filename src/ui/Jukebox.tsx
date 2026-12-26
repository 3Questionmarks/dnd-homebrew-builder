import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useCampaigns, type Campaign } from '../online/campaigns'
import { placeIn, songFile, type NowPlaying, type Repeat, type Song } from '../online/music'
import { playMusic, queueMusic, savePlaylist, setMusic, songEnded, stepMusic } from '../online/party'
import { may } from '../online/stash'
import { useSeen } from '../online/view'
import { Deck, type DeckState } from '../music/deck'
import { linkTo, nameOf, newSongId, readLinks, songsFrom, timeOf } from '../music/links'
import { setMusicPrefs, useMusicPrefs, useOnlyTab } from '../music/prefs'
import { setSound, useSound } from '../sound'
import { Icon } from './Icon'
import { Link } from './Link'
import { useTask } from './useTask'

/** The campaign's music: an icon in the top left corner of every page, beside the sheet's quests. It plays on when the player goes from a campaign to other pages. */
export function Jukebox({ campaign: id }: { /** the one whose pages or character are open */ campaign?: string }) {
  const [last, setLast] = useState(id), { campaigns } = useCampaigns()
  if (id && id !== last) setLast(id)
  const real = campaigns.find((c) => c.id === (id ?? last)), seen = useSeen(real)
  return real?.tunes && seen ? <Box key={real.id} real={real} c={seen} /> : null
}

/** `real`: the campaign itself, where `c` is as the DM is viewing it. */
function Box({ real, c }: { real: Campaign; c: Campaign }) {
  const prefs = useMusicPrefs(), sound = useSound(), now = real.tunes!.now, song = now?.song ?? null
  const on = prefs.on && sound.on, { mine, take } = useOnlyTab(on && !!song), here = on && mine
  const { box, state, press, place } = useDeck(real, here ? now : null, prefs.volume)
  const plays = may(c, 'music_play'), t = useTask(), [open, setOpen] = useState(false), root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', key); window.addEventListener('pointerdown', away)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', away) }
  }, [open])
  const video = here && song?.kind === 'youtube', floats = !open && video, { spot, grab } = useDrag()
  const listen = () => { if (!sound.on) setSound({ on: true }); setMusicPrefs({ on: true }) }
  const title = song ? nameOf(song) : 'Nothing playing'
  return (
    <aside ref={root} className="jukebox" aria-label="Jukebox">
      <button className={`jb-icon ${song && on && now!.playing ? 'playing' : ''}`} aria-expanded={open} aria-label={open ? 'Close the jukebox' : 'Open the jukebox'} title={song ? `Jukebox: ${title}` : 'Jukebox'} onClick={() => setOpen(!open)}><Icon name={on ? 'music' : 'soundOff'} /></button>
      {/* one box for both, as moving the video to another would start it again. YouTube wants it in sight, and at least this big, for as long as it plays */}
      <div className={`jb-body ${open ? 'open' : floats ? 'floats' : 'shut'}`} style={floats ? spot : undefined}>
        <div className="jb-head" {...(floats ? { onPointerDown: grab, title: 'Drag to move' } : {})}>
          <span className="jb-title"><span>{title}</span>{song && !now!.playing && <small>paused</small>}</span>
          {song && open && <button className="jb-ear" aria-label={on ? 'Stop the music for me' : 'Listen'} title={on ? 'Stop the music for me' : 'Listen'} onClick={() => (on ? setMusicPrefs({ on: false }) : listen())}><Icon name={on ? 'sound' : 'soundOff'} /></button>}
        </div>
        <div ref={box} className={`jb-video ${video ? 'youtube' : ''}`} hidden={!video} />
        {song && on && !mine && <p className="jb-say">Playing in another tab. <button className="small" onClick={take}>Play it here</button></p>}
        {here && song && state.is === 'blocked' && now!.playing && <p className="jb-say"><button className="on small" onClick={press}><Icon name="play" /> Listen</button></p>}
        {here && song && state.is === 'failed' && <p className="jb-say err">{state.why}</p>}
        {open && <>
          {song && <Place c={c} now={now!} place={place} moves={plays} run={t.run} />}
          {song && <SongLink song={song} />}
          <Controls c={c} now={now} t={t} />
          <div className="jb-row jb-volume"><span>Your volume</span>
            <span className="img-size"><input type="range" min={0} max={100} value={prefs.volume} aria-label="Music volume" style={{ '--f': prefs.volume / 100 } as CSSProperties} onChange={(e) => setMusicPrefs({ volume: +e.target.value })} /></span></div>
          {may(c, 'music_queue') && <Queue c={c} now={now} />}
          {may(c, 'music_pick') && <Picker c={c} now={now} t={t} />}
          {may(c, 'music_edit') && <Link to={['campaigns', c.id, 'music']} className="button small jb-edit" onGo={() => setOpen(false)}>{c.tunes?.lists?.length ? 'Edit playlists' : 'Add music'}</Link>}
          {t.error && <p className="jb-say err" role="alert">{t.error}</p>}
        </>}
      </div>
    </aside>
  )
}

/** The small video can be dragged out of the way by its title. */
function useDrag() {
  const kept = useMusicPrefs().spot, [drag, setDrag] = useState<{ x: number; y: number }>(), { x, y } = drag ?? kept ?? { x: 0, y: .5 }
  const grab = (e: ReactPointerEvent<HTMLElement>) => {
    const el = e.currentTarget, r = el.parentElement!.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top
    const at = (m: PointerEvent) => ({ x: Math.min(1, Math.max(0, (m.clientX - dx) / window.innerWidth)), y: Math.min(1, Math.max(0, (m.clientY - dy) / window.innerHeight)) })
    e.preventDefault(); el.setPointerCapture(e.pointerId) // so the video doesn't take the pointer when it's over it
    const move = (m: PointerEvent) => setDrag(at(m)), end = (m: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end)
      if (m.type === 'pointerup') setMusicPrefs({ spot: at(m) })
      setDrag(undefined)
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
  return { grab, spot: { left: `clamp(.6rem, ${x * 100}vw, 100vw - 224px)`, top: `clamp(var(--nav, 0px) + .5rem, ${y * 100}vh, 100vh - 246px)` } }
}

/** Keeps the player in step with the campaign. `now` null: not here. */
function useDeck(c: Campaign, now: NowPlaying | null, volume: number) {
  const box = useRef<HTMLDivElement>(null), deck = useRef<Deck | null>(null), at = useRef(c), heard = useRef(false), failed = useRef(0)
  const [state, setState] = useState<DeckState>({ is: 'paused' })
  useEffect(() => { at.current = c }, [c])
  useEffect(() => {
    const d = deck.current = new Deck(box.current!, {
      state: (s) => { setState(s); if (s.is === 'playing') { heard.current = true; failed.current = 0 } },
      ended: (play, secs) => void songEnded(at.current.id, play, secs),
      learnt: (song, about) => void learnt(at.current, song, about),
    }, (ref) => songFile(at.current.id, ref))
    return () => { d.destroy(); deck.current = null }
  }, [])
  useEffect(() => { deck.current?.set(now, volume) }, [now, volume])
  // browsers keep a page silent until it has been clicked. Once it has played, a stop is the person's own doing
  const waits = state.is === 'blocked'
  useEffect(() => {
    if (!waits || heard.current) return
    const go = () => deck.current?.press()
    window.addEventListener('pointerup', go); window.addEventListener('keyup', go)
    return () => { window.removeEventListener('pointerup', go); window.removeEventListener('keyup', go) }
  }, [waits])
  // the DM's page passes over a song that can't be played by anyone, though not for ever if none of them can
  const gone = state.is === 'failed' && state.gone && c.is_dm && now?.playing ? now.play : null
  useEffect(() => {
    if (gone === null || failed.current >= 5) return
    const wait = setTimeout(() => { failed.current++; void stepMusic(at.current.id, gone, 'next').catch(() => {}) }, 4000)
    return () => clearTimeout(wait)
  }, [gone])
  return { box, state, press: () => deck.current?.press(), place: () => deck.current?.place() ?? null }
}

/** Fill in a song's title and length in its playlist, the first time someone who may change it hears it. */
async function learnt(c: Campaign, song: Song, { title, secs }: { title?: string; secs?: number }) {
  const list = c.tunes?.lists?.find((l) => l.id === c.tunes!.now?.list), had = list?.songs.find((s) => s.id === song.id)
  if (!list || !had || !may(c, 'music_edit') || (had.title || !title) && (had.secs || !secs)) return
  const songs = list.songs.map((s) => (s === had ? { ...s, title: s.title || (title ?? '').slice(0, 200), ...(s.secs || !secs ? {} : { secs: Math.round(secs) }) } : s))
  try { await savePlaylist(c.id, list.id, list.version, list.name, songs) } catch { /* it's only for show, and is tried again the next time it plays */ }
}

type Run = ReturnType<typeof useTask>['run']
function Toggle({ c, now, busy, run }: { c: Campaign; now: NowPlaying; busy: boolean; run: Run }) {
  const say = now.playing ? 'Pause for everyone' : 'Play for everyone'
  return <button aria-label={say} title={say} disabled={busy} onClick={() => void run(() => setMusic(c.id, now.play, { paused: now.playing }))}><Icon name={now.playing ? 'pause' : 'play'} /></button>
}

function SongLink({ song }: { song: Song }) {
  const to = linkTo(song)
  return to ? <a className="jb-link" href={to} target="_blank" rel="noopener">Open in YouTube</a> : null
}

/** How far in it is. `moves`: this player may change it. */
function Place({ c, now, place, moves, run }: { c: Campaign; now: NowPlaying; place: () => { at: number; secs?: number } | null; moves: boolean; run: Run }) {
  const [, tick] = useState(0), [drag, setDrag] = useState<number | null>(null)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t) }, [])
  const p = place(), secs = p?.secs ?? now.song!.secs, at = Math.min(p?.at ?? placeIn(now), secs ?? Infinity)
  if (!secs) return null
  const send = () => { if (drag !== null) void run(() => setMusic(c.id, now.play, { at: drag })).then(() => setDrag(null)) }
  const v = drag ?? at
  return (
    <div className="jb-row jb-place"><small>{timeOf(v)}</small>
      {moves ? <span className="img-size"><input type="range" min={0} max={Math.floor(secs)} value={Math.floor(v)} aria-label="Where in the song" style={{ '--f': v / secs } as CSSProperties} onChange={(e) => setDrag(+e.target.value)} onPointerUp={send} onKeyUp={send} onBlur={send} /></span>
        : <span className="jb-bar"><span style={{ width: `${v / secs * 100}%` }} /></span>}
      <small>{timeOf(secs)}</small></div>
  )
}

const REPEAT: [Repeat, string][] = [['list', 'Repeat the playlist'], ['one', 'Repeat this song'], ['off', "Don't repeat"]]
function Controls({ c, now, t }: { c: Campaign; now: NowPlaying | null; t: ReturnType<typeof useTask> }) {
  const go = (what: 'next' | 'prev') => () => void t.run(() => stepMusic(c.id, now!.play, what)), song = now?.song, play = now?.play ?? 0
  const plays = may(c, 'music_play'), skips = may(c, 'music_skip'), picks = may(c, 'music_pick')
  return <>
    {song && (plays || skips || picks) && <div className="jb-row jb-buttons">
      {skips && <button aria-label="Previous song" title="Previous song" disabled={t.busy} onClick={go('prev')}><Icon name="prev" /></button>}
      {plays && <Toggle c={c} now={now} busy={t.busy} run={t.run} />}
      {skips && <button aria-label="Next song" title="Next song" disabled={t.busy} onClick={go('next')}><Icon name="next" /></button>}
      {picks && <button disabled={t.busy} onClick={() => void t.run(() => setMusic(c.id, play, { stop: true }))}>Stop</button>}</div>}
    {picks && <div className="jb-row">
      <button className={now?.shuffle ? 'on' : ''} aria-pressed={!!now?.shuffle} disabled={t.busy} onClick={() => void t.run(() => setMusic(c.id, play, { shuffle: !now?.shuffle }))}>Shuffle</button>
      <select aria-label="Repeat" disabled={t.busy} value={now?.repeat ?? 'list'} onChange={(e) => void t.run(() => setMusic(c.id, play, { repeat: e.target.value as Repeat }))}>{REPEAT.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></div>}
  </>
}

/** The songs lined up to play before the playlist goes on. */
function Queue({ c, now }: { c: Campaign; now: NowPlaying | null }) {
  const t = useTask(), up = now?.up ?? [], lists = (c.tunes?.lists ?? []).filter((l) => l.songs.length), [adding, setAdding] = useState(false), [text, setText] = useState(''), [at, setAt] = useState<string>()
  const list = lists.find((l) => l.id === (at ?? now?.list)) ?? lists[0], links = readLinks(text).found.flatMap((f) => (f.song ? [f.song] : []))
  const add = () => void t.run(async () => {
    const { songs } = await songsFrom(links)
    if (!songs.length) throw new Error("That can't be played here: it's private, removed, or its owner doesn't let it play on other sites.")
    await queueMusic(c.id, { add: songs }); setText('')
  })
  return (
    <div className="jb-pick jb-queue">
      <div className="jb-row"><strong>Queue</strong><button className={`small ${adding ? 'on' : ''}`} aria-expanded={adding} onClick={() => setAdding(!adding)}>Add songs</button></div>
      {up.length > 0 && <ol className="jb-up">{up.map((s, i) => <li key={s.id}><span title={nameOf(s)}>{nameOf(s)}</span>
        <button className="small" aria-label={`Move ${nameOf(s)} up`} title="Move up" disabled={t.busy || !i} onClick={() => void t.run(() => queueMusic(c.id, { move: s.id, to: i - 1 }))}>↑</button>
        <button className="small" aria-label={`Move ${nameOf(s)} down`} title="Move down" disabled={t.busy || i === up.length - 1} onClick={() => void t.run(() => queueMusic(c.id, { move: s.id, to: i + 1 }))}>↓</button>
        <button className="small danger" aria-label={`Take ${nameOf(s)} out of the queue`} title="Remove" disabled={t.busy} onClick={() => void t.run(() => queueMusic(c.id, { remove: s.id }))}>×</button></li>)}</ol>}
      {adding && <>
        <form className="jb-row" onSubmit={(e) => { e.preventDefault(); if (links.length) add() }}><input aria-label="YouTube link to queue" placeholder="YouTube link" value={text} disabled={t.busy} onChange={(e) => setText(e.target.value)} /><button className="on small" disabled={t.busy || !links.length}>Add</button></form>
        {list && <>
          <div className="jb-row"><select aria-label="Playlist to queue from" value={list.id} onChange={(e) => setAt(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
          <ol className="jb-songs">{list.songs.map((s) => <li key={s.id}><button title="Add to the queue" aria-label={`Queue ${nameOf(s)}`} disabled={t.busy} onClick={() => void t.run(() => queueMusic(c.id, { add: [{ ...s, id: newSongId() }] }))}><span>{nameOf(s)}</span><small>+</small></button></li>)}</ol></>}
      </>}
      {t.error && <p className="jb-say err" role="alert">{t.error}</p>}
    </div>
  )
}

/** Another playlist in one press, or any song of the one that's on. */
function Picker({ c, now, t }: { c: Campaign; now: NowPlaying | null; t: ReturnType<typeof useTask> }) {
  const lists = c.tunes?.lists ?? [], cur = now?.song ? lists.find((l) => l.id === now.list) : undefined
  if (!lists.length) return null
  return (
    <div className="jb-pick">
      <div className="jb-lists">{lists.map((l) => <button key={l.id} className={l === cur ? 'on' : ''} disabled={t.busy || !l.songs.length} title={l.songs.length ? `Play ${l.name}` : 'Nothing in it yet'} onClick={() => void t.run(() => playMusic(c.id, l.id))}>{l.name}</button>)}</div>
      {cur && cur.songs.length > 1 && <ol className="jb-songs">{cur.songs.map((s) => <li key={s.id}><button className={s.id === now!.song!.id ? 'cur' : ''} disabled={t.busy} onClick={() => void t.run(() => playMusic(c.id, cur.id, s.id))}><span>{nameOf(s)}</span>{s.secs ? <small>{timeOf(s.secs)}</small> : null}</button></li>)}</ol>}
    </div>
  )
}
