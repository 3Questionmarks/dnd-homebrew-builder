import { useState } from 'react'
import type { Dist } from '../engine/distribution'

const pct = (q: number) => `${(q * 100).toFixed(q < 0.01 ? 2 : 1)}%`

/** Bar chart of a roll's outcome probabilities, with average and a table view. */
export function DistChart({ dist, label, modes = false }: { dist: Dist; label: string; modes?: boolean }) {
  const [mode, setMode] = useState<'normal' | 'atLeast' | 'atMost'>('normal')
  const entries = [...dist.p.entries()]
  const top = Math.max(...entries.map(([, q]) => q))
  // AnyDice's views: the chance of exactly / at least / at most each result
  const below: number[] = []; let run = 0
  for (const [, q] of entries) { run += q; below.push(run) }
  const shownQ = entries.map(([, q], i) => (mode === 'atLeast' ? 1 - below[i] + q : mode === 'atMost' ? below[i] : q))
  const barTop = mode === 'normal' ? top : 1
  const word = mode === 'atLeast' ? 'or higher' : mode === 'atMost' ? 'or lower' : ''
  const range = dist.max - dist.min || 1
  const step = entries.length > 24 ? Math.ceil(entries.length / 12) : 1
  const meanPos = ((dist.mean - dist.min) / range) * (1 - 1 / entries.length) + 0.5 / entries.length
  let cum = 0
  return (
    <figure className="dist">
      <figcaption>
        <strong>{label}</strong>
        <span className="dist-stats">
          <span>Average <b>{dist.mean.toFixed(2)}</b></span>
          <span>Spread (SD) <b>{dist.sd.toFixed(2)}</b></span>
          <span>Range <b>{dist.min}–{dist.max}</b></span>
          <span>Most likely <b>{entries.find(([, q]) => q === top)![0]}</b> ({pct(top)}, tallest bar)</span>
        </span>
      </figcaption>
      {modes && (
        <div className="dist-modes">
          {([['normal', 'Exactly'], ['atLeast', 'At least'], ['atMost', 'At most']] as const).map(([m, name]) => (
            <button key={m} type="button" className={`chip ${mode === m ? 'on' : ''}`} onClick={() => setMode(m)}>{name}</button>
          ))}
        </div>
      )}
      <div className="dist-plot" role="img" aria-label={`${label}: average ${dist.mean.toFixed(2)}, range ${dist.min} to ${dist.max}`}>
        <div className="dist-bars">
          {entries.map(([v], i) => (
            <div key={v} className="dist-col" tabIndex={0}>
              <div className="dist-bar" style={{ height: `${(shownQ[i] / barTop) * 100}%` }} />
              <span className="dist-tip"><b>{v}{word && ` ${word}`}</b> · {pct(shownQ[i])}</span>
            </div>
          ))}
        </div>
        {mode === 'normal' && <div className="dist-mean" style={{ left: `${meanPos * 100}%` }}><span>avg {dist.mean.toFixed(1)}</span></div>}
      </div>
      <div className="dist-axis">
        {entries.map(([v], i) => <span key={v}>{i % step === 0 ? v : ''}</span>)}
      </div>
      {dist.sampled && <p className="muted small">Estimated from simulated rolls: too many dice to work out exactly.</p>}
      <details className="dist-table">
        <summary>Show as table</summary>
        <table>
          <thead><tr><th>Result</th><th>Chance</th><th>This or lower</th><th>This or higher</th></tr></thead>
          <tbody>
            {entries.map(([v, q]) => { const hi = 1 - cum; cum += q; return <tr key={v}><td>{v}</td><td>{pct(q)}</td><td>{pct(cum)}</td><td>{pct(hi)}</td></tr> })}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
