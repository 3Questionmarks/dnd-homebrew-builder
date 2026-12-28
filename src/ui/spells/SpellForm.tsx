import { DAMAGE_TYPES } from '../../engine/dice'
import { FREE_PER, levelName, LEVELS } from '../../engine/spells'
import type { FreeUses, OwnSpell, Registry, SpellDef } from '../../engine/types'
import { RichEditor } from '../RichEditor'
import { SPELL_TAGS } from '../../engine/spellFilter'
import { givenAbility, type Caster } from '../../engine/casters'
import { abilityName, capital, classIds, className, SCHOOL_NAMES } from './show'

/** Numbers and words that are left out when they're empty. */
export const num = (v: string) => (v.trim() === '' || Number.isNaN(+v) ? undefined : +v)
export const words = (v: string) => (v.trim() ? v : undefined)
export const AbilityOptions = ({ reg }: { reg: Registry }) => <>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</>

/** How a character has an added spell: where it's from, what it's cast with, and what pays for it. */
export function OwnFields({ reg, own, cantrip, casters, best, set }: { reg: Registry; own: OwnSpell; cantrip: boolean; casters: Caster[]; /** what it's cast with when nothing says */ best: string; set: (p: Partial<OwnSpell>) => void }) {
  const ofClass = own.cls && (casters.find((x) => x.own && x.id === own.cls)?.ability ?? givenAbility(reg, own.cls))
  const free = own.free, setFree = (p: Partial<FreeUses> | undefined) => set({ free: p && { by: 'number', n: 1, per: 'long', ...free, ...p } })
  return (
    <div className="sinv-edit sp-form">
      <label>Source<input value={own.from ?? ''} maxLength={80} placeholder="Fey Touched" onChange={(e) => set({ from: words(e.target.value) })} /></label>
      <label>Counts as a spell of<select value={own.cls ?? ''} onChange={(e) => set({ cls: e.target.value || undefined })}><option value="">No class</option>{classIds(reg).map((id) => <option key={id} value={id}>{className(reg, id)}</option>)}</select></label>
      {ofClass ? <div className="sp-fixed"><span className="lbl">Spellcasting ability</span><b>{abilityName(reg, ofClass)}</b></div>
        : <label>Spellcasting ability<select value={own.ability ?? ''} onChange={(e) => set({ ability: e.target.value || undefined })}><option value="">{best ? `Same as your other spells (${abilityName(reg, best)})` : 'None'}</option><AbilityOptions reg={reg} /></select></label>}
      {!cantrip && <label>Uses a spell slot<select value={own.noSlot ? 'no' : 'yes'} onChange={(e) => set({ noSlot: e.target.value === 'no' || undefined })}><option value="yes">Yes</option><option value="no">No</option></select></label>}
      <label>Free uses<select value={free?.by ?? ''} onChange={(e) => setFree(e.target.value ? { by: e.target.value } : undefined)}>
        <option value="">None</option><option value="number">A number</option><option value="prof">Proficiency Bonus</option>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name} modifier (at least 1)</option>)}</select></label>
      {free?.by === 'number' && <label>How many<input type="number" min={1} max={99} value={free.n ?? 1} onChange={(e) => setFree({ n: Math.max(1, Math.min(99, Math.floor(+e.target.value || 1))) })} /></label>}
      {free && <label>They come back<select value={free.per} onChange={(e) => setFree({ per: e.target.value as FreeUses['per'] })}>{FREE_PER.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
    </div>
  )
}

