import { useEffect, useRef, useState } from 'react'
import { rollDice } from '../dice3d'
import type { Preview } from '../dice3d/preview'
import { skinOf } from '../dice3d/skin'
import { DEFAULT_DICE, DEFAULT_FACES, DEFAULT_PHYSICS, DICE_KINDS, DICE_STYLES, effectColour, faceName, facesOf, layersOf, markOn, tableDice, toggleEffect, withLayers, type DiceEdges, type DiceEffect, type DiceEffects, type DiceFinish, type DiceKind, type DiceLetters, type DiceLook, type DicePattern, type DicePhysics, type DiceSkin, type DieFace, type Special } from '../engine/diceLook'
import { fileToDataUrl, getImage, newImageId, putImage, shrinkImage } from '../engine/images'
import { ColorInput } from './ColorInput'
import { Crop, cropImage, type CropBox } from './Crop'
import { Icon, type IconName } from './Icon'
import { DiceTemplates, isPicture } from './DiceTemplates'
import { ICON_CREDITS } from './iconCredits'
import { useFollowed } from './useFollowed'
import { usePicture } from './usePicture'

/** What can go on a face, best first. */
export const FACE_ICONS: IconName[] = ['dieDragon', 'dieStar', 'dm', 'dieLaurel', 'dieTrophy', 'dieDiamond', 'dieSun', 'dieMoon', 'dieFlame', 'dieLightning', 'attack', 'ac', 'hp', 'dieShamrock', 'dieRose', 'diePentacle', 'dieEye', 'dieWolf', 'dieUnicorn', 'dieRaven', 'dieCat', 'dieFrog', 'dieSnake', 'dieBat', 'dieMushroom', 'dieBeer', 'dieMimic', 'dieSkull', 'dieBones', 'dieKing', 'dieBurning', 'dieHeart', 'dieTomb', 'dieGhost', 'dieImp']
/** Pictures on a die are small on screen, so they're kept small: they count towards what can be saved online. */
export const PICTURE = 320
const MATERIALS: [DiceFinish, string][] = [['matte', 'Matte'], ['glossy', 'Glossy'], ['metal', 'Metal'], ['hammered', 'Hammered metal'], ['wood', 'Wood'], ['stone', 'Stone'], ['gem', 'Gem'], ['glass', 'Glass'], ['pearl', 'Pearl'], ['glitter', 'Glitter']]
const PATTERNS: [DicePattern, string][] = [['plain', 'None'], ['marble', 'Marble'], ['swirl', 'Swirl'], ['speckle', 'Speckle']]
const LETTERS: [DiceLetters, string][] = [['plain', 'Plain'], ['serif', 'Serif']]
const EDGES: [DiceEdges, string][] = [['sharp', 'Sharp'], ['rounded', 'Rounded'], ['soft', 'Soft']]
const EFFECT_NAMES: [DiceEffect, string][] = [['sparks', 'Sparks'], ['shockwave', 'Shockwave'], ['lightning', 'Lightning'], ['flames', 'Flames'], ['confetti', 'Confetti'], ['smoke', 'Smoke'], ['glow', 'Glow'], ['frost', 'Frost'], ['stars', 'Falling stars'], ['runes', 'Runes'], ['beam', 'Light beam'], ['bubbles', 'Bubbles'], ['cracks', 'Cracks']]
const PHYSICS: [key: keyof DicePhysics, name: string, low: string, high: string][] = [['force', 'Throw', 'Gentle', 'Hard'], ['bounce', 'Bounce', 'None', 'High'], ['spin', 'Spin', 'None', 'Fast'], ['weight', 'Weight', 'Light', 'Heavy'], ['time', 'Rolling time', 'Short', 'Long']]
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function Seg<T extends string>({ value, options, onPick }: { value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return <div className="seg">{options.map(([v, name]) => <button key={v} className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => onPick(v)}>{name}</button>)}</div>
}
const Switch = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => <button className={`switch ${on ? 'on' : ''}`} aria-pressed={on} aria-label={label} onClick={() => set(!on)}><span /></button>
const Reset = ({ changed, what, onReset }: { changed: boolean; what: string; onReset: () => void }) => <button type="button" className="reset" disabled={!changed} aria-label={`Reset ${what}`} onClick={onReset}>↺ Reset</button>

