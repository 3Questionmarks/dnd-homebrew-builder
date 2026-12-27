import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useCampaigns } from '../online/campaigns'
import { placeIn, songFile, type NowPlaying, type Repeat, type Song } from '../online/music'
import { useSeen } from '../online/view'
import { Deck, type About, type DeckState } from '../music/deck'
import { byOf, linkTo, nameOf, newSongId, readLinks, songsFrom, timeOf } from '../music/links'
import { makeWay, useOwn } from '../music/own'
import { inOrder, matches } from '../music/order'
import { popOut, type Popped } from '../popout'
import { loudness, setMusicPrefs, setSongLevel, songLevel, useHushed, useMusicPrefs, useOnlyTab, type Spot } from '../music/prefs'
import { useCampaignShelf, useOwnShelf, type Shelf } from '../music/shelf'
import { readTags } from '../music/tags'
import { setSound, useSound } from '../sound'
import { Icon } from './Icon'
import { PinButton } from './PinButton'
import { Link } from './Link'
import { UpNext } from './UpNext'
import { useTask } from './useTask'

/** Music: an icon in the top left corner of every page, beside the sheet's quests. It has the campaign's, which plays on when the player goes from a campaign to other pages, and their own. */
export function Jukebox({ campaign: id, on }: { /** the one whose pages or character are open */ campaign?: string; /** the setting to have one at all */ on: boolean }) {
  const [last, setLast] = useState(id), { campaigns } = useCampaigns()
  if (id && id !== last) setLast(id)
  const c = campaigns.find((x) => x.id === (id ?? last)), real = useCampaignShelf(c), seen = useCampaignShelf(useSeen(c)), own = useOwnShelf()
  const [pop, setPop] = useState<Popped | null>(null), shown = on && (!!real || !!own)
  const gone = useRef<Popped | null>(null)
  useEffect(() => { gone.current = pop }, [pop])
  // closed with the jukebox, though not when it's only pinned or unpinned
  useEffect(() => () => gone.current?.close(), [])
  useEffect(() => { if (!shown) pop?.close() }, [shown, pop])
  const out = () => popOut({ title: 'Jukebox', width: 340, height: 600 }, setPop)
  return shown ? <Box real={real} seen={seen} own={own} pop={pop} out={out} /> : null
}

/** YouTube's smallest, with the title above it. */
const LEAST = { w: 200, h: 245 }