type Made = Omit<SpellDef, 'id'>
/** What a spell made up here is and does. */
export function MadeFields({ reg, def, set }: { reg: Registry; def: Made; set: (p: Partial<Made>) => void }) {
  const type = def.damage?.match(new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\b`))?.[1] ?? '', dice = def.damage?.replace(type, '').trim() ?? ''
  const hurt = (d: string, t: string) => set({ damage: d.trim() ? `${d.trim()}${t ? ` ${t}` : ''}` : undefined })
  const yes = (k: 'concentration' | 'ritual' | 'addMod', name: string) => <button type="button" className={`role-chip ${def[k] ? 'on' : ''}`} aria-pressed={!!def[k]} onClick={() => set({ [k]: !def[k] || undefined })}>{name}</button>
  const time = def.time ?? 'action', known = ['action', 'bonus', 'reaction'].includes(time)
  return (
    <div className="sinv-edit sp-form">
      <label className="wide">Name<input value={def.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></label>
      <label>Level<select value={def.level} onChange={(e) => set({ level: +e.target.value, cantrip: +e.target.value ? undefined : true })}><option value={0}>Cantrip</option>{LEVELS.map((l) => <option key={l} value={l}>{levelName(l)}</option>)}</select></label>
      <label>School<select value={def.school ?? ''} onChange={(e) => set({ school: e.target.value || undefined })}><option value="">None</option>{SCHOOL_NAMES.map((s) => <option key={s} value={s}>{capital(s)}</option>)}</select></label>
      <label>Casting time<select value={known ? time : ''} onChange={(e) => set({ time: e.target.value || '1 minute' })}><option value="action">Action</option><option value="bonus">Bonus Action</option><option value="reaction">Reaction</option><option value="">Longer</option></select></label>
      {!known && <label>How long<input value={time} onChange={(e) => set({ time: e.target.value })} /></label>}
      <label>Range<input value={def.range ?? ''} placeholder="60 feet" onChange={(e) => set({ range: words(e.target.value) })} /></label>
      <label>Area<input value={def.area ?? ''} placeholder="20-foot Sphere" onChange={(e) => set({ area: words(e.target.value) })} /></label>
      <label>Duration<input value={def.duration ?? ''} placeholder="Instantaneous" onChange={(e) => set({ duration: words(e.target.value) })} /></label>
      <label>Material<input value={def.material ?? ''} onChange={(e) => { const has = (def.components ?? '').replace('M', ''); set({ material: words(e.target.value), components: `${has}${e.target.value.trim() ? 'M' : ''}` || undefined }) }} /></label>
      <div className="wide cast-kinds">
        {(['V', 'S'] as const).map((k) => { const on = !!def.components?.includes(k); return <button type="button" key={k} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ components: ['V', 'S', 'M'].filter((x) => (x === k ? !on : def.components?.includes(x))).join('') || undefined })}>{k === 'V' ? 'Verbal' : 'Somatic'}</button> })}
        {yes('concentration', 'Concentration')}{yes('ritual', 'Ritual')}</div>
      <label>Attack roll<select value={def.attack ?? ''} onChange={(e) => set({ attack: (e.target.value || undefined) as Made['attack'] })}><option value="">None</option><option value="ranged">Ranged</option><option value="melee">Melee</option></select></label>
      <label>Saving throw<select value={def.save ?? ''} onChange={(e) => set({ save: e.target.value || undefined, saved: e.target.value ? def.saved ?? 'none' : undefined })}><option value="">None</option><AbilityOptions reg={reg} /></select></label>
      <label>Damage<input value={dice} placeholder="2d8" onChange={(e) => hurt(e.target.value, type)} /></label>
      <label>Damage type<select value={type} onChange={(e) => hurt(dice, e.target.value)}><option value="">None</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}</select></label>
      {def.save && def.damage && <label>On a success<select value={def.saved ?? 'none'} onChange={(e) => set({ saved: e.target.value as Made['saved'] })}><option value="none">No damage</option><option value="half">Half damage</option></select></label>}
      <label>Healing<input value={def.heal ?? ''} placeholder="2d8" onChange={(e) => set({ heal: words(e.target.value) })} /></label>
      <label>Each higher slot level adds<input value={def.upcast ?? ''} placeholder="1d8" onChange={(e) => set({ upcast: words(e.target.value) })} /></label>
      {(def.damage || def.heal) && <div className="wide cast-kinds">{yes('addMod', 'Add your spellcasting modifier')}</div>}
      <div className="wide"><span className="lbl">Tags</span><div className="cast-kinds">{SPELL_TAGS.map((t) => { const on = !!def.tags?.includes(t), next = on ? def.tags!.filter((x) => x !== t) : [...(def.tags ?? []), t]; return <button type="button" key={t} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ tags: next.length ? next : undefined })}>{capital(t)}</button> })}</div></div>
      <div className="wide"><span className="lbl">Description</span><div className="rich-field"><RichEditor value={def.description ?? ''} minRows={4} placeholder="What it does" onChange={(v) => set({ description: words(v) })} /></div></div>
    </div>
  )
}
