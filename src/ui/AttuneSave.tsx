import { useState } from 'react'
import { attuneAsks, braved, drained, type AttuneAsk } from '../engine/attunement'
import { giveIn, restSaved, restSaves } from '../engine/curses'
import { roll } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import type { Roller } from '../App'
import { useAccess } from './access'
import type { TabProps } from './common'
import { CurseSave } from './CurseSave'
import { DamageMenu, type Cause } from './DamageMenu'
import { useDamage, type SheetHistory } from './useDamage'
import { inBody } from './InBody'

type Props = TabProps & { roller: Roller; history: SheetHistory }
/** What attuning to something like the Book of Vile Darkness brings: a save, damage, or a chance of something. And the save
 *  a curse calls for after each Long Rest. */
export function AttuneSave(props: Props) {
  const { char, reg, update, history } = props, theirs = useAccess(), asks = !theirs && settingsOf(char, reg).featurePrompts, due = asks ? attuneAsks(char, reg)[0] : undefined, rest = asks && !due ? restSaves(char, reg)[0] : undefined
  // the damage outlasts the question: taking it answers that
  const dmg = useDamage(props)
  if (rest) return <>{dmg.dialogs}<CurseSave key={rest.id} {...props} on={rest} why="at the end of a Long Rest" onRolled={(keys) => history.onRoll(keys, `your ${rest.it.name} save`)} onFail={() => update((c) => restSaved(giveIn(c, rest), rest))} onClose={() => update((c) => restSaved(c, rest))} /></>
  if (!due) return dmg.dialogs
  const done = (failed?: boolean) => update((c) => braved(c, due, failed)), key = `${due.uid}/${due.key}`
  return <>{dmg.dialogs}{due.save
    ? <CurseSave key={key} {...props} on={{ it: due.it, hurt: due.save }} why="for attuning to it" yes="Accept it" onRolled={(keys) => history.onRoll(keys, `your ${due.it.name} save`)} onFail={() => done(true)} onClose={() => done()} />
    : <Fate key={key} {...props} due={due} done={() => done()} hurt={dmg.damage} />}</>
}

/** One without a save. */
function Fate({ char, comp, reg, update, roller, due, done, hurt }: Props & { due: AttuneAsk; done: () => void; hurt: (n: number, why: Cause) => void }) {
  const [said, setSaid] = useState(''), [taking, setTaking] = useState<{ amount: number; type?: string }[]>()
  const go = () => {
    const label = due.it.name
    if (due.damage) { const r = roll(due.damage, `${label}: attuning`); roller.push(r); setTaking(r.split?.map((s) => ({ amount: s.total, type: s.type })) ?? [{ amount: r.total }]) }
    else if (due.chance) { const r = roll('1d100', ''), yes = r.total <= due.chance; r.label = `${label}: ${due.name} on ${due.chance} or lower (${yes ? 'happens' : "doesn't happen"})`; roller.push(r); setSaid(yes ? `${due.name}.` : 'Nothing happens this time.') }
    else if (due.drain) {
      const all = reg.rules.abilities.filter((a) => !char.activeEffects?.includes(`drain:${a.id}`))
      if (!all.length) { setSaid('Every ability score is drained already.'); return }
      const r = roll(`1d${all.length}`, ''), a = all[r.total - 1]
      r.label = `${label}: ${a.name} drained`; roller.push(r); update((c) => drained(c, a.id)); setSaid(`Your ${a.name} is reduced by 2.`)
    }
  }
  if (taking) return <DamageMenu {...{ char, comp, reg, roller }} start={taking} name={`Attuning to ${due.it.name}`} from={{ from: 'other' }} onClose={() => setTaking(undefined)} onTake={(d, spend, why) => { update(spend); done(); hurt(d, why) }} />
  return inBody(
    <div className="trig-back" onClick={(e) => e.stopPropagation()}>
      <div className="trig-card" role="dialog" aria-modal="true" aria-label={`Attuning to ${due.it.name}`}>
        <h3>Attuning to {due.it.name}</h3>
        <p>{due.text}</p>
        {said ? <><p role="status"><b>{said}</b></p><div className="row"><button className="on" onClick={done}>Close</button></div></>
          : <div className="row"><button className="on" onClick={go}>Roll</button><button onClick={done}>Skip</button></div>}
      </div>
    </div>)
}
