import { SECONDS_PER_DAY } from './calendar'
import { nowOf, passTime } from './clock'
import { eatFood, markRest } from './daily'
import { exhRestLevels } from './exhaustion'
import { autoPickFood, foodsOf } from './foods'
import { nightRecovery } from './nightRest'
import { settingsOf } from './settings'
import { endNotices, tickTimed } from './timed'
import type { Character, Registry } from './types'

/**
 * Let any amount of time pass. Whole days eat and rest each day as the character's `downtime` says, so downtime doesn't
 * need a rest per day. `counted`: see passTime.
 */
export function skipTime(c0: Character, s: number, reg: Registry, counted = 0): Character {
  const days = Math.floor(s / SECONDS_PER_DAY)
  if (!days) return passTime(c0, s, reg, counted)
  let c = c0, shortDay = 0
  const o = settingsOf(c0, reg).options, need = typeof o.foodPerRest === 'number' && o.foodPerRest > 0 ? o.foodPerRest : 10
  const dt = c0.downtime ?? {}
  for (let d = 1; d <= days; d++) {
    if (o.foodRule === true && dt.food === 'provided') c = eatFood(c, Math.max(0, need - (c.foodBank ?? 0)))
    else if (o.foodRule === true && dt.food === 'supplies') {
      const want = Math.max(0, need - (c.foodBank ?? 0))
      const foods = foodsOf(c, reg)
      const pick = want ? autoPickFood(foods, want) : {}
      const got = foods.reduce((n, f) => n + f.food * Math.min(f.qty, pick[f.uid] ?? 0), 0)
      if (got < want && !shortDay) shortDay = d
      c = eatFood({ ...c, inventory: c.inventory.map((e) => (pick[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, pick[e.uid]) } : e)).filter((e) => e.qty > 0) }, got)
    }
    // a night's rest: counts as rested, and takes a day off durations in days (as a Long Rest does)
    const fed = o.foodRule !== true || (c.foodBank ?? 0) >= need
    const share = o.foodRule !== true ? 1 : Math.min(1, (c.foodBank ?? 0) / need)
    // the night's rest: a Long Rest's recovery (a share of it when short on food), and the day counts as rested
    if (dt.rest) c = tickTimed(markRest(nightRecovery(c, reg, share), nowOf(c) + SECONDS_PER_DAY), { days: 1 }).char
    c = passTime(c, SECONDS_PER_DAY, reg, d === 1 ? counted : 0)
    // and, with the day's food, it lowers Exhaustion as a Long Rest does
    if (dt.rest && fed && (c.exhaustion ?? 0) > 0) c = { ...c, exhaustion: Math.max(0, c.exhaustion! - exhRestLevels(o, 'long')) || undefined }
  }
  if (shortDay) endNotices.say.add(`Your food ran out on day ${shortDay} of the ${days} skipped: from then on you went hungry`)
  return passTime(c, s - days * SECONDS_PER_DAY, reg)
}
