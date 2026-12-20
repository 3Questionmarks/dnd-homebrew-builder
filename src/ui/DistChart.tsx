import type { Dist } from '../engine/distribution'

const pct = (q: number) => `${(q * 100).toFixed(q < 0.01 ? 2 : 1)}%`

/** Bar chart of a roll's outcome probabilities, with average and a table view. */
export function DistChart({ dist, label }: { dist: Dist; label: string }) {
  const entries = [...dist.p.entries()]
  const top = Math.max(...entries.map(([, q]) => q))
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
      <div className="dist-plot" role="img" aria-label={`${label}: average ${dist.mean.toFixed(2)}, range ${dist.min} to ${dist.max}`}>
        <div className="dist-bars">
          {entries.map(([v, q]) => (
            <div key={v} className="dist-col" tabIndex={0}>
              <div className="dist-bar" style={{ height: `${(q / top) * 100}%` }} />
              <span className="dist-tip"><b>{v}</b> · {pct(q)}</span>
            </div>
          ))}
        </div>
        <div className="dist-mean" style={{ left: `${meanPos * 100}%` }}><span>avg {dist.mean.toFixed(1)}</span></div>
      </div>
      <div className="dist-axis">
        {entries.map(([v], i) => <span key={v}>{i % step === 0 ? v : ''}</span>)}
      </div>
      {dist.sampled && <p className="muted small">Estimated from 100,000 simulated rolls: too many dice to work out exactly.</p>}
      <details className="dist-table">
        <summary>Show as table</summary>
        <table>
          <thead><tr><th>Result</th><th>Chance</th><th>This or lower</th></tr></thead>
          <tbody>
            {entries.map(([v, q]) => { cum += q; return <tr key={v}><td>{v}</td><td>{pct(q)}</td><td>{pct(cum)}</td></tr> })}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