/** `real`: the campaign's music, and `seen`: the same as the DM is viewing it. `pop`: the window it's in, when that's its own. */
function Box({ real, seen, own, pop, out }: { real: Shelf | null; seen: Shelf | null; own: Shelf | null; pop: Popped | null; out: () => Promise<void> }) {
  const prefs = useMusicPrefs(), sound = useSound(), waits = useOwn().wait
  // the campaign's goes first while it plays, for someone who's listening to it. Otherwise it's whichever is on
  const theirs = prefs.on && real?.now?.song ? real.now : null, mineOn = own?.now?.song ? own.now : null, way = !theirs ? 'none' : theirs.playing ? 'playing' : 'paused'
  useEffect(() => makeWay(way), [way])
  const ours = !theirs || (!theirs.playing && !!mineOn?.playing), now = ours ? mineOn : theirs, from = ours ? own : real, song = now?.song ?? null
  // their own waits where it was when the jukebox is turned off, or isn't there for the character that's opened
  const quit = useRef(() => {}), { mine, take } = useOnlyTab(sound.on && !!song)
  useEffect(() => { quit.current = () => { if (ours && mine && now?.playing) void own?.set(now.play, { paused: true }) } })
  useEffect(() => () => quit.current(), [])
  const hushed = useHushed(), tiny = useTiny(pop) && song?.kind === 'youtube', here = sound.on && mine && !hushed && !!song
  const [box, setBox] = useState<HTMLDivElement | null>(null), { state, press, place, leaving } = useDeck(from, box, here && !tiny ? now : null, loudness(prefs, song))
  const t = useTask(), [open, setOpen] = useState(false), [tab, setTab] = useState<'theirs' | 'own'>()
  // what's open is what was picked, and at first whichever is on
  const shelf = (tab === 'own' || (!tab && ours && (mineOn || !real?.now?.song)) || !seen ? own : null) ?? seen ?? own!, showing = shelf.now, shown = showing?.song ?? null, sounding = shelf.id === from?.id && here
  const video = here && !tiny && (song?.kind === 'youtube' || leaving), small = !pop && !open && video, full = !!pop || open
  const { style, grab, size } = usePlace(small ? 'small' : 'panel')
  const top = full ? shown : song, topNow = full ? showing : now, title = top ? nameOf(top) : 'Nothing playing', say = pop ? 'Bring the jukebox back here' : open ? 'Close the jukebox' : 'Open the jukebox'
  const heard = shelf === own ? sound.on : prefs.on && sound.on
  const listen = () => { if (!sound.on) setSound({ on: true }); if (shelf !== own) setMusicPrefs({ on: true }) }
  const body = (
    <div className={`jb-body ${pop ? 'popped' : open ? 'open' : small ? 'floats' : 'shut'}`} style={pop || !(open || small) ? undefined : style}>
      <div className="jb-head" {...(pop ? {} : { onPointerDown: grab })}>
        <span className="jb-title"><span title={title}>{title}</span>{top && (!topNow!.playing ? <small>{full && shelf === own && waits ? 'waiting' : 'paused'}</small> : top.loop && <small>looping</small>)}</span>
        {shown && full && shelf !== own && <button className="jb-ear" aria-label={heard ? 'Stop the music for me' : 'Listen'} title={heard ? 'Stop the music for me' : 'Listen'} onClick={() => (heard ? setMusicPrefs({ on: false }) : listen())}><Icon name={heard ? 'sound' : 'soundOff'} /></button>}
        {!pop && <button className="jb-out" aria-label="Pop out" title="Pop out into its own window" disabled={t.busy} onClick={() => void t.run(out)}>⧉</button>}
        {pop && <PinButton pop={pop} t={t} />}
        {open && !pop && <button aria-label="Close" title="Close" onClick={() => setOpen(false)}>✕</button>}
      </div>
      {full && shown && byOf(shown) && <p className="jb-by">{byOf(shown)}</p>}
      {/* YouTube wants the video in sight, and at least 200 by 200, for as long as it plays */}
      <div ref={setBox} className={`jb-video ${video ? 'youtube' : ''}`} hidden={!video} />
      {here && tiny && <p className="jb-say">Make this window bigger to play the video.</p>}
      {song && sound.on && !mine && <p className="jb-say">Playing in another tab. <button className="small" onClick={take}>Play it here</button></p>}
      {here && state.is === 'blocked' && now!.playing && <p className="jb-say"><button className="on small" onClick={press}><Icon name="play" /> Listen</button></p>}
      {here && state.is === 'failed' && <p className="jb-say err">{state.why}</p>}
      {t.error && <p className="jb-say err" role="alert">{t.error}</p>}
      {full && <>
        {seen && own && <div className="seg jb-tabs">{([['theirs', 'Campaign'], ['own', 'Mine']] as const).map(([id, name]) => <button key={id} className={(id === 'own') === (shelf === own) ? 'on' : ''} aria-pressed={(id === 'own') === (shelf === own)} onClick={() => setTab(id)}>{name}</button>)}</div>}
        {shelf === own && waits && <p className="jb-say">Yours goes on when the campaign's music stops.</p>}
        {shelf === own && shown && !sound.on && <p className="jb-say"><button className="small" onClick={listen}>Turn sound on</button></p>}
        <Panel key={shelf.id} s={shelf} now={showing} place={sounding ? place : null} t={t} waits={shelf === own && waits} volume={prefs.volume} />
      </>}
      {!pop && <div className="jb-grip" onPointerDown={size} />}
    </div>
  )
  return (
    <aside className="jukebox" aria-label="Jukebox">
      <button className={`jb-icon ${song && sound.on && now!.playing ? 'playing' : ''}`} aria-expanded={open} aria-label={say} title={pop ? say : song ? `Jukebox: ${nameOf(song)}` : 'Jukebox'} onClick={() => { if (pop) { pop.close(); setOpen(true) } else setOpen(!open) }}><Icon name={sound.on && (prefs.on || !real?.now?.song || !!mineOn?.playing) ? 'music' : 'soundOff'} /></button>
      {pop ? createPortal(body, pop.root) : body}
    </aside>
  )
}

/** Everything about the campaign's music, or the player's own. `place`: where the song is, when it's heard here. */
function Panel({ s, now, place, t, waits, volume }: { s: Shelf; now: NowPlaying | null; place: (() => { at: number; secs?: number } | null) | null; t: ReturnType<typeof useTask>; waits: boolean; volume: number }) {
  const song = now?.song, own = !s.campaign
  return <>
    {song && <Place s={s} now={now} place={place} run={t.run} />}
    {song && <div className="jb-row jb-about"><SongLink song={song} /><span className="spacer" />{s.vote && now.vote !== undefined && <Thumbs s={s} now={now} t={t} />}</div>}
    <Controls s={s} now={now} t={t} waits={waits} />
    <div className="jb-row jb-volume"><span>Your volume</span>
      <span className="img-size"><input type="range" min={0} max={100} value={volume} aria-label="Music volume" style={{ '--f': volume / 100 } as CSSProperties} onChange={(e) => setMusicPrefs({ volume: +e.target.value })} /></span></div>
    {song && <SongLevel song={song} />}
    {s.lists && <div className="jb-pick jb-queue"><UpNext s={s} />{s.may.queue && <AddToQueue s={s} now={now} />}</div>}
    {s.may.pick && <Picker s={s} now={now} t={t} />}
    {s.may.edit && <Link to={own ? ['music'] : ['campaigns', s.id, 'music']} className="button small jb-edit" onGo={() => window.focus()}>{s.lists?.length ? 'Edit playlists' : 'Add music'}</Link>}
  </>
}

/** What this player thinks of the song. The DM only sees how many. */
function Thumbs({ s, now, t }: { s: Shelf; now: NowPlaying; t: ReturnType<typeof useTask> }) {
  const one = (up: boolean, say: string) => <button className={now.vote === up ? 'on' : ''} aria-pressed={now.vote === up} aria-label={say} title={`${say}. Nobody sees who said so`} disabled={t.busy} onClick={() => void t.run(() => s.vote!(now.play, now.vote === up ? null : up))}><Icon name={up ? 'thumbUp' : 'thumbDown'} /></button>
  return <span className="jb-thumbs">{one(true, 'I like this song')}{one(false, "I don't like this song")}</span>
}

/** Whether its own window has been made too small for a YouTube video. */
function useTiny(pop: Popped | null) {
  const [tiny, setTiny] = useState(false)
  useEffect(() => {
    const w = pop?.root.ownerDocument.defaultView
    if (!w) return
    const look = () => setTiny(w.innerWidth < LEAST.w || w.innerHeight < LEAST.h)
    look(); w.addEventListener('resize', look)
    return () => { w.removeEventListener('resize', look); setTiny(false) }
  }, [pop])
  return tiny
}

/** Drag it by its title, and resize it by its corner. The panel and the small video each keep their own place. */
function usePlace(which: 'panel' | 'small') {
  const kept = useMusicPrefs()[which], [drag, setDrag] = useState<Spot>(), s = drag ?? kept ?? {}
  const start = (change: (m: PointerEvent, e: { x: number; y: number }, r: DOMRect) => Spot) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button || (e.target as Element).closest('button')) return
    const el = e.currentTarget, r = el.closest('.jb-body')!.getBoundingClientRect(), from = { x: e.clientX, y: e.clientY }, was = { ...s, x: r.left / window.innerWidth, y: r.top / window.innerHeight }
    const at = (m: PointerEvent) => ({ ...was, ...change(m, from, r) })
    e.preventDefault(); el.setPointerCapture(e.pointerId) // so the video doesn't take the pointer when it's over it
    const move = (m: PointerEvent) => setDrag(at(m)), end = (m: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end)
      if (m.type === 'pointerup' && (m.clientX !== from.x || m.clientY !== from.y)) setMusicPrefs({ [which]: at(m) })
      setDrag(undefined)
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
  const part = (n: number) => Math.min(1, Math.max(0, n))
  const grab = start((m, from, r) => ({ x: part((r.left + m.clientX - from.x) / window.innerWidth), y: part((r.top + m.clientY - from.y) / window.innerHeight) }))
  const size = start((m, from, r) => ({ w: Math.max(212, Math.min(window.innerWidth - r.left - 8, r.width + m.clientX - from.x)), h: Math.max(LEAST.h, Math.min(window.innerHeight - r.top - 8, r.height + m.clientY - from.y)) }))
  const w = s.w ?? (which === 'small' ? 212 : 320), h = s.h ?? (which === 'small' ? LEAST.h : 300), x = s.x ?? (which === 'small' ? 0 : undefined), y = s.y ?? .5
  // the panel is only as tall as what's in it. Both are kept inside the page when that's made smaller
  const style: CSSProperties = { width: w, ...(s.h ? { [which === 'small' ? 'height' : 'maxHeight']: `min(${h}px, 100vh - var(--nav, 0px) - 1rem)`, '--h': `${h}px` } : {}), ...(x === undefined ? {} : { position: 'fixed', left: `clamp(.6rem, ${x * 100}vw, 100vw - ${w}px - .6rem)`, top: `clamp(var(--nav, 0px) + .5rem, ${y * 100}vh, 100vh - ${h}px - .5rem)` }) } as CSSProperties
  return { grab, size, style }
}

