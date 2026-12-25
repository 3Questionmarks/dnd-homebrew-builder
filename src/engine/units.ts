// Measurement systems. Content is always written in D&D's imperial units; this converts for display.
//   imperial  — feet, pounds, gallons (the books)
//   squares   — standardized generic units: SQUARE (sq) = 5 ft for movement and ranges, HT = 1 ft for
//               heights, TU = 1 mile for travel, WT = 1 lb for weight, VOL = 1 gallon for volume
//   metric    — rough metric like Baldur's Gate 3: 5 ft = 1.5 m, 1 lb = 0.5 kg, 1 gallon = 4 L
export type UnitSystem = 'imperial' | 'squares' | 'metric'

export interface Units {
  system: UnitSystem
  /** A game distance in feet, e.g. speed or range. */
  distance: (ft: number) => string
  /** A real-world length in feet, e.g. a creature's height. Never shown as squares. */
  length: (ft: number) => string
  weight: (lb: number) => string
  /** Unit label for weights, e.g. for "12 / 150 lb". */
  weightUnit: string
  /** Convert a weight in pounds to the display unit's number. */
  weightValue: (lb: number) => number
  /** The same without rounding, and back to pounds: for formulas and for numbers you type. */
  weightNum: (lb: number) => number
  toLb: (shown: number) => number
  /** Rewrite measurements inside free text. */
  text: (s: string) => string
  /** Text about body sizes (heights): metric converts, squares keeps feet. */
  sizeText: (s: string) => string
  /** A weapon range like "20/60" (feet). */
  range: (r: string) => string
}

const round = (n: number, dp = 1) => { const f = 10 ** dp; return Math.round(n * f) / f }
const num = (n: number) => String(round(n)).replace(/\.0$/, '')
const plural = (n: number, one: string, many: string) => (Math.abs(n) === 1 ? one : many)

