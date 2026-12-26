import type { CSSProperties } from 'react'
import { DEFAULT_SOUND, play, setSound, useSound, type SoundKind } from '../sound'
import { Icon } from './Icon'

const KINDS: [SoundKind, string][] = [['dice', 'Rolling dice'], ['effects', 'Critical hit and natural 1 effects'], ['others', "Other players' dice"], ['alerts', 'Notifications, your turn, levelling up and coins']]

/** How loud the site is, and what makes a sound. Kept in this browser, as a phone and a computer want it different. */
export function SoundSettings() {
  const s = useSound(), changed = (Object.keys(DEFAULT_SOUND) as (keyof typeof DEFAULT_SOUND)[]).some((k) => s[k] !== DEFAULT_SOUND[k])
  const toggle = (name: string, on: boolean, set: (v: boolean) => void) => (
    <div key={name} className="setting-row"><strong>{name}</strong><button className={`switch ${on ? 'on' : ''}`} aria-pressed={on} aria-label={name} onClick={() => set(!on)}><span /></button></div>
  )
  return (
    <section className="card">
      <div className="reset-head"><h2>Sound</h2><button type="button" className="reset" disabled={!changed} aria-label="Reset the sound" onClick={() => setSound(DEFAULT_SOUND)}>↺ Reset</button></div>
      {toggle('Sound on this device', s.on, (on) => setSound({ on }))}
      {s.on && <>
        <div className="setting-row"><strong>Volume</strong><span className="img-size">
          <input type="range" min={0} max={100} value={s.volume} aria-label="Volume" style={{ '--f': s.volume / 100 } as CSSProperties} onChange={(e) => setSound({ volume: +e.target.value })}
            onPointerUp={() => play('dice-roll')} onKeyUp={(e) => { if (e.key !== 'Tab') play('dice-roll') }} /></span></div>
        {KINDS.map(([k, name]) => toggle(name, s[k], (v) => setSound({ [k]: v })))}
      </>}
    </section>
  )
}

/** In the bar on every page, for silence in a hurry. */
export function MuteButton() {
  const { on } = useSound(), what = on ? 'Mute' : 'Turn sound on'
  return <button className="mute" aria-label={what} title={what} onClick={() => setSound({ on: !on })}><Icon name={on ? 'sound' : 'soundOff'} /></button>
}