/** Keeps the player in step with what's on. `now` null: nothing, or not here. */
function useDeck(from: Shelf | null, box: HTMLElement | null, now: NowPlaying | null, volume: number) {
  const deck = useRef<Deck | null>(null), at = useRef(from), heard = useRef(false), failed = useRef(0)
  const [state, setState] = useState<DeckState>({ is: 'paused' }), [leaving, setLeaving] = useState(false)
  useEffect(() => { at.current = from }, [from])
  useEffect(() => {
    if (!box) return
    heard.current = false // a new window wants a click of its own
    const its = (n: NowPlaying) => (at.current?.id === n.of ? at.current : null)
    const d = deck.current = new Deck(box, {
      state: (s) => { setState(s); if (s.is === 'playing') { heard.current = true; failed.current = 0 } },
      ended: (n, secs) => void its(n)?.ended(n.play, secs),
      learnt: (n, about) => { const s = its(n); if (s) void learnt(s, n, about) },
      leaving: setLeaving,
    }, (ref, of) => songFile(of!, ref))
    return () => { d.destroy(); deck.current = null }
  }, [box])
  useEffect(() => { deck.current?.set(now, volume) }, [now, volume, box])
  // browsers keep a page silent until it has been clicked. Once it has played, a stop is the person's own doing
  const waits = state.is === 'blocked', view = box?.ownerDocument.defaultView
  useEffect(() => {
    if (!waits || !view || heard.current) return
    const go = () => deck.current?.press()
    view.addEventListener('pointerup', go); view.addEventListener('keyup', go)
    return () => { view.removeEventListener('pointerup', go); view.removeEventListener('keyup', go) }
  }, [waits, view])
  // a song that can't be played by anyone is passed over, by the DM's page for a campaign's, though not for ever if none of them can
  const gone = state.is === 'failed' && state.gone && (!from?.campaign || from.campaign.is_dm) && now?.playing ? now.play : null
  useEffect(() => {
    if (gone === null || failed.current >= 5) return
    const wait = setTimeout(() => { failed.current++; void at.current?.step(gone, 'next').catch(() => {}) }, 4000)
    return () => clearTimeout(wait)
  }, [gone])
  return { state, leaving, press: () => deck.current?.press(), place: useCallback(() => deck.current?.place() ?? null, []) }
}