export function makeUnits(system: UnitSystem = 'imperial'): Units {
  const metricWeight = system === 'metric'
  const genericWeight = system === 'squares'
  const m = (ft: number) => ft * 0.3 // 5 ft = 1.5 m
  const distance = (ft: number) =>
    system === 'squares' ? `${num(ft / 5)} sq` : system === 'metric' ? `${num(m(ft))} m` : `${num(ft)} ft`
  const length = distance
  const weightNum = (lb: number) => (metricWeight ? lb * 0.5 : lb)
  const toLb = (shown: number) => (metricWeight ? shown * 2 : shown)
  const weightValue = (lb: number) => round(weightNum(lb))
  const weightUnit = metricWeight ? 'kg' : genericWeight ? 'wt' : 'lb'
  const weight = (lb: number) => `${num(weightValue(lb))} ${weightUnit}`

  const text = (s: string) => {
    if (system === 'imperial' || !s) return s
    let out = s
    // heights and other body sizes: "about 4–5 feet tall" stay feet in squares mode
    const range = String.raw`(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?`
    const kept: string[] = []
    out = out.replace(new RegExp(`${range}[ -](?:feet|foot|ft\\.?)(\\s+tall)`, 'gi'), (_m, a, b, tall) => {
      kept.push(system === 'metric' ? `${num(m(+a))}${b ? `–${num(m(+b))}` : ''} m${tall}`
        : `${num(+a)}${b ? `–${num(+b)}` : ''} ht${tall}`)
      return `\u0000${kept.length - 1}\u0000`
    })
    // "60-foot radius", "a 10-foot pole"
    out = out.replace(new RegExp(`${range}-(?:foot|feet)\\b`, 'gi'), (_, a, b) =>
      system === 'metric' ? `${num(m(+a))}${b ? `–${num(m(+b))}` : ''}-meter` : `${num(+a / 5)}${b ? `–${num(+b / 5)}` : ''}-square`)
    // "30 feet", "120 ft", "5 to 10 feet"
    out = out.replace(new RegExp(`${range}\\s*(?:feet|foot|ft\\.?)(?![a-z])`, 'gi'), (_, a, b) => {
      if (system === 'metric') return `${num(m(+a))}${b ? `–${num(m(+b))}` : ''} m`
      const sa = +a / 5, sb = b ? +b / 5 : undefined
      return `${num(sa)}${sb !== undefined ? `–${num(sb)}` : ''} ${plural(sb ?? sa, 'square', 'squares')}`
    })
    if (system === 'metric') {
      out = out.replace(/(\d+(?:\.\d+)?)\s*(?:miles?|mi\.)(?![a-z])/gi, (_, a) => `${num(+a * 1.5)} km`)
      out = out.replace(/(\d+(?:\.\d+)?)[ -](?:inch(?:es)?|in\.)(?![a-z])/gi, (_, a) => `${num(+a * 2.5)} cm`)
    }
    if (system === 'squares') out = out.replace(/(\d+(?:\.\d+)?)\s*(?:miles?|mi\.)(?![a-z])/gi, (_, a) => `${num(+a)} tu`)
    if (genericWeight || metricWeight) {
      // "1½ pints" -> "1.5 pints", "½ pint" -> "0.5 pint"
      out = out.replace(/(\d+)½(?=[ -]?[a-z])/gi, (_, a) => `${a}.5`).replace(/(^|[^\d])½(?=[ -]?[a-z])/gi, '$10.5')
    }
    if (genericWeight) {
      out = out.replace(/(\d+(?:\.\d+)?)\s*quarts?(?![a-z])/gi, (_, a) => `${num(+a / 4)} vol`)
      out = out.replace(/(\d+(?:\.\d+)?)[ -]ounces?(?![a-z])/gi, (_, a) => `${num(+a / 128)} vol`)
      out = out.replace(new RegExp(`${range}\\s*(?:pounds?|lbs?\\.?)(?![a-z])`, 'gi'), (_, a, b) => `${num(+a)}${b ? `–${num(+b)}` : ''} wt`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*gallons?(?![a-z])/gi, (_, a) => `${num(+a)} vol`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*pints?(?![a-z])/gi, (_, a) => `${num(+a / 8)} vol`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*(?:cubic feet|cubic foot)/gi, (_, a) => `${num(+a * 7.5)} vol`)
    }
    if (metricWeight) {
      out = out.replace(new RegExp(`${range}\\s*(?:pounds?|lbs?\\.?)(?![a-z])`, 'gi'), (_, a, b) =>
        `${num(+a * 0.5)}${b ? `–${num(+b * 0.5)}` : ''} kg`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*gallons?(?![a-z])/gi, (_, a) => `${num(+a * 4)} L`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*quarts?(?![a-z])/gi, (_, a) => `${num(+a)} L`)
      out = out.replace(/(\d+(?:\.\d+)?)([ -])ounces?(?![a-z])/gi, (_, a, sep) => `${num(+a * 30)}${sep === '-' ? '-' : ' '}ml`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*pints?(?![a-z])/gi, (_, a) => `${num(+a * 0.5)} L`)
      out = out.replace(/(\d+(?:\.\d+)?)\s*(?:cubic feet|cubic foot)/gi, (_, a) => `${num(+a * 28)} L`)
    }
    return out.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[+i])
  }
  const range = (r: string) => {
    // "10 ft. reach" (melee) follows the unit setting too
    const reach = r.match(/^\s*(\d+(?:\.\d+)?)\s*(?:ft\.?|feet)?\s*reach\s*$/i)
    if (reach) return `${distance(+reach[1])} reach`
    const parts = r.replace(/\s*(?:ft\.?|feet)\s*$/i, '').split('/').map((x) => +x)
    if (parts.some(isNaN)) return r
    if (system === 'squares') return `${parts.map((p) => num(p / 5)).join('/')} sq`
    if (system === 'metric') return `${parts.map((p) => num(m(p))).join('/')} m`
    return `${parts.join("/")} ft`
  }
  // heights: generic HT in standardized mode, never squares
  const sizeText = (s: string) => system !== 'squares' ? text(s)
    : s.replace(/(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?[ -](?:feet|foot|ft\.?)(?![a-z])/gi, (_, a, b) => `${num(+a)}${b ? `–${num(+b)}` : ''} ht`)
  return { system, distance, length, weight, weightUnit, weightValue, weightNum, toLb, text, range, sizeText }
}
