import { coinOf, costCp, CURRENCIES, splitCp, walletCp } from '../engine/coins'

/** An amount of money (in copper) written out in coins, each in its coin's colour: "4 GP 7 CP". */
export function Cp({ cp }: { cp: number }) {
  const parts = splitCp(cp)
  if (!parts.length) { const c = CURRENCIES.find((x) => x.change) ?? CURRENCIES[0]; return <span className="coin-amt" style={{ color: c?.color }}>0 {c?.short}</span> }
  return <span className="coin-amts">{parts.map(({ coin, n }) => <span key={coin.id} className="coin-amt" style={{ color: coin.color }}>{n.toLocaleString()} {coin.short}</span>)}</span>
}

/** What a purse is worth in gold ("253.5 GP"), with its coins on hover. `carrying`: party gold on them, which isn't counted. */
export function Worth({ coins, carrying = {} }: { coins: Record<string, number>; carrying?: Record<string, number> }) {
  const gold = coinOf('gp') ?? CURRENCIES.find((c) => c.change) ?? CURRENCIES[0]
  const inGold = (c: Record<string, number>) => `${(walletCp(c) / gold.cp).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${gold.short}`
  // a coin that's since been taken out of the rules is listed but worth nothing
  const list = (c: Record<string, number>) => [...CURRENCIES.filter((k) => c[k.id]).map((k) => `${c[k.id].toLocaleString()} ${k.name}`), ...Object.keys(c).filter((k) => c[k] && !coinOf(k)).map((k) => `${c[k]} ${k}`)]
  const own = list(coins), party = list(carrying)
  return <span className="coin-amt worth" style={{ color: gold.color }}
    title={[own.length ? ['Coins', ...own].join('\n') : 'No coins', party.length > 0 && [`Carrying for the party: ${inGold(carrying)}`, ...party].join('\n')].filter(Boolean).join('\n\n')}>{inGold(coins)}</span>
}

/** A price as written on an item ("15 gp"), in its coin's colour and shorthand. Anything it can't read is shown as is. */
export function Cost({ cost }: { cost?: string }) {
  if (!cost) return null
  const m = cost.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\.?\s*$/i)
  const coin = m && CURRENCIES.find((x) => x.id.toLowerCase() === m[2].toLowerCase() || x.short.toLowerCase() === m[2].toLowerCase())
  if (!m || !coin || costCp(cost) === undefined) return <>{cost}</>
  return <span className="coin-amt" style={{ color: coin.color }}>{(+m[1]).toLocaleString()} {coin.short}</span>
}
