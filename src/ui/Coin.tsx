import { costCp, CURRENCIES, splitCp } from '../engine/coins'

/** An amount of money (in copper) written out in coins, each in its coin's colour: "4 GP 7 CP". */
export function Cp({ cp }: { cp: number }) {
  const parts = splitCp(cp)
  if (!parts.length) { const c = CURRENCIES.find((x) => x.change) ?? CURRENCIES[0]; return <span className="coin-amt" style={{ color: c?.color }}>0 {c?.short}</span> }
  return <span className="coin-amts">{parts.map(({ coin, n }) => <span key={coin.id} className="coin-amt" style={{ color: coin.color }}>{n.toLocaleString()} {coin.short}</span>)}</span>
}

/** A price as written on an item ("15 gp"), in its coin's colour and shorthand. Anything it can't read is shown as is. */
export function Cost({ cost }: { cost?: string }) {
  if (!cost) return null
  const m = cost.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\.?\s*$/i)
  const coin = m && CURRENCIES.find((x) => x.id.toLowerCase() === m[2].toLowerCase() || x.short.toLowerCase() === m[2].toLowerCase())
  if (!m || !coin || costCp(cost) === undefined) return <>{cost}</>
  return <span className="coin-amt" style={{ color: coin.color }}>{(+m[1]).toLocaleString()} {coin.short}</span>
}