/** The 3D dice: how they roll, and how they look, all together or each kind on its own. */
export function DiceSettings({ value: d, theme, onChange }: { value: DiceLook; theme: Record<string, string>; onChange: (d: DiceLook) => void }) {
  const [kind, setKind] = useState<DiceKind | 'all'>('all')
  // the face turned towards you in the picture
  const [facing, setFacing] = useState<number | null>(null)
  const set = (p: Partial<DiceLook>) => onChange({ ...d, ...p })
  const one = kind === 'all' ? null : kind, own = one ? d.own[one] : undefined
  const test = () => rollDice({ dice: DICE_KINDS.filter((k) => !one || k === one).map((k) => ({ sides: +k, value: 1 + Math.floor(Math.random() * +k) })) })
  const setSkin = (s: DiceSkin | undefined) => {
    if (!one) { set({ all: s ?? {} }); return }
    const next = { ...d.own }
    if (s) next[one] = s; else delete next[one]
    set({ own: next })
  }
  const setFaces = (f: DieFace[] | undefined) => {
    if (!one) return
    const next = { ...d.faces }
    if (f) next[one] = f; else delete next[one]
    set({ faces: next })
  }
  const marks = one ? d.faces[one] ?? [] : [], usual = one ? DEFAULT_FACES[one] ?? [] : []
  return <>
    <section className="card">
      <div className="reset-head"><h2>Rolling dice</h2><Reset what="rolling dice" changed={!d.on || d.speed !== DEFAULT_DICE.speed || d.size !== DEFAULT_DICE.size || !d.others} onReset={() => set({ on: true, others: true, speed: DEFAULT_DICE.speed, size: DEFAULT_DICE.size })} /></div>
      <div className="setting-row"><strong>Roll 3D dice on the screen</strong><Switch label="Roll 3D dice on the screen" on={d.on} set={(on) => set({ on })} /></div>
      {d.on && <>
        <div className="setting-row"><strong>Speed</strong><Seg value={d.speed} options={[['quick', 'Quick'], ['normal', 'Normal'], ['slow', 'Slow']]} onPick={(speed) => set({ speed })} /></div>
        <div className="setting-row"><strong>Size</strong><Seg value={d.size} options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} onPick={(size) => set({ size })} /></div>
        <div className="setting-row"><strong>Show other players' dice in campaigns</strong><Switch label="Show other players' dice in campaigns" on={d.others} set={(others) => set({ others })} /></div>
      </>}
    </section>
    {d.on && <section className="card">
      <div className="reset-head"><h2>Dice physics</h2><Reset what="the dice physics" changed={d.natural || PHYSICS.some(([k]) => !same(d.physics[k], DEFAULT_PHYSICS[k]))} onReset={() => set({ physics: DEFAULT_PHYSICS, natural: false })} /></div>
      <div className="setting-row"><strong>Let physics decide the rolling time</strong><Switch label="Let physics decide the rolling time" on={d.natural} set={(natural) => set({ natural })} /></div>
      {PHYSICS.filter(([k]) => k !== 'time' || !d.natural).map(([k, name, low, high]) => <div key={k} className="setting-row dice-physics"><strong>{name}</strong><Between {...{ name, low, high }} value={d.physics[k]} onChange={(v) => set({ physics: { ...d.physics, [k]: v } })} /></div>)}
      <button className="mt" onClick={() => rollDice({ dice: [20, 8, 6, 6].map((sides) => ({ sides, value: 1 + Math.floor(Math.random() * sides) })) })}><Icon name="dice" /> Test roll</button>
    </section>}
    {d.on && <section className="card">
      <div className="reset-head"><h2>Effects on the d20</h2><Reset what="the effects" changed={(['crit', 'fumble'] as const).some((k) => !same([layersOf(d[k]), d[k].colours, d[k].colour], [layersOf(DEFAULT_DICE[k]), DEFAULT_DICE[k].colours, DEFAULT_DICE[k].colour]))} onReset={() => set({ crit: DEFAULT_DICE.crit, fumble: DEFAULT_DICE.fumble })} /></div>
      {([['crit', 'Critical hit', 20], ['fumble', 'Natural 1', 1]] as [Special, string, number][]).map(([id, name, n]) => (
        <div key={id} className="setting-row dice-effects">
          <strong>{name}</strong>
          <div className="filter-chips">{EFFECT_NAMES.map(([e, label]) => { const on = d[id].effects.includes(e); return <button key={e} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ [id]: toggleEffect(d[id], e) })}>{label}</button> })}</div>
          <button aria-label={`Try ${name.toLowerCase()}`} onClick={() => rollDice({ dice: [{ sides: 20, value: n }], natural: n })}>Try it</button>
          {d[id].effects.length > 0 && <EffectLayers {...{ id, name, value: d[id] }} onChange={(x) => set({ [id]: x })} />}
        </div>
      ))}
    </section>}
    <section className="card dice-look">
      <h2>How your dice look</h2>
      <div className="row wrap">
        <Seg value={kind} options={[['all', 'All dice'], ...DICE_KINDS.map((k) => [k, `d${k}`] as const)]} onPick={(k) => { setKind(k); setFacing(null) }} />
        {d.on && <button onClick={test}><Icon name="dice" /> Test roll</button>}
      </div>
      <DicePreview {...{ look: d, theme, kind, facing }} />
      {one && <div className="setting-row"><strong>Its own style</strong><Switch label={`The d${one} has its own style`} on={!!own} set={(on) => setSkin(on ? { ...d.all } : undefined)} /></div>}
      {!one && Object.keys(d.own).length > 0 && <div className="setting-row"><strong>{Object.keys(d.own).map((k) => `d${k}`).join(', ')} {Object.keys(d.own).length > 1 ? 'have their own styles' : 'has its own style'}</strong><button onClick={() => set({ own: {} })}>Match the set</button></div>}
      {(!one || own) && <Skin value={(one ? own : d.all) ?? {}} theme={theme} onChange={setSkin} />}
      {one === '6' && <div className="setting-row"><strong>Faces</strong><Seg value={d.pips ? 'pips' : 'numbers'} options={[['numbers', 'Numbers'], ['pips', 'Pips']]} onPick={(v) => set({ pips: v === 'pips' })} /></div>}
      {one && <>
        <div className="reset-head"><h3>Icons and pictures</h3><Reset what={`the d${one}'s icons and pictures`} changed={!same(marks, usual)} onReset={() => { setFaces(undefined); setFacing(null) }} /></div>
        {marks.map((f, i) => <FaceRow key={i} kind={one} value={f} show={() => setFacing(f.to)}
          onChange={(x) => { setFaces(marks.map((y, j) => (j === i ? x : y))); setFacing(x.to) }} onRemove={() => { setFaces(marks.filter((_, j) => j !== i)); setFacing(null) }} />)}
        <button onClick={() => {
          const all = facesOf(one), n = all.findLast((x) => !markOn(marks, x)) ?? all.at(-1)!
          setFaces([...marks, { from: n, to: n, icon: 'dieStar' }]); setFacing(n)
        }}>+ Add an icon or picture</button>
      </>}
    </section>
    <DiceTemplates {...{ value: d, theme, onChange }} />
  </>
}

