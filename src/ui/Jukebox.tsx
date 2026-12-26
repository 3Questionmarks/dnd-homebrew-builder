import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useCampaigns, type Campaign } from '../online/campaigns'
import { placeIn, songFile, type NowPlaying, type Repeat, type Song } from '../online/music'
import { playMusic, savePlaylist, setMusic, songEnded, stepMusic } from '../online/party'
import { may } from '../online/stash'
import { useSeen } from '../online/view'
import { Deck, type DeckState } from '../music/deck'
import { isWhole, linkTo, nameOf, timeOf } from '../music/links'
import { setMusicPrefs, useMusicPrefs, useOnlyTab } from '../music/prefs'
import { useRoute } from '../route'
import { setSound, useSound } from '../sound'
import { Icon } from './Icon'
import { Link } from './Link'
import { useTask } from './useTask'

/** The campaign's music, in the corner of every page. It plays on when the player goes from a campaign to other pages. */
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
  const { box, state, preview, press, place } = useDeck(real, here ? now : null, prefs.volume)
  const chooses = may(c, 'music'), t = useTask()
  // the Music page has the playlists on it already
  const { page, parts } = useRoute(), editing = page === 'campaigns' && parts[0] === c.id && parts[1] === 'music'
  const open = prefs.open, video = here && song && song.kind !== 'file'
  const listen = () => { if (!sound.on) setSound({ on: true }); setMusicPrefs({ on: true }) }
  return (
    <aside className={`jukebox ${open ? 'open' : ''} ${song ? '' : 'idle'}`} aria-label="Jukebox">
      <div className="jb-head">
        <button className="jb-title" aria-expanded={open} title={open ? 'Make the jukebox smaller' : 'Open the jukebox'} onClick={() => setMusicPrefs({ open: !open })}>
          <Icon name="music" /><span>{song ? nameOf(song) : open ? 'Nothing playing' : ''}</span>{song && !now!.playing && <small>paused</small>}</button>
        {song && chooses && !open && <Toggle c={c} now={now!} busy={t.busy} run={t.run} />}
        {song && <button className="jb-ear" aria-label={on ? 'Stop the music for me' : 'Listen'} title={on ? 'Stop the music for me' : 'Listen'} onClick={() => (on ? setMusicPrefs({ on: false }) : listen())}><Icon name={on ? 'sound' : 'soundOff'} /></button>}
      </div>
      {/* YouTube wants its video in sight, and at least this big, for as long as it plays */}
      <div ref={box} className={`jb-video ${video ? song.kind : ''}`} hidden={!video} />
      {song && on && !mine && <p className="jb-say">Playing in another tab. <button className="small" onClick={take}>Play it here</button></p>}
      {here && song && state.is === 'blocked' && now!.playing && <p className="jb-say">{song.kind === 'spotify' ? <>Press here, or play in Spotify's player above. </> : null}<button className="on small" onClick={press}><Icon name="play" /> Listen</button></p>}
      {here && song && state.is === 'failed' && <p className="jb-say err">{state.why}</p>}
      {here && song && preview && <p className="jb-say">Spotify is only playing a preview. Sign in to Spotify in this browser for whole songs.</p>}
      {open && <>
        {song && <Place c={c} now={now!} place={place} chooses={chooses} run={t.run} />}
        {song && <SongLink song={song} />}
        {chooses && <Controls c={c} now={now} t={t} />}
        <div className="jb-row jb-volume"><span>Your volume</span>
          {song?.kind === 'spotify' ? <small className="muted">Spotify doesn't let other sites change its volume. Use your device's.</small>
            : <span className="img-size"><input type="range" min={0} max={100} value={prefs.volume} aria-label="Music volume" style={{ '--f': prefs.volume / 100 } as CSSProperties} onChange={(e) => setMusicPrefs({ volume: +e.target.value })} /></span>}</div>
        {chooses && !editing && <Picker c={c} now={now} t={t} />}
      </>}
      {t.error && <p className="jb-say err" role="alert">{t.error}</p>}
    </aside>
  )
}

/** Keeps the player in step with the campaign. `now` null: not here. */
function useDeck(c: Campaign, now: NowPlaying | null, volume: number) {
  const box = useRef<HTMLDivElement>(null), deck = useRef<Deck | null>(null), at = useRef(c), heard = useRef(false), failed = useRef(0)
  const [state, setState] = useState<DeckState>({ is: 'paused' }), [preview, setPreview] = useState(false)
  useEffect(() => { at.current = c }, [c])
  useEffect(() => {
    const d = deck.current = new Deck(box.current!, {
      state: (s, short) => { setState(s); setPreview(short); if (s.is === 'playing') { heard.current = true; failed.current = 0 } },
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
  return { box, state, preview, press: () => deck.current?.press(), place: () => deck.current?.place() ?? null }
}

/** Fill in a song's title and length in its playlist, the first time someone who may change it hears it. */
async function learnt(c: Campaign, song: Song, { title, secs }: { title?: string; secs?: number }) {
  const list = c.tunes?.lists?.find((l) => l.id === c.tunes!.now?.list), had = list?.songs.find((s) => s.id === song.id)
  if (!list || !had || (had.title || !title) && (had.secs || !secs)) return
  const songs = list.songs.map((s) => (s === had ? { ...s, title: s.title || (title ?? '').slice(0, 200), ...(s.secs || !secs ? {} : { secs: Math.round(secs) }) } : s))
  try { await savePlaylist(c.id, list.id, list.version, list.name, songs) } catch { /* it's only for show, and is tried again the next time it plays */ }
}

type Run = ReturnType<typeof useTask>['run']
function Toggle({ c, now, busy, run }: { c: Campaign; now: NowPlaying; busy: boolean; run: Run }) {
  const say = now.playing ? 'Pause for everyone' : 'Play for everyone'
  return <button className="jb-play" aria-label={say} title={say} disabled={busy} onClick={() => void run(() => setMusic(c.id, now.play, { paused: now.playing }))}><Icon name={now.playing ? 'pause' : 'play'} /></button>
}

function SongLink({ song }: { song: Song }) {
  const to = linkTo(song)
  return to ? <a className="jb-link" href={to} target="_blank" rel="noopener">Open in {song.kind === 'youtube' ? 'YouTube' : 'Spotify'}</a> : null
}

/** How far in it is. Those who choose the music can move it. */
function Place({ c, now, place, chooses, run }: { c: Campaign; now: NowPlaying; place: () => { at: number; secs?: number } | null; chooses: boolean; run: Run }) {
  const [, tick] = useState(0), [drag, setDrag] = useState<number | null>(null)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t) }, [])
  const p = place(), secs = p?.secs ?? now.song!.secs, at = Math.min(p?.at ?? placeIn(now), secs ?? Infinity)
  if (!secs || isWhole(now.song!)) return null
  const send = () => { if (drag !== null) void run(() => setMusic(c.id, now.play, { at: drag })).then(() => setDrag(null)) }
  const v = drag ?? at
  return (
    <div className="jb-row jb-place"><small>{timeOf(v)}</small>
      {chooses ? <span className="img-size"><input type="range" min={0} max={Math.floor(secs)} value={Math.floor(v)} aria-label="Where in the song" style={{ '--f': v / secs } as CSSProperties} onChange={(e) => setDrag(+e.target.value)} onPointerUp={send} onKeyUp={send} onBlur={send} /></span>
        : <span className="jb-bar"><span style={{ width: `${v / secs * 100}%` }} /></span>}
      <small>{timeOf(secs)}</small></div>
  )
}

const REPEAT: [Repeat, string][] = [['list', 'Repeat the playlist'], ['one', 'Repeat this song'], ['off', "Don't repeat"]]
function Controls({ c, now, t }: { c: Campaign; now: NowPlaying | null; t: ReturnType<typeof useTask> }) {
  const go = (what: 'next' | 'prev') => () => void t.run(() => stepMusic(c.id, now!.play, what)), song = now?.song, play = now?.play ?? 0
  return <>
    {song && <div className="jb-row jb-buttons">
      <button aria-label="Previous song" title="Previous song" disabled={t.busy} onClick={go('prev')}><Icon name="prev" /></button>
      <Toggle c={c} now={now} busy={t.busy} run={t.run} />
      <button aria-label="Next song" title="Next song" disabled={t.busy} onClick={go('next')}><Icon name="next" /></button>
      <button disabled={t.busy} onClick={() => void t.run(() => setMusic(c.id, play, { stop: true }))}>Stop</button></div>}
    <div className="jb-row">
      <button className={now?.shuffle ? 'on' : ''} aria-pressed={!!now?.shuffle} disabled={t.busy} onClick={() => void t.run(() => setMusic(c.id, play, { shuffle: !now?.shuffle }))}>Shuffle</button>
      <select aria-label="Repeat" disabled={t.busy} value={now?.repeat ?? 'list'} onChange={(e) => void t.run(() => setMusic(c.id, play, { repeat: e.target.value as Repeat }))}>{REPEAT.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></div>
  </>
}

/** Another playlist in one press, or any song of the one that's on. */
function Picker({ c, now, t }: { c: Campaign; now: NowPlaying | null; t: ReturnType<typeof useTask> }) {
  const lists = c.tunes?.lists ?? [], cur = now?.song ? lists.find((l) => l.id === now.list) : undefined
  return (
    <div className="jb-pick">
      <div className="jb-lists">{lists.map((l) => <button key={l.id} className={l === cur ? 'on' : ''} disabled={t.busy || !l.songs.length} title={l.songs.length ? `Play ${l.name}` : 'Nothing in it yet'} onClick={() => void t.run(() => playMusic(c.id, l.id))}>{l.name}</button>)}</div>
      {cur && cur.songs.length > 1 && <ol className="jb-songs">{cur.songs.map((s) => <li key={s.id}><button className={s.id === now!.song!.id ? 'cur' : ''} disabled={t.busy} onClick={() => void t.run(() => playMusic(c.id, cur.id, s.id))}><span>{nameOf(s)}</span>{s.secs ? <small>{timeOf(s.secs)}</small> : null}</button></li>)}</ol>}
      <Link to={['campaigns', c.id, 'music']} className="button small">{lists.length ? 'Edit playlists' : 'Add music'}</Link>
    </div>
  )
}
