import { catchUp, isLate, restToAnswer, type PartyClock } from '../engine/partyTime'
import { settingsOf, viewFor } from '../engine/settings'
import { endNotices } from '../engine/timed'
import type { Character } from '../engine/types'
import { getStored } from '../state'
import { campaigns, registryFor, timeOf, type Campaign } from './campaigns'
import { change, charsHere } from './casts'
import { withLock } from './lock'

// Takes the player's characters here through party time they haven't been through yet (engine/partyTime.ts).

const following = () => {
  const { campaigns: cs, byChar, ids } = campaigns()
  return charsHere().flatMap((char) => {
    const c = cs.find((x) => x.id === byChar[char.id]), m = c?.members.find((x) => x.character === ids[char.id])
    const t = c && timeOf(c, m?.character)
    return c && t && m?.time ? [{ char, c, t, m, key: m.time }] : []
  })
}
/** Whether any of them has time to catch up on, other than a rest its player has to answer first. */
export const isBehind = () => following().some(({ char, t, key }) => char.partyTime?.in !== key || (isLate(char, t) && !restToAnswer(char, t, registryFor(char.id))))

/** What happens to a character that isn't on screen isn't said on the one that is. */
function unsaid<T>(fn: () => T): T {
  const was = { gone: [...endNotices.gone], ended: [...endNotices.ended], say: [...endNotices.say] }
  try { return fn() } finally {
    endNotices.gone.clear(); endNotices.ended.clear(); endNotices.say.clear()
    for (const x of was.gone) endNotices.gone.add(x)
    for (const [k, v] of was.ended) endNotices.ended.set(k, v)
    for (const x of was.say) endNotices.say.add(x)
  }
}

/** Something cast later in party time than the sheet has reached goes on in its turn, so time stops there first. */
const holdAt = (c: Campaign, online: string, char: Character, t: PartyClock) =>
  Math.min(Infinity, ...(c.casts ?? []).filter((x) => x.status === 'waiting' && x.to === online && x.step !== undefined && x.step > (char.partyTime?.step ?? t.step)).map((x) => x.step!))

/** Catch everyone up as far as they can go now. True if anyone moved. */
export const catchUpAll = () => withLock(async () => {
  let moved = false
  for (const { char, c, t, m, key } of following()) {
    const reg = registryFor(char.id), go = () => change(char.id, (x) => {
      const n = catchUp(x, key, t, m.step ?? null, viewFor(reg, settingsOf(x, reg)), holdAt(c, m.character, x, t))
      if (n !== x) moved = true
      return n
    })
    if (getStored<string | null>('active', null) === char.id) go(); else unsaid(go)
  }
  return moved
}, 'dndb-casts')