const sorted = (s: DiceSkin) => Object.entries(s).sort(([a], [b]) => a.localeCompare(b))

/** A bar with two handles, for the lowest and the highest. */
function Between({ name, low, high, value, onChange }: { name: string; low: string; high: string; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const [[from, to], set] = useFollowed(value, onChange), what = `${name.toLowerCase()}, from ${low.toLowerCase()} to ${high.toLowerCase()}`
  return <span className="between"><span className="muted small">{low}</span>
    <span className="between-bar" style={{ '--from': from / 100, '--to': to / 100 } as React.CSSProperties}>
      <input type="range" min={0} max={100} aria-label={`Lowest ${what}`} value={from} onChange={(e) => set([Math.min(+e.target.value, to), to])} />
      <input type="range" min={0} max={100} aria-label={`Highest ${what}`} value={to} onChange={(e) => set([from, Math.max(+e.target.value, from)])} />
    </span>
    <span className="muted small">{high}</span></span>
}

/** The effects that are on, from the bottom layer to the top, each with its colour. */
function EffectLayers({ id, name, value: v, onChange }: { id: Special; name: string; value: DiceEffects; onChange: (v: DiceEffects) => void }) {
  const layers = layersOf(v), last = layers.length - 1
  const move = (i: number, by: number) => { const next = [...layers]; [next[i], next[i + by]] = [next[i + by], next[i]]; onChange(withLayers(v, next)) }
  return (
    <div className="effect-layers" role="group" aria-label={`${name} layers`}>
      <span className="muted small">Bottom</span>
      {layers.map((e, i) => {
        const die = e === 'die', label = die ? 'Die' : EFFECT_NAMES.find(([x]) => x === e)?.[1] ?? e, colour = die ? undefined : effectColour(v, id, e)
        return <div key={e} className="effect-layer" style={{ '--ab': colour ?? 'var(--text)' } as React.CSSProperties}>
          <button type="button" className="linkish" aria-label={`Move ${label} down a layer`} disabled={i === 0} onClick={() => move(i, -1)}>◀</button>
          {die ? <span className="row tight"><Icon name="dice" /> {label}</span>
            : <label><ColorInput aria-label={`${label} colour, ${name.toLowerCase()}`} value={colour!} onChange={(c) => onChange({ ...v, colours: { ...v.colours, [e]: c } })} />{label}</label>}
          <button type="button" className="linkish" aria-label={`Move ${label} up a layer`} disabled={i === last} onClick={() => move(i, 1)}>▶</button>
        </div>
      })}
      <span className="muted small">Top</span>
    </div>
  )
}

/** A small die in a style's colours. */
export const Swatch = ({ skin: c, text = '20' }: { skin: DiceSkin; text?: string }) =>
  <span className="dice-swatch" style={{ background: c.pattern === 'plain' ? c.body : `linear-gradient(135deg, ${c.body} 35%, ${c.second})`, color: c.ink, borderColor: c.edge, fontFamily: c.letters === 'serif' ? 'Georgia, serif' : undefined }}>{text}</span>

function Skin({ value: s, theme, onChange }: { value: DiceSkin; theme: Record<string, string>; onChange: (s: DiceSkin) => void }) {
  const now = skinOf({ all: s, own: {} }, '20', theme), colours = [['body', 'Die'], ['ink', 'Numbers, pips and icons'], ['edge', 'Edges'], ...(now.pattern !== 'plain' ? [['second', 'Pattern'] as const] : [])] as const
  const row = (name: string, choice: React.ReactNode) => <div className="setting-row"><strong>{name}</strong>{choice}</div>
  return (
    <div className="dice-skin">
      <div className="dice-styles">{DICE_STYLES.map(([name, skin]) => {
        const c = skinOf({ all: skin, own: {} }, '20', theme), on = same(sorted(skin), sorted(s))
        return <button key={name} className={on ? 'on' : ''} aria-pressed={on} onClick={() => onChange(skin)}>
          <Swatch skin={c} />{name}</button>
      })}</div>
      <div className="color-grid">{colours.map(([k, name]) => (
        <label key={k} className="color-pick" style={{ '--ab': now[k] } as React.CSSProperties}><ColorInput value={now[k]} onChange={(color) => onChange({ ...s, [k]: color })} /><span>{name}</span></label>
      ))}</div>
      {row('Material', <Seg value={now.finish} options={MATERIALS} onPick={(finish) => onChange({ ...s, finish })} />)}
      {row('Pattern', <Seg value={now.pattern} options={PATTERNS} onPick={(pattern) => onChange({ ...s, pattern })} />)}
      {row('Numbers', <Seg value={now.letters} options={LETTERS} onPick={(letters) => onChange({ ...s, letters })} />)}
      {row('Edges', <Seg value={now.edges} options={EDGES} onPick={(edges) => onChange({ ...s, edges })} />)}
    </div>
  )
}

/** One icon or picture, and the faces it's on. */
function FaceRow({ kind, value: f, show, onChange, onRemove }: { kind: DiceKind; value: DieFace; show: () => void; onChange: (f: DieFace) => void; onRemove: () => void }) {
  const [picking, setPicking] = useState(false), [crop, setCrop] = useState<{ src: string; whole: boolean; start?: CropBox } | null>(null), [error, setError] = useState('')
  const pic = usePicture(f.img), all = facesOf(kind), range = f.from !== f.to
  const upload = async (file?: File) => {
    if (!file) return
    setError('')
    const src = await fileToDataUrl(file)
    if (!await isPicture(src)) { setError("That file can't be read as a picture."); return }
    const whole = await shrinkImage(src, 1200), orig = newImageId(), img = newImageId()
    await putImage(orig, whole); await putImage(img, await shrinkImage(whole, PICTURE))
    // one picture over several faces hides which came up, so those keep their numbers
    onChange({ from: f.from, to: f.to, img, orig, number: f.number ?? range }); setPicking(false)
  }
  const openCrop = async () => {
    // the uncropped original stays on the computer it was added on: without it, crop what there is
    const full = f.orig ? await getImage(f.orig) : undefined, src = full ?? pic, c = full ? f.crop?.split(',').map(Number) : undefined
    if (src) setCrop({ src, whole: !!full, start: c?.length === 4 ? { x: c[0], y: c[1], w: c[2], h: c[3] } : undefined })
  }
  const apply = async (b: CropBox) => {
    if (!crop) return
    let orig = crop.whole ? f.orig : undefined
    if (!orig) { orig = newImageId(); await putImage(orig, crop.src) }
    const img = newImageId(); await putImage(img, await shrinkImage(await cropImage(crop.src, b), PICTURE))
    onChange({ ...f, img, orig, crop: [b.x, b.y, b.w, b.h].map((v) => v.toFixed(4)).join(',') }); setCrop(null)
  }
  const uncrop = async () => { const img = newImageId(); await putImage(img, await shrinkImage(crop!.src, PICTURE)); onChange({ ...f, img, crop: undefined }); setCrop(null) }
  const move = (p: { from?: number; to?: number }) => {
    const from = p.from ?? f.from, to = p.to ?? f.to, next = p.from !== undefined ? { from, to: Math.max(from, to) } : { from: Math.min(from, to), to }
    onChange({ ...f, ...next, ...(!range && next.from !== next.to && f.number === undefined && { number: true }) })
  }
  const pickFace = (k: 'from' | 'to', label: string) => <select aria-label={label} value={f[k]} onChange={(e) => move({ [k]: +e.target.value })}>{all.map((n) => <option key={n} value={n}>{faceName(kind, n)}</option>)}</select>
  return (
    <div className="die-face" onPointerEnter={show} onFocus={show}>
      <div className="row wrap">
        <button className="die-face-pic" aria-label="Change the icon" aria-expanded={picking} onClick={() => setPicking(!picking)}>{f.img ? pic ? <img src={pic} alt="" /> : null : f.icon && <Icon name={f.icon as IconName} />}</button>
        <span className="row tight">{pickFace('from', 'First face')} to {pickFace('to', 'Last face')}</span>
        <button aria-expanded={picking} onClick={() => setPicking(!picking)}>Icons</button>
        <label className="button">Upload a picture<input type="file" accept="image/*" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} /></label>
        {f.img && <button onClick={() => void openCrop()}>✂ Crop</button>}
        <span className="row tight"><Switch label="Show the number too" on={!!f.number} set={(number) => onChange({ ...f, number })} /><span className="small">Show the number too</span></span>
        <span className="spacer" />
        <button className="danger" onClick={onRemove}>Remove</button>
      </div>
      {error && <p className="err small" role="alert">{error}</p>}
      {picking && <div className="die-icons">{FACE_ICONS.map((name) => (
        <button key={name} className={f.icon === name ? 'on' : ''} aria-label={ICON_CREDITS[name].title} title={ICON_CREDITS[name].title}
          onClick={() => onChange({ from: f.from, to: f.to, icon: name, ...(f.number !== undefined && { number: f.number }) })}><Icon name={name} /></button>
      ))}</div>}
      {crop && <Crop src={crop.src} start={crop.start} onApply={(b) => void apply(b)} onReset={crop.whole && f.crop ? () => void uncrop() : undefined} onClose={() => setCrop(null)} />}
    </div>
  )
}

