// Reactions an attack of yours can call for: on a hit, or on the damage it deals, offered with its result.
import type { Roller } from '../App'
import type { ComputedAttack } from '../engine/compute'
import { attackParts, reactionsFor } from '../engine/triggers'
import { useActs } from './acts'
import type { TabProps } from './common'

export function AttackReactions({ a, roller, className, ...props }: TabProps & { a: ComputedAttack; roller: Roller; className: string }) {
  const acts = useActs({ ...props, roller, onRoll: () => {}, say: () => {} }), { char, comp } = props
  const parts = attackParts(a.damageType, a.magical)
  const list = [...(a.save ? [] : reactionsFor(comp, { on: 'hit', parts })), ...reactionsFor(comp, { on: 'dealt', parts })]
    .filter((x, i, l) => l.findIndex((y) => y.feature.key === x.feature.key) === i && !(char.promptsOff ?? []).includes(x.feature.feature.name))
  if (!list.length) return null
  return <div className={className}>
    {list.map((x) => {
      const act = acts.own(x, 'reaction'), on = x.feature.feature.trigger?.on
      return <button key={x.feature.key} type="button" disabled={act.none || !!act.why} title={act.why || act.tip} onClick={act.use}>
        {on === 'hit' ? 'Hit? ' : a.save ? 'Damage dealt? ' : 'Hit? '}Use {x.feature.feature.name}</button>
    })}
    {acts.dialog}
  </div>
}
