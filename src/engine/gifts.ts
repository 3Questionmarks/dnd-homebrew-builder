import { compute, itemOf, weightOf } from './compute'
import { COINS, type GiftFrom } from './giftPrefs'
import { catOf } from './items'
import { loadAt } from './load'
import { settingsOf } from './settings'
import type { Character, InventoryEntry, Registry } from './types'

// Which gifts from other players a character takes without asking. It's worked out in the receiving player's browser,
// because it depends on their settings and their load; online/gifts.ts does the accepting.

export interface Gift { items: InventoryEntry[] | null; coins: Record<string, number> | null }

/** Whether to take it straight away and, if a rule says to ask, why. `reg` is the content as this character sees it. */
export function judgeGift(g: Gift, char: Character, reg: Registry, from?: GiftFrom): { accept: boolean; why: string[] } {
  const st = settingsOf(char, reg), p = st.gifts
  // coins that are always welcome are welcome from anyone
  if (g.coins && p.acceptKinds.includes(COINS)) return { accept: true, why: [] }
  const items = g.items ?? [], why: string[] = []
  const some = (one: string, any: string) => (items.length > 1 ? any : one)
  if (p.askCustom && items.some((e) => e.custom || !itemOf(reg, e))) why.push(some("It's a custom item.", 'It has a custom item in it.'))
  if (p.askChanged && items.some((e) => Object.keys(e.edits ?? {}).length)) why.push(some('Some of its values have been changed.', 'Something in it has had its values changed.'))
  if (p.askLoad) {
    const comp = compute(char, reg)
    const coins = g.coins && st.options.coinWeight ? Object.values(g.coins).reduce((a, b) => a + b, 0) * comp.evalF(reg.rules.formulas.coinWeight ?? 0.02) : 0
    const now = loadAt(comp), then = loadAt(comp, weightOf(reg, items) + coins)
    if (now && then && then.rank > now.rank) why.push(`It would take you from ${now.name} to ${then.name}.`)
  }
  if (why.length) return { accept: false, why }
  const kind = !g.coins && items.length > 0 && items.every((e) => p.acceptKinds.includes(catOf(itemOf(reg, e)!)))
  return { accept: from ? from === 'auto' : p.mode === 'auto' || kind, why: [] }
}
