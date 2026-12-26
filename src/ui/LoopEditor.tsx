import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { songFile, type NowPlaying, type Song } from '../online/music'
import { Deck, type DeckState } from '../music/deck'
import { backAt, badLoop, exactTime, readTime, type Loop } from '../music/loop'
import { nameOf } from '../music/links'
import { loudness, useHush, useMusicPrefs } from '../music/prefs'
import { Icon } from './Icon'

/** Where a song goes round, found by ear: it plays here, for this person only, while their jukebox is quiet. */
export function LoopEditor({ folder, song, busy, save, close }: { /** where its upload is */ folder: string; song: Song; busy: boolean; save: (loop: Loop | undefined) => void; close: () => void }) {
  const volume = loudness(useMusicPrefs(), song), [box, setBox] = useState<HTMLDivElement | null>(null), deck = useRef<Deck | null>(null)
  const [state, setState] = useState<DeckState>({ is: 'paused' }), [now, setNow] = useState<NowPlaying>(() => ({ play: 1, song: bare(song), playing: false, at: song.loop?.start ?? 0, from: 0 }))
  const [place, setPlace] = useState<{ at: number; secs?: number }>({ at: now.at, secs: song.secs })
  const [start, setStart] = useState(exactTime(song.loop?.start ?? 0)), [end, setEnd] = useState(song.loop ? exactTime(song.loop.end) : song.secs ? exactTime(song.secs) : ''), [fade, setFade] = useState(String(song.loop?.fade ?? 0))
  useHush()
  useEffect(() => {
    if (!box) return
    const d = deck.current = new Deck(box, { state: setState, ended: () => setNow((n) => ({ ...n, playing: false, at: 0 })), learnt: () => {} }, (ref) => songFile(folder, ref))
    const t = setInterval(() => { const p = d.place(); if (p) setPlace({ at: p.at, secs: p.secs }) }, 100)
    return () => { clearInterval(t); d.destroy(); deck.current = null }
  }, [box, folder])
  useEffect(() => { deck.current?.set(now, volume) }, [now, volume, box])

  const s = readTime(start), e = readTime(end), f = Number(fade.replace(',', '.')), secs = place.secs
  const loop: Loop | undefined = s !== undefined && e !== undefined && f >= 0 && f <= 15 && fade.trim() ? { start: s, end: e, fade: f } : undefined
  const wrong = loop ? badLoop(loop, secs) : 'Times look like 1:23.456, and a fade can be up to 15 seconds.'
  const here = () => deck.current?.place()?.at ?? place.at
  const go = (at: number, playing: boolean, round?: Loop) => { setPlace((p) => ({ ...p, at })); setNow((n) => ({ play: n.play + 1, song: { ...bare(song), ...(round ? { loop: round } : {}) }, playing, at, from: Date.now() - at * 1000 })) }
  const playing = now.playing && state.is !== 'failed'
  const toggle = () => { const at = here(); setNow((n) => ({ ...n, playing: !n.playing, at, from: Date.now() - at * 1000 })) }
  const join = () => { if (loop) go(Math.max(0, backAt({ kind: song.kind, loop }) - 3), true, loop) }
  const pc = (n: number) => `${Math.min(100, Math.max(0, n / (secs || 1) * 100))}%`
  return (
    <form className="loop-edit" aria-label={`Loop ${nameOf(song)}`} onSubmit={(ev) => { ev.preventDefault(); if (loop && !wrong) save(loop) }}>
      <div ref={setBox} className="lo-video" hidden={song.kind !== 'youtube'} />
      <div className="lo-main">
        <div className="lo-play">
          <button type="button" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} /></button>
          <span className="lo-bar">
            {loop && !wrong && <span className="lo-span" style={{ left: pc(loop.start), width: `calc(${pc(loop.end)} - ${pc(loop.start)})` }} />}
            <span className="img-size"><input type="range" min={0} max={secs || 1} step={.01} value={Math.min(place.at, secs || 1)} disabled={!secs} aria-label="Where to listen from" style={{ '--f': place.at / (secs || 1) } as CSSProperties} onChange={(ev) => go(+ev.target.value, now.playing)} /></span></span>
          <output className="lo-at">{exactTime(place.at)}</output>
        </div>
        <div className="lo-times">
          <label>Go back to<span className="row"><input value={start} aria-label="Go back to" onChange={(ev) => setStart(ev.target.value)} /><button type="button" className="small" onClick={() => setStart(exactTime(here()))}>Use this point</button></span></label>
          <label>When it reaches<span className="row"><input value={end} aria-label="When it reaches" onChange={(ev) => setEnd(ev.target.value)} /><button type="button" className="small" onClick={() => setEnd(exactTime(here()))}>Use this point</button></span></label>
          <label>Fade, in seconds<input type="number" min={0} max={15} step={.1} value={fade} onChange={(ev) => setFade(ev.target.value)} /></label>
        </div>
        {wrong ? <p className="warn-text small">{wrong}</p> : song.kind === 'youtube' && <p className="muted small">YouTube takes a moment to jump back, so an uploaded song loops more cleanly.</p>}
        {state.is === 'failed' && <p className="err small" role="alert">{state.why}</p>}
        {state.is === 'blocked' && now.playing && <p className="small"><button type="button" className="on small" onClick={() => deck.current?.press()}>Listen</button></p>}
        <div className="row wrap">
          <button type="button" disabled={!!wrong} onClick={join}>Hear the join</button><span className="spacer" />
          {song.loop && <button type="button" className="danger" disabled={busy} onClick={() => save(undefined)}>Stop looping</button>}
          <button type="button" onClick={close}>Cancel</button><button className="on" disabled={busy || !!wrong}>Save loop</button></div>
      </div>
    </form>
  )
}
const bare = (s: Song): Song => { const { loop: _, ...rest } = s; return rest }