/** Fill in what a song's playlist doesn't say about it yet, the first time someone who may change it hears it. */
async function learnt(s: Shelf, { song, list: at }: NowPlaying, { title, artist, secs }: About) {
  const list = s.lists?.find((l) => l.id === at), had = list?.songs.find((x) => x.id === song?.id)
  if (!list || !had || !s.may.edit) return
  const more: Partial<Song> = { ...(!had.title && title ? { title: title.slice(0, 200) } : {}), ...(!had.secs && secs ? { secs: Math.round(secs) } : {}) }
  if (s.full && had.artist === undefined) {
    const tags = had.kind === 'file' ? await songFile(s.id, had.ref).then((b) => (b ? readTags(b) : undefined)).catch(() => undefined) : { artist, album: undefined }
    if (tags && (had.kind === 'file' || artist)) Object.assign(more, { artist: tags.artist ?? '' }, tags.album && had.album === undefined ? { album: tags.album } : {})
  }
  if (!Object.keys(more).length) return
  try { await s.save(list.id, list.version, { name: list.name, songs: list.songs.map((x) => (x === had ? { ...x, ...more } : x)) }) } catch { /* it's only for show, and is tried again the next time it plays */ }
}

type Run = ReturnType<typeof useTask>['run']

/** For a song that's louder or quieter than the rest. It's remembered for the next time this person hears it. */
function SongLevel({ song }: { song: Song }) {
  const level = songLevel(useMusicPrefs(), song)
  return (
    <div className="jb-row jb-volume"><span>This song</span>
      <span className="img-size"><input type="range" min={0} max={200} step={5} value={level} aria-label="Volume of this song" style={{ '--f': level / 200 } as CSSProperties} onChange={(e) => setSongLevel(song, +e.target.value)} /></span>
      <button className="small" disabled={level === 100} title="Back to 100%" onClick={() => setSongLevel(song, 100)}>{level}%</button></div>
  )
}

