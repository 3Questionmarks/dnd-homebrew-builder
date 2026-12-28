import { isDead, skipGivenRest } from '../engine/restore'
import type { Roller } from '../App'
import type { TabProps } from './common'
import { RestPanel } from './RestPanel'

/** The Short Rest a spell gave (Prayer of Healing): the usual Short Rest, taking no time. Closing it lets it go. */
export function GivenRest({ char, comp, reg, update, roller }: Pick<TabProps, 'char' | 'comp' | 'reg' | 'update'> & { roller: Roller }) {
  const from = char.settings?.restGiven
  if (!from || isDead(char, reg)) return null
  return <RestPanel kind="short" given={from} {...{ char, comp, reg, update, roller }} onClose={() => update(skipGivenRest)} />
}