/** Your dice as they are now. Drag to turn them. */
function DicePreview({ look, theme, kind, facing }: { look: DiceLook; theme: Record<string, string>; kind: DiceKind | 'all'; facing: number | null }) {
  const canvas = useRef<HTMLCanvasElement>(null), [view, setView] = useState<Preview | null>(null), [seen, setSeen] = useState(false), [pictures, arrived] = useState(0)
  // made once it's scrolled to
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); o.disconnect() } }, { rootMargin: '200px' })
    o.observe(canvas.current!)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!seen) return
    let on = true, made: Preview | null = null
    import('../dice3d/preview').then(({ Preview }) => { if (on) setView((made = new Preview(canvas.current!))) }).catch(() => {})
    return () => { on = false; made?.close(); setView(null) }
  }, [seen])
  useEffect(() => {
    if (!view) return
    const o = new ResizeObserver(() => view.draw())
    o.observe(canvas.current!)
    return () => o.disconnect()
  }, [view])
  useEffect(() => { const f = () => arrived((n) => n + 1); window.addEventListener('dnd-image', f); return () => window.removeEventListener('dnd-image', f) }, [])
  const was = useRef('')
  useEffect(() => {
    if (!view) return
    const at = `${kind}/${facing}`, dice = tableDice((kind === 'all' ? DICE_KINDS : [kind]).map((k) => ({ sides: +k, value: k === '100' ? facing || 100 : facing ?? +k })))
    void view.show(kind === 'all' ? dice.slice(0, -1) : dice, look, theme, was.current !== at).catch(() => {})
    was.current = at
  }, [view, look, theme, kind, facing, pictures])
  const drag = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    let x = e.clientX, y = e.clientY
    const el = e.currentTarget as HTMLElement, move = (m: PointerEvent) => { view?.drag(m.clientX - x, m.clientY - y); x = m.clientX; y = m.clientY }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }
  return <canvas ref={canvas} className={`dice-preview ${kind === 'all' ? '' : 'one'}`} aria-label="How your dice look" role="img" onPointerDown={drag} />
}
