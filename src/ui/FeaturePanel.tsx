import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import type { ComputedAttack, Computed, ResolvedFeature } from '../engine/compute'
import { DAMAGE_TYPES, signed } from '../engine/dice'
import type { TabProps } from './common'
import { damageTip, hitTip } from './calcTip'
import { DmgFormula } from './DmgText'
import { AtFeature, RichDoc, SourceSuffix, featureLink, glossLink } from './RichText'
import { ItemText } from './ItemText'

type Resource = Computed['resources'][number]
export type FeatureTarget = { kind: 'attack'; attack: ComputedAttack } | { kind: 'resource'; resource: Resource }
  /** a feature from the Actions lists, or a standard action / rule by its glossary name */
  | { kind: 'feature'; name: string; feature?: ResolvedFeature; resource?: Resource }

/** A feature's side panel from Actions (Unarmed Strike, Second Wind…): what it does, its numbers, and sheet overrides. */
export function FeaturePanel({ target, onClose, char, update, comp, reg }: TabProps & { target: FeatureTarget; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const name = target.kind === 'attack' ? target.attack.name : target.kind === 'resource' ? target.resource.name : target.feature?.feature.name ?? target.name
  const feature = target.kind === 'attack' ? target.attack.feature : target.kind === 'resource' ? target.resource.feature : target.feature
  const resource = target.kind === 'resource' ? target.resource : target.kind === 'feature' ? target.resource : undefined
  const gloss = Object.values(reg.glossary).find((g) => g.name === name)
  const text = feature?.feature.description || gloss?.description
  const abName = (id?: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id?.toUpperCase()
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel feat-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={name}>
        <header>
          <h3>{name}</h3>
          <button className="linkish" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {target.kind === 'attack' ? <AttackBody a={target.attack} abilities={reg.rules.abilities.map((x) => x.id)} {...{ char, update, comp, abName }} /> : resource ? <ResourceBody r={resource} char={char} update={update} /> : null}
        {text && <div className="sd-rule"><AtFeature k={feature?.key}><RichDoc text={text} /></AtFeature></div>}
        {feature?.feature.trigger && (() => {
          const fn = feature.feature.name, on = !(char.promptsOff ?? []).includes(fn)
          return (
            <div className="setting-row">
              <div><strong>Offer it when it triggers</strong></div>
              <button className={`switch ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => update((c) => ({ ...c, promptsOff: on ? [...(c.promptsOff ?? []), fn] : (c.promptsOff ?? []).filter((x) => x !== fn) }))}><span /></button>
            </div>
          )
        })()}
        {feature && (feature.feature.page || !gloss) && <p className="small"><SourceSuffix book={feature.parent?.book} page={feature.feature.page} extra={feature.source}
          link={featureLink(feature.parent?.link, feature.feature, !!feature.parent?.levelled)} /></p>}
        {(!feature || !feature.feature.page) && gloss && <SourceSuffix book={gloss.book} page={gloss.page} link={glossLink(gloss)} />}
      </aside>
    </div>, document.body)
}

function AttackBody({ a, char, update, comp, abName, abilities }: Pick<TabProps, 'char' | 'update' | 'comp'> & { a: ComputedAttack; abName: (id?: string) => string | undefined; abilities: string[] }) {
  const o = char.attackOverrides?.[a.name] ?? {}
  const set = (k: keyof typeof o, v: unknown) => update((c) => {
    const cur = { ...(c.attackOverrides?.[a.name] ?? {}) } as Record<string, unknown>
    if (v === undefined || v === '' || v === null) delete cur[k]; else cur[k] = v
    const all = { ...(c.attackOverrides ?? {}) }
    if (Object.keys(cur).length) all[a.name] = cur as typeof o; else delete all[a.name]
    return { ...c, attackOverrides: all }
  })
  const mark = (k: string) => (k in o ? <span className="ovr-tag">changed</span> : null)
  const star = (k: string) => (k in o ? '*' : '')
  return (
    <>
      <dl className="feat-stats">
        <dt>Attack type</dt><dd><ItemText text={a.source} /></dd>
        {a.toHit !== null && <><dt>To hit</dt><dd className={'toHit' in o ? 'ovr' : ''}><span {...hitTip(comp, a)}>{signed(a.toHit)}{star('toHit')}</span></dd></>}
        <dt>Damage</dt><dd className={'damage' in o || 'damageType' in o ? 'ovr' : ''}><span {...damageTip(a)}><DmgFormula expr={a.damage} type={a.damageType} /></span>{star('damage') || star('damageType')}</dd>
        {a.ability && <><dt>Stat</dt><dd className={'ability' in o ? 'ovr' : ''}>{abName(a.ability)}{star('ability')}</dd></>}
        <dt>Range</dt><dd className={'range' in o ? 'ovr' : ''}>{a.range ? comp.units.range(a.range) : `${comp.units.distance(5)} reach`}{star('range')}</dd>
        {a.proficient !== undefined && <><dt>Proficient</dt><dd className={'proficient' in o ? 'ovr' : ''}>{a.proficient ? 'Yes' : 'No'}{star('proficient')}</dd></>}
      </dl>
      <details className="feat-custom" open={!!a.overridden?.length}>
        <summary>Customize {a.overridden?.length ? <span className="muted small">· {a.overridden.length} changed</span> : null}</summary>
        <div className="sinv-edit">
          {a.toHit !== null && <label>To hit {mark('toHit')}<input type="number" placeholder="calculated" value={o.toHit ?? ''} onChange={(e) => set('toHit', e.target.value === '' ? undefined : +e.target.value)} /></label>}
          <label>Damage {mark('damage')}<input placeholder="calculated" value={o.damage ?? ''} onChange={(e) => set('damage', e.target.value)} /></label>
          <label>Damage type {mark('damageType')}
            <select value={o.damageType ?? ''} onChange={(e) => set('damageType', e.target.value)}>
              <option value="">{a.feature ? 'As the feature says' : 'Default'}</option>
              {DAMAGE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>Range {mark('range')}<input placeholder="e.g. 5 ft. reach or 30/120 ft" value={o.range ?? ''} onChange={(e) => set('range', e.target.value)} /></label>
          {a.toHit !== null && <label>Stat {mark('ability')}
            <select value={o.ability ?? ''} onChange={(e) => set('ability', e.target.value || undefined)}>
              <option value="">As the feature says</option>
              {abilities.map((id) => <option key={id} value={id}>{abName(id)}</option>)}
            </select>
          </label>}
          {a.toHit !== null && <label>Proficient {mark('proficient')}
            <select value={o.proficient === undefined ? '' : o.proficient ? 'yes' : 'no'} onChange={(e) => set('proficient', e.target.value === '' ? undefined : e.target.value === 'yes')}>
              <option value="">As the feature says</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>}
          <label>Notes {mark('notes')}<input value={o.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></label>
        </div>
        {a.overridden?.length ? <button className="mt" onClick={() => update((c) => { const all = { ...(c.attackOverrides ?? {}) }; delete all[a.name]; return { ...c, attackOverrides: all } })}>Undo all changes</button> : null}
      </details>
    </>
  )
}

function ResourceBody({ r, char, update }: Pick<TabProps, 'char' | 'update'> & { r: Resource }) {
  const set = char.resourceMax?.[r.name]
  const used = char.resourcesUsed?.[r.name] ?? 0
  const setMax = (v: number | undefined) => update((c) => {
    const all = { ...(c.resourceMax ?? {}) }
    if (v === undefined) delete all[r.name]; else all[r.name] = v
    return { ...c, resourceMax: all }
  })
  return (
    <>
      <dl className="feat-stats">
        <dt>Uses</dt><dd className={set !== undefined ? 'ovr' : ''}>{Math.max(0, r.max - used)} / {r.max}{set !== undefined ? '*' : ''}</dd>
        {r.reset && <><dt>Recharge</dt><dd>{r.reset}</dd></>}
      </dl>
      <details className="feat-custom" open={set !== undefined}>
        <summary>Customize</summary>
        <div className="sinv-edit">
          <label>Maximum uses {set !== undefined && <span className="ovr-tag">changed</span>}
            <input type="number" min={0} placeholder={String(r.baseMax ?? r.max)} value={set ?? ''} onChange={(e) => setMax(e.target.value === '' ? undefined : Math.max(0, Math.floor(+e.target.value)))} /></label>
        </div>
        {set !== undefined && <button className="mt" onClick={() => setMax(undefined)}>Use the feature's {r.baseMax}</button>}
      </details>
    </>
  )
}
