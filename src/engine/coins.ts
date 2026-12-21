// Coin maths for buying gear. Values in copper pieces.
export const COIN_CP: Record<string, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 }

/** "5 gp" / "1,500 gp" / "2 sp" -> copper, or undefined when there is no usable price. */
export function costCp(cost?: string): number | undefined {
  if (!cost) return undefined
  const m = cost.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)\s*$/i)
  return m ? Math.round(+m[1] * COIN_CP[m[2].toLowerCase()]) : undefined
}

export const walletCp = (cur: Record<string, number>) =>
  Object.entries(COIN_CP).reduce((n, [k, v]) => n + (cur[k] ?? 0) * v, 0)

export function formatCp(cp: number) {
  const gp = Math.floor(cp / 100), sp = Math.floor((cp % 100) / 10), c = cp % 10
  return [gp && `${gp.toLocaleString()} GP`, sp && `${sp} SP`, c && `${c} CP`].filter(Boolean).join(' ') || '0 GP'
}

/** Pay `cp` from a purse, smallest coins first, with change back in gp/sp/cp. null when it can't be afforded. */
export function pay(cur: Record<string, number>, cp: number): Record<string, number> | null {
  if (walletCp(cur) < cp) return null
  const next = { ...cur }
  let need = cp
  for (const k of ['cp', 'sp', 'ep', 'gp', 'pp']) {
    if (need <= 0) break
    const v = COIN_CP[k], have = next[k] ?? 0
    const use = Math.min(have, Math.ceil(need / v))
    next[k] = have - use
    need -= use * v
  }
  let change = -need
  next.gp = (next.gp ?? 0) + Math.floor(change / 100); change %= 100
  next.sp = (next.sp ?? 0) + Math.floor(change / 10)
  next.cp = (next.cp ?? 0) + (change % 10)
  return next
}

/** Give `cp` back as gp/sp/cp. */
export function refund(cur: Record<string, number>, cp: number) {
  return { ...cur, gp: (cur.gp ?? 0) + Math.floor(cp / 100), sp: (cur.sp ?? 0) + Math.floor((cp % 100) / 10), cp: (cur.cp ?? 0) + (cp % 10) }
}
