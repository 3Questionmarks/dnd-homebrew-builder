import { RUNE_N, RUNE_PART_NAMES, RUNE_PARTS, RUNE_TEMPLATES, runePoints, type RuneStyle } from '../../engine/runes'
import { PointEditor } from './RunePoints'
import type { SpellDef } from '../../engine/types'
import { ColorInput } from '../ColorInput'
import { SpellRune } from './SpellMark'

const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>
export const RUNE_VIDEO = 'https://www.youtube.com/watch?v=67ho6Ehxshc'
// drawn in the settings so a change shows at once: spells from the SRD, one of each kind
const SAMPLES: SpellDef[] = [
  { id: 'fire_bolt', name: 'Fire Bolt', level: 0, school: 'evocation', range: '120 feet', types: ['fire'] },
  { id: 'fireball', name: 'Fireball', level: 3, school: 'evocation', range: '150 feet', area: '20-foot Sphere', types: ['fire'] },
  { id: 'cure_wounds', name: 'Cure Wounds', level: 1, school: 'abjuration', range: 'Touch' },
  { id: 'lightning_bolt', name: 'Lightning Bolt', level: 3, school: 'evocation', range: 'Self', area: '100-foot Line', types: ['lightning'] },
] as unknown as SpellDef[]
const BASES: [RuneStyle['base'], string][] = [['circle', 'Circle'], ['semicircle', 'Half circle'], ['quarter', 'Quarter circle'], ['chalice', 'Curve'], ['spiral', 'Spiral'], ['custom', 'Custom']]
const COLOURS: [RuneStyle['colour'], string][] = [['spell', "The spell's colour"], ['parts', 'A colour for each part'], ['one', 'One colour']]

/** Spell writing in the display settings: on for every spell or not, a template, and how it's drawn. */
export function RuneSettings({ on, style, onChange }: { on: boolean; style: RuneStyle; onChange: (patch: { spellRunes?: boolean; runeStyle?: RuneStyle }) => void }) {
  const set = (p: Partial<RuneStyle>) => onChange({ runeStyle: { ...style, ...p } })
  const same = (a: RuneStyle) => (Object.keys(a) as (keyof RuneStyle)[]).every((k) => k === 'color' || a[k] === style[k])
  const seg = <T extends string | boolean>(now: T, opts: readonly (readonly [T, string])[], pick: (v: T) => void, label: string) =>
    <div className="seg" role="group" aria-label={label}>{opts.map(([v, name]) => <button key={String(v)} className={now === v ? 'on' : ''} aria-pressed={now === v} onClick={() => pick(v)}>{name}</button>)}</div>
  return <section className="card rune-set">
    <h2>Spell writing</h2>
    <p className="muted small">A symbol for each spell from its level, school, damage type, area and range, by <Out href={RUNE_VIDEO}>The Gorilla of Destiny's spell writing system</Out>.</p>
    <div className="setting-row">
      <div><strong>Show spell writing instead of icons</strong><div className="muted small">A spell can choose for itself in its Customize.</div></div>
      <button className={`switch ${on ? 'on' : ''}`} aria-pressed={on} aria-label="Show spell writing instead of icons" onClick={() => onChange({ spellRunes: !on })}><span /></button>
    </div>
    <div className="rune-samples">{SAMPLES.map((d) => <figure key={d.id}><SpellRune def={d} style={style} className="rune-big" /><figcaption>{d.name}</figcaption></figure>)}</div>
    <div className="setting-row"><strong>Templates</strong>
      <div className="rune-templates">{RUNE_TEMPLATES.map((t) => <button key={t.id} className={same(t.style) ? 'on' : ''} aria-pressed={same(t.style)} onClick={() => onChange({ runeStyle: { ...t.style, color: style.color, partColors: style.partColors, dotColor: style.dotColor, points: style.points } })}>
        <SpellRune def={SAMPLES[1]} style={t.style} /><span>{t.name}</span></button>)}</div>
    </div>
    <div className="setting-row"><strong>Layout</strong>{seg(style.base, BASES, (base) => set(base === 'custom' ? { base, points: style.points?.length === RUNE_N ? style.points : runePoints(style.base) } : { base }), 'Layout')}</div>
    {style.base === 'custom' && <PointEditor style={style} onChange={(points) => set({ points })} />}
    <div className="setting-row"><strong>Lines</strong>
      <div className="row tight">
        <input type="range" min={0} max={1} step={0.05} value={style.curve} onChange={(e) => set({ curve: +e.target.value })} aria-label="How much lines curve" />
        <span className="muted small">{style.curve ? 'Curved' : 'Straight'}</span>
        {style.curve > 0 && seg(style.bow, [['in', 'Bow in'], ['out', 'Bow out']] as const, (bow) => set({ bow }), 'Curve direction')}
      </div>
    </div>
    <div className="setting-row"><strong>Thickness</strong><input type="range" min={0.6} max={3} step={0.1} value={style.width} onChange={(e) => set({ width: +e.target.value })} aria-label="Line thickness" /></div>
    <div className="setting-row"><strong>Colours</strong>
      <div className="row tight">{seg(style.colour, COLOURS, (colour) => set({ colour }), 'Colours')}
        {style.colour === 'one' && <ColorInput value={style.color ?? '#c8a2ff'} onChange={(color) => set({ color })} aria-label="Spell writing colour" />}
      </div>
    </div>
    {style.colour === 'parts' && <div className="rune-key">{RUNE_PART_NAMES.map((n, i) => <label key={n}><ColorInput value={style.partColors?.[i] || RUNE_PARTS[i]} onChange={(c) => set({ partColors: RUNE_PARTS.map((d, j) => (j === i ? c : style.partColors?.[j] || d)) })} aria-label={`${n} colour`} />{n}</label>)}
      {style.partColors && <button className="linkish small" onClick={() => set({ partColors: undefined })}>Reset</button>}</div>}
    <div className="setting-row"><strong>Points</strong>
      <div className="row tight">
        {style.dots && seg(style.dotColor ? 'own' : 'line', [['line', 'Line colour'], ['own', 'Own colour']] as const, (v) => set({ dotColor: v === 'own' ? style.dotColor ?? '#e6b84a' : undefined }), 'Point colour')}
        {style.dots && style.dotColor && <ColorInput value={style.dotColor} onChange={(dotColor) => set({ dotColor })} aria-label="Point colour" />}
        <button className={`switch ${style.dots ? 'on' : ''}`} aria-pressed={style.dots} aria-label="Points" onClick={() => set({ dots: !style.dots })}><span /></button>
      </div>
    </div>
    <div className="setting-row"><strong>Guide lines</strong><button className={`switch ${style.guides ? 'on' : ''}`} aria-pressed={style.guides} aria-label="Guide lines" onClick={() => set({ guides: !style.guides })}><span /></button></div>
  </section>
}
