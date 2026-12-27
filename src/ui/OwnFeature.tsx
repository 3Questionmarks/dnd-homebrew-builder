import { useState } from 'react'
import { profName, statName } from '../engine/describe'
import { raiseBy } from '../engine/study'
import type { Character, Effect, Feature, Registry } from '../engine/types'
import type { TabProps } from './common'
import { ask } from './Ask'

// A feature that's only this character's, such as one from a card: what it does in short, and changing or removing it.

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)
const DEFENSE: Record<string, string> = { immune: 'Immunity', resist: 'Resistance', vulnerable: 'Vulnerability' }
/** "Strength +2", "Expertise in History" */
export function inShort(f: Feature, reg: Registry): string {
  const stat = (k: string) => (k.startsWith('score.') ? statName(k, reg).replace(/ score$/, '') : k === 'speed' ? 'Speed' : statName(k, reg)), cap = (t: string) => t[0].toUpperCase() + t.slice(1)
  const names = (l: string[]) => l.map((p) => profName(p, reg)).join(', ')
  return (f.effects ?? []).flatMap((e) => [
    ...Object.entries(e.add ?? {}).flatMap(([k, v]) => (k.startsWith('max.') ? [] : `${stat(k)} ${typeof v === 'number' ? signed(v) : v}`)),
    ...Object.entries(e.rollBonus ?? {}).map(([k, v]) => `${k === 'save' ? 'Saving throws' : stat(k)} ${typeof v === 'number' ? signed(v) : v}`),
    ...(e.expertise?.length ? [`Expertise in ${names(e.expertise)}`] : e.proficiency?.length ? [`Proficiency in ${names(e.proficiency)}`] : []),
    ...(e.dawnTemp ? [`${e.dawnTemp} Temporary Hit Points at dawn`] : []),
    ...(e.defense ?? []).map((d) => { const [kind, type] = d.split('.'); return `${DEFENSE[kind] ?? cap(kind)} to ${cap(type ?? '')}` }),
  ]).join(', ')
}

const scoreOf = (e: Effect) => Object.keys(e.add ?? {}).filter((k) => k.startsWith('score.'))
/** Its scores go as far as they can with this character, whatever their usual maximum. */
function fitted(c: Character, reg: Registry, f: Feature): Feature {
  let at = c
  const effects = (f.effects ?? []).map((e) => {
    if (!scoreOf(e).length) return e
    const add = Object.fromEntries(Object.entries(e.add!).filter(([k]) => !k.startsWith('max.')))
    for (const k of scoreOf(e)) { const a = k.slice(6), n = +add[k], up = raiseBy(at, reg, a, n, n > 0 ? 30 : 1); add[k] = up.by; if (up.max) add[`max.${a}`] = up.max }
    const done = { ...e, add }
    at = { ...at, customFeatures: [...at.customFeatures, { name: f.name, effects: [done] }] }
    return done
  })
  return { ...f, effects }
}

export function OwnFeature({ char, reg, update, id }: Pick<TabProps, 'char' | 'reg' | 'update'> & { id: string }) {
  const f = char.customFeatures.find((x) => x.id === id), [draft, setDraft] = useState<Feature>()
  if (!f) return null
  const remove = async () => {
    if (await ask({ title: `Remove ${f.name}?`, body: <p>What it does ends too.</p>, yes: 'Remove', danger: true })) update((c) => ({ ...c, customFeatures: c.customFeatures.filter((x) => x.id !== id) }))
  }
  if (!draft) return <div className="row own-feat"><button className="small" onClick={() => setDraft(f)}>Edit</button><button className="small danger" onClick={() => void remove()}>Remove</button></div>
  const change = (i: number, e: Effect) => setDraft({ ...draft, effects: draft.effects!.map((x, j) => (j === i ? e : x)) })
  const save = () => {
    update((c) => ({ ...c, customFeatures: c.customFeatures.map((x) => {
      if (x.id !== id) return x
      const next = { ...draft, name: draft.name.trim() || x.name }
      return JSON.stringify(next.effects) === JSON.stringify(x.effects) ? next : fitted({ ...c, customFeatures: c.customFeatures.filter((y) => y !== x) }, reg, next)
    }) }))
    setDraft(undefined)
  }
  return (
    <form className="own-feat-form" onSubmit={(e) => { e.preventDefault(); save() }}>
      <label>Name<input value={draft.name} maxLength={100} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      {(draft.effects ?? []).map((e, i) => {
        const number = (rec: 'add' | 'rollBonus') => Object.entries(e[rec] ?? {}).filter(([k, v]) => typeof v === 'number' && !k.startsWith('max.')).map(([k, v]) => {
          const what = k === 'save' ? 'Saving throws' : statName(k, reg), ability = k.startsWith('score.')
          const to = (key: string, n: number) => change(i, { ...e, [rec]: Object.fromEntries(Object.entries(e[rec]!).flatMap(([x, y]) => (x === k ? [[key, n]] : x === `max.${k.slice(6)}` ? [] : [[x, y]]))) })
          return <label key={`${rec}${k}`}>{ability ? <select aria-label="Ability score" value={k} onChange={(ev) => to(ev.target.value, +v)}>{reg.rules.abilities.map((a) => <option key={a.id} value={`score.${a.id}`} disabled={`score.${a.id}` !== k && `score.${a.id}` in e.add!}>{a.name}</option>)}</select> : what}
            <input type="number" aria-label={what} value={+v} onChange={(ev) => to(k, Math.trunc(+ev.target.value) || 0)} /></label>
        })
        const skills = (e.proficiency ?? []).flatMap((p, j) => (p.startsWith('skill.') ? [<label key={p}>{e.expertise?.includes(p) ? 'Expertise' : 'Proficiency'}
          <select value={p} onChange={(ev) => { const swap = (l?: string[]) => l?.map((x) => (x === p ? ev.target.value : x)); change(i, { ...e, proficiency: e.proficiency!.map((x, n) => (n === j ? ev.target.value : x)), ...(e.expertise ? { expertise: swap(e.expertise) } : {}) }) }}>
            {reg.rules.skills.map((s) => <option key={s.id} value={`skill.${s.id}`} disabled={`skill.${s.id}` !== p && e.proficiency!.includes(`skill.${s.id}`)}>{s.name}</option>)}</select></label>] : []))
        return [...number('add'), ...number('rollBonus'), ...skills]
      })}
      <label>Description<textarea rows={5} value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
      <div className="row"><button className="on">Save</button><button type="button" onClick={() => setDraft(undefined)}>Cancel</button></div>
    </form>
  )
}
