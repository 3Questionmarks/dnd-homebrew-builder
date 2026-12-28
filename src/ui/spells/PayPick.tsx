import { samePay, type Pay, type PayWay } from '../../engine/spells'

const PIPS = 4
/** What pays for a spell: a free cast, a slot of each level with how many are left, or time as a Ritual. */
export function PayPick({ ways, value, set }: { ways: PayWay[]; value?: Pay; set: (p: Pay) => void }) {
  return (
    <div className="cast-line"><span>Spell slot</span><span className="pay-tiles">{ways.map((w, i) => {
      const on = !!value && samePay(w.pay, value), left = w.left === undefined ? undefined : Math.max(0, w.left)
      return <button type="button" key={i} className={on ? 'on' : ''} aria-pressed={on} disabled={!!w.why} aria-label={`${w.label}${left === undefined ? '' : `, ${left} left`}`} title={w.why || `${w.label}${left === undefined ? '' : `: ${left} left`}`} onClick={() => set(w.pay)}>
        <b>{w.pay.by === 'free' ? 'Free' : w.label.replace(' level', '')}</b>
        {left !== undefined && <span className="pay-left">{left > PIPS ? `×${left}` : Array.from({ length: left }, (_, n) => <i key={n} />)}</span>}</button>
    })}</span></div>)
}
