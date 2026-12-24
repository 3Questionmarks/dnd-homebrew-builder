import type { PartyEvent } from '../online/campaigns'
import { DiceDetail } from './DiceDetail'
import { ItemText } from './ItemText'

export const rollMark = (e: PartyEvent) => (e.data?.natural === 20 ? 'nat20' : e.data?.natural === 1 ? 'nat1' : '')

/** Someone else's roll in a notification: what it was for, the total, and the dice. */
export function RollNews({ event: e }: { event: PartyEvent }) {
  // the detail is the formula, then the dice as rolled
  const [, ...dice] = (e.data?.detail ?? '').split('\n')
  return (
    <span className={`roll-news ${rollMark(e)}`}>
      <span className="r-top"><span><ItemText text={e.text} /></span><b>{e.data?.result}</b></span>
      {dice.length > 0 && <small className="muted"><DiceDetail text={dice.join('\n')} /></small>}
    </span>
  )
}
