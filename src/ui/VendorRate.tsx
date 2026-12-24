import type { Barter } from '../engine/barter'
import type { TabProps } from './common'

const round = (x: number) => Math.round(x * 1000) / 1000
const fmt = (x: number) => String(round(x))
// what a term does to the divisor: takes it off (−) or adds it (+)
const sub = (x: number) => { const r = round(x); return r === 0 ? '0' : r > 0 ? `−${r}` : `+${-r}` }

/** What the vendor pays or charges, how that was worked out, and their attitude (shared by buying and selling). */
export function VendorRate({ b, buying, update }: { b: Barter; buying?: boolean } & Pick<TabProps, 'update'>) {
  const pct = buying ? b.buyPct : b.sellPct, att = b.attitude
  return (
    <div className="sell-rate">
      <span className="rtip sell-pct" tabIndex={0}><b>{pct}%</b> of value
        <span className="tip"><strong>What this vendor {buying ? 'charges' : 'pays'}</strong>
          {b.on ? <>
            <span className="tip-body">Price = value {buying ? `× divisor ÷ ${fmt(b.neutral)}` : '÷ divisor'}. Divisor = 100 ÷ {b.basePct}% = {fmt(b.neutral)}, then:</span>
            <ul className="tip-list">
              <li>Persuasion {b.persuasion >= 0 ? '+' : ''}{b.persuasion} (passive {b.persuasionRaw + 10}{b.persuasion !== b.persuasionRaw ? `, capped at ±${b.cap}` : ''}) × {b.perPersuasion} = {sub(b.persuasion * b.perPersuasion)}</li>
              <li>Attitude {att} × {b.perAttitude} = {sub(att * b.perAttitude)}</li>
            </ul>
            {buying
              ? <span className="tip-body">Divisor {fmt(b.divisor)}: you pay <b>{pct}%</b> (never below {b.minPct}%).</span>
              : <span className="tip-body">Divisor {fmt(Math.max(100 / b.maxPct, b.divisor))} (never below {fmt(100 / b.maxPct)}, so at most {b.maxPct}%): you get <b>{pct}%</b>.</span>}
          </> : <span className="tip-body">A flat {pct}% of value (Build → Rules).</span>}
        </span></span>
      {b.on && <div className="sell-att">
        <div className="sell-att-head"><span>Vendor attitude</span><b className={att > 0 ? 'good' : att < 0 ? 'bad' : ''}>{att > 0 ? '+' : ''}{att} · {att <= -60 ? 'Hostile' : att < -15 ? 'Unfriendly' : att <= 15 ? 'Indifferent' : att < 60 ? 'Friendly' : 'Adoring'}</b></div>
        <input type="range" aria-label="Vendor attitude" min={-100} max={100} step={5} value={att} style={{ '--att': `${(att + 100) / 2}%` } as React.CSSProperties}
          onChange={(e) => { const v = +e.target.value || undefined; update((c) => ({ ...c, vendorAttitude: v })) }} onDoubleClick={() => update((c) => ({ ...c, vendorAttitude: undefined }))} title="Double-click to reset to 0" />
        <div className="sell-att-scale"><span>−100</span><span>0</span><span>+100</span></div></div>}
    </div>
  )
}
