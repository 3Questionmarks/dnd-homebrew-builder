import type { PartyEvent } from '../online/campaigns'
import { DiceDetail, RollHalf } from './DiceDetail'
import { ItemText } from './ItemText'

/** Someone else's roll, as a line in a notice: what it was for, the total, and the dice. */
export function RollNews({ event: e }: { event: PartyEvent }) {
  // the detail is the formula, then the dice as rolled
  const [, ...dice] = (e.data?.detail ?? '').split('\n'), natural = e.data?.natural
  return (
    <span className={`roll-news ${natural === 20 ? 'nat20' : natural === 1 ? 'nat1' : ''}`}>
      <span className="notice-text"><ItemText text={e.text} /></span><span className="notice-result roll-both"><b>{e.data?.result}</b><RollHalf label={e.text} total={e.data?.result ?? 0} /></span>
      {dice.length > 0 && <small className="muted"><DiceDetail text={dice.join('\n')} /></small>}
    </span>
  )
}
