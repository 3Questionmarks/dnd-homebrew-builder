// Exhaustion by the Rules option: the level you die at, and how many levels a Long Rest removes.
type Opts = Record<string, unknown>
const num = (o: Opts, k: string, d: number) => (typeof o[k] === 'number' && (o[k] as number) > 0 ? (o[k] as number) : d)

export const exhMax = (o: Opts) => (o.exhaustionRule === 'custom' ? num(o, 'exhLevels', 6) : 6)
export const exhPerRest = (o: Opts) => (o.exhaustionRule === 'custom' ? num(o, 'exhPerRest', 1) : 1)
export const clampExh = (n: number, o: Opts) => Math.max(0, Math.min(exhMax(o), n))
