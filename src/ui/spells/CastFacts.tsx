import type { ReactNode } from 'react'
import { untyped } from '../../engine/dice'
import type { CastRolls, MySpell, Rolls } from '../../engine/spells'
import type { TabProps } from '../common'
import { DmgLabel, Heals } from '../DmgText'
import { DamageOf, RichDoc } from '../RichText'
import { areaOf, capital, inShort, oneType, rangeOf, timeOf } from './show'

/** What a spell takes: its time, range, area, duration and components, each under its name. */
export function CastFacts({ s, comp }: Pick<TabProps, 'comp'> & { s: MySpell }) {
  const { def } = s, needs = !s.item && def.components
  const facts: [string, ReactNode][] = [
    ['Casting time', timeOf(def)], ['Range', inShort(rangeOf(def, comp))], ['Area', inShort(areaOf(def, comp))],
    [def.concentration ? 'Concentration' : 'Duration', def.duration && capital(def.duration)], ['Components', needs && needs.split('').join(', ')]]
  const notes: [string, string | false | undefined][] = [['Trigger', def.trigger], ['Material', needs && needs.includes('M') && def.material]]
  return (
    <div className="cast-facts">
      <dl>{facts.map(([name, v]) => v && <div key={name}><dt>{name}</dt><dd>{v}</dd></div>)}</dl>
      {notes.map(([name, v]) => v && <p key={name}><small className="muted">{name}</small> {capital(v)}</p>)}
    </div>)
}

const kindOfRoll = (p: Rolls) => (p.damage ? 'Damage' : p.heal ? 'Healing' : p.temp ? 'Temporary HP' : p.save ? 'Saving throw' : 'Attack')
/** What it does, a line for each roll: what it is, how it hits, and how much. `hit`: its to hit or save DC. */
export function CastDoes({ s, rolls, hit }: { s: MySpell; rolls: CastRolls; hit: (p: Rolls) => ReactNode }) {
  if (!rolls.parts.length) return null
  return (
    <div className="cast-does">{rolls.parts.map((p, i) => <div key={i}>
      <span>{p.name && p.name !== s.def.name ? p.name : kindOfRoll(p)}</span>
      <span>{hit(p)}</span>
      <span>{!i && rolls.times > 1 && <b>{rolls.times} × </b>}{p.damage && <DmgLabel expr={p.damage} />}{p.heal && <Heals>{untyped(p.heal)} HP</Heals>}{p.temp && <b>{untyped(p.temp)} HP</b>}
        {p.damage && p.save && p.saved === 'half' && <small className="muted block">Half on a save</small>}</span>
    </div>)}</div>)
}

/** Its text, folded away. */
export function CastText({ s, rolls }: { s: MySpell; rolls: CastRolls }) {
  return s.def.description ? <details className="cast-text"><summary>Description</summary><div><DamageOf type={oneType(rolls)}><RichDoc text={s.def.description} /></DamageOf></div></details> : null
}
