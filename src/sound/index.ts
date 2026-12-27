import { useSyncExternalStore } from 'react'
import type { DiceEffect } from '../engine/diceLook'

// Every sound the site makes. The files are small mixes of real recordings (credits.ts), and each is only fetched when
// it's first needed. Browsers keep a page silent until the first click or key press, so what comes before that is dropped
// rather than saved up.

const FILES = import.meta.glob<string>('./files/*.mp3', { eager: true, query: '?url&no-inline', import: 'default' })
const url = (name: string) => FILES[`./files/${name}.mp3`]
/** What there's a file for, for the tests. */
export const recorded = Object.keys(FILES).map((f) => f.slice(8, -4))

export type DiceMaterial = 'resin' | 'wood' | 'metal' | 'stone' | 'glass'
/** `notice`: something happened in the party. `ask`: something waits for an answer. */
export type Alert = 'notice' | 'ask' | 'turn' | 'level' | 'coins'
/** Each has a file and a line in credits.ts. A dice effect's sound has its name. */
export type SoundName = `dice-${DiceMaterial}` | 'dice-roll' | DiceEffect | 'card-shuffle' | 'card-draw' | 'card-flip' | Alert

// ---------- this browser's choices ----------

/** The kinds that can be switched off on their own. */
export type SoundKind = 'dice' | 'effects' | 'others' | 'alerts'
export interface SoundPrefs extends Record<SoundKind, boolean> { on: boolean; /** 0 to 100 */ volume: number }
export const DEFAULT_SOUND: SoundPrefs = { on: true, volume: 50, dice: true, effects: true, others: true, alerts: true }

const KEY = 'dndb.sound'
const read = (): SoundPrefs => { try { return { ...DEFAULT_SOUND, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULT_SOUND } }
let prefs = read()
const subs = new Set<() => void>()
const tell = () => { if (out && ctx) out.gain.setTargetAtTime(level(), ctx.currentTime, 0.02); subs.forEach((f) => f()) }
export const soundPrefs = () => prefs
export const useSound = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => prefs)
export function setSound(p: Partial<SoundPrefs>) {
  prefs = { ...prefs, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* only until the page is closed */ }
  tell()
}
/** Ears hear the lower half of a plain scale as nearly full. 50 is as the sounds were mixed. */
const level = () => (prefs.on ? (prefs.volume / 50) ** 2 : 0)

// ---------- playing ----------

let ctx: AudioContext | null = null, out: GainNode | null = null
const loaded = new Map<string, Promise<AudioBuffer>>()
/** Encoding can leave a moment of silence at the start, which some browsers keep: how long it is. */
const starts = new WeakMap<AudioBuffer, number>()

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === KEY) { prefs = read(); tell() } })
  const wake = () => {
    if (!('AudioContext' in window)) return
    if (!ctx) {
      ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = level()
      // many dice landing at once don't crackle
      const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.12
      out.connect(limit).connect(ctx.destination)
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  }
  for (const e of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(e, wake, { capture: true, passive: true })
}

/** Whether anything of this kind would be heard. */
export const audible = (kind: SoundKind) => !!ctx && prefs.on && prefs.volume > 0 && prefs[kind]

function load(name: SoundName): Promise<AudioBuffer> {
  let p = loaded.get(name)
  if (!p) {
    p = fetch(url(name)).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer() }).then((b) => ctx!.decodeAudioData(b)).then((b) => {
      const data = b.getChannelData(0), first = data.findIndex((v) => Math.abs(v) > 0.004)
      starts.set(b, Math.min(0.08, Math.max(0, first) / b.sampleRate))
      return b
    })
    p.catch(() => loaded.delete(name)) // tried again next time
    loaded.set(name, p)
  }
  return p
}

/** Have files at hand before they're needed, which works before the first click too. */
export function fetchEarly(names: SoundName[]) { if (prefs.on) for (const n of names) void fetch(url(n)).catch(() => {}) }

export interface Playing { /** fade out what's sounding, and drop what hasn't started */ stop: (fade?: number) => void }
export interface Note { /** seconds from now */ at?: number; gain?: number; rate?: number; /** only this part of the file, in seconds */ from?: number; long?: number }
const SILENT: Playing = { stop: () => {} }

/** Play a file, once or several times. Any note whose time went by while it was being fetched is left out. */
export function play(name: SoundName, notes: Note[] = [{}]): Playing {
  if (!ctx || !out) return SILENT
  const c = ctx, asked = performance.now(), mine = c.createGain(), going: AudioBufferSourceNode[] = []
  let over = false
  mine.connect(out)
  void load(name).then((buffer) => {
    const late = (performance.now() - asked) / 1000
    if (over || c.state !== 'running') return
    for (const { at = 0, gain = 1, rate = 1, from = 0, long } of notes) {
      // a little late is better than not at all, but not when there's a whole row of them
      if (at < late && notes.length > 1 && late - at > 0.05) continue
      if (late - at > 1) continue
      const s = c.createBufferSource(), g = c.createGain()
      s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = gain
      s.connect(g).connect(mine)
      s.start(c.currentTime + Math.max(0, at - late), starts.get(buffer)! + from, long)
      going.push(s)
    }
  }).catch(() => { /* no sound, and nothing else is the worse for it */ })
  return { stop: (fade = 0.03) => {
    over = true
    mine.gain.setTargetAtTime(0, c.currentTime, fade / 3)
    for (const s of going) try { s.stop(c.currentTime + fade) } catch { /* it had finished */ }
  } }
}

// ---------- alerts ----------

let lastAt = 0, lastRank = 0
/** Of several at once, only the one that matters most is heard. */
const RANK: Record<Alert, number> = { notice: 1, coins: 2, ask: 3, level: 4, turn: 5 }
export function alertSound(a: Alert) {
  if (!audible('alerts')) return
  const now = performance.now()
  if (now - lastAt < 900 && RANK[a] <= lastRank) return
  lastAt = now; lastRank = RANK[a]
  play(a)
}