function SongLink({ song }: { song: Song }) {
  const to = linkTo(song)
  return to ? <a className="jb-link" href={to} target="_blank" rel="noopener">Open in YouTube</a> : null
}

/** How far in it is. */
function Place({ s, now, place, run }: { s: Shelf; now: NowPlaying; place: (() => { at: number; secs?: number } | null) | null; run: Run }) {
  const [, tick] = useState(0), [drag, setDrag] = useState<number | null>(null)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t) }, [])
  const p = place?.(), secs = p?.secs ?? now.song!.secs, at = Math.min(p?.at ?? placeIn(now), secs ?? Infinity)
  if (!secs) return null
  const send = () => { if (drag !== null) void run(() => s.set(now.play, { at: drag })).then(() => setDrag(null)) }
  const v = drag ?? at
  return (
    <div className="jb-row jb-place"><small>{timeOf(v)}</small>
      {s.may.play ? <span className="img-size"><input type="range" min={0} max={Math.floor(secs)} value={Math.floor(v)} aria-label="Where in the song" style={{ '--f': v / secs } as CSSProperties} onChange={(e) => setDrag(+e.target.value)} onPointerUp={send} onKeyUp={send} onBlur={send} /></span>
        : <span className="jb-bar"><span style={{ width: `${v / secs * 100}%` }} /></span>}
      <small>{timeOf(secs)}</small></div>
  )
}

const REPEAT: [Repeat, string][] = [['list', 'Repeat the playlist'], ['one', 'Repeat this song'], ['off', "Don't repeat"]]
function Controls({ s, now, t, waits }: { s: Shelf; now: NowPlaying | null; t: ReturnType<typeof useTask>; waits: boolean }) {
  const go = (what: 'next' | 'prev') => () => void t.run(() => s.step(now!.play, what)), song = now?.song, play = now?.play ?? 0
  const { play: plays, skip: skips, pick: picks } = s.may, on = !!now?.playing || waits, toggle = `${on ? 'Pause' : 'Play'}${s.campaign ? ' for everyone' : ''}`
  return <>
    {song && (plays || skips || picks) && <div className="jb-row jb-buttons">
      {skips && <button aria-label="Previous song" title="Previous song" disabled={t.busy} onClick={go('prev')}><Icon name="prev" /></button>}
      {plays && <button aria-label={toggle} title={toggle} disabled={t.busy} onClick={() => void t.run(() => s.set(play, { paused: on }))}><Icon name={on ? 'pause' : 'play'} /></button>}
      {skips && <button aria-label="Next song" title="Next song" disabled={t.busy} onClick={go('next')}><Icon name="next" /></button>}
      {picks && <button disabled={t.busy} onClick={() => void t.run(() => s.set(play, { stop: true }))}>Stop</button>}</div>}
    {picks && <div className="jb-row">
      <button className={now?.shuffle ? 'on' : ''} aria-pressed={!!now?.shuffle} disabled={t.busy} onClick={() => void t.run(() => s.set(play, { shuffle: !now?.shuffle }))}>Shuffle</button>
      <select aria-label="Repeat" disabled={t.busy} value={now?.repeat ?? 'list'} onChange={(e) => void t.run(() => s.set(play, { repeat: e.target.value as Repeat }))}>{REPEAT.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></div>}
  </>
}

/** Songs to go before the rest of the playlist, from a link or any playlist. */
function AddToQueue({ s, now }: { s: Shelf; now: NowPlaying | null }) {
  const t = useTask(), lists = inOrder((s.lists ?? []).filter((l) => l.songs.length)), [adding, setAdding] = useState(false), [text, setText] = useState(''), [at, setAt] = useState<string>()
  const list = lists.find((l) => l.id === (at ?? now?.list)) ?? lists[0], links = readLinks(text).found.flatMap((f) => (f.song ? [f.song] : []))
  const add = () => void t.run(async () => {
    const { songs } = await songsFrom(links, s.full)
    if (!songs.length) throw new Error("That can't be played here: it's private, removed, or its owner doesn't let it play on other sites.")
    await s.queue({ add: songs }); setText('')
  })
  return <>
    <button className={`small jb-adds ${adding ? 'on' : ''}`} aria-expanded={adding} onClick={() => setAdding(!adding)}>Add songs</button>
    {adding && <>
      <form className="jb-row" onSubmit={(e) => { e.preventDefault(); if (links.length) add() }}><input aria-label="YouTube link to queue" placeholder="YouTube link" value={text} disabled={t.busy} onChange={(e) => setText(e.target.value)} /><button className="on small" disabled={t.busy || !links.length}>Add</button></form>
      {list && <>
        <div className="jb-row"><select aria-label="Playlist to queue from" value={list.id} onChange={(e) => setAt(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
        <ol className="jb-songs">{list.songs.map((x) => <li key={x.id}><button title="Add to the queue" aria-label={`Queue ${nameOf(x)}`} disabled={t.busy} onClick={() => void t.run(() => s.queue({ add: [{ ...x, id: newSongId() }] }))}><span>{nameOf(x)}</span><small>+</small></button></li>)}</ol></>}
    </>}
    {t.error && <p className="jb-say err" role="alert">{t.error}</p>}
  </>
}

/** Another playlist in one press, or any song of the one that's on. */
function Picker({ s, now, t }: { s: Shelf; now: NowPlaying | null; t: ReturnType<typeof useTask> }) {
  const [find, setFind] = useState(''), all = inOrder(s.lists ?? []), cur = now?.song ? all.find((l) => l.id === now.list) : undefined
  if (!all.length) return null
  const lists = all.filter((l) => matches(l, find)), hits = find.trim() ? all.flatMap((l) => l.songs.filter((x) => matches(x, find)).map((x) => ({ l, x }))).slice(0, 50) : cur && cur.songs.length > 1 ? cur.songs.map((x) => ({ l: cur, x })) : []
  return (
    <div className="jb-pick">
      {(all.length > 1 || all[0].songs.length > 10) && <input type="search" className="jb-find" aria-label="Search playlists and songs" placeholder="Search playlists and songs" value={find} onChange={(e) => setFind(e.target.value)} />}
      <div className="jb-lists">{lists.map((l) => <button key={l.id} className={l === cur ? 'on' : ''} disabled={t.busy || !l.songs.length} title={l.songs.length ? `Play ${l.name}` : 'Nothing in it yet'} onClick={() => void t.run(() => s.play(l.id))}>{l.pinned && <Icon name="dieStar" />}{l.name}</button>)}</div>
      {hits.length > 0 && <ol className="jb-songs">{hits.map(({ l, x }) => <li key={l.id + x.id}><button className={x.id === now?.song?.id ? 'cur' : ''} disabled={t.busy} title={[nameOf(x), byOf(x)].filter(Boolean).join(' · ')} onClick={() => void t.run(() => s.play(l.id, x.id))}><span>{nameOf(x)}</span><small>{find.trim() ? l.name : x.secs ? timeOf(x.secs) : ''}</small></button></li>)}</ol>}
      {find.trim() && !lists.length && !hits.length && <p className="jb-say muted">Nothing found.</p>}
    </div>
  )
}
