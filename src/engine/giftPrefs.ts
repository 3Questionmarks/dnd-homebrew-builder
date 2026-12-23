// What a player takes from others without being asked. engine/gifts.ts applies it.

/** How gifts from one player are taken, when it isn't as usual. */
export type GiftFrom = 'auto' | 'ask'
export interface GiftPrefs {
  /** what happens to a gift nothing below is about */
  mode: GiftFrom
  /** taken even when `mode` is ask: 'Coins', or a kind of item (ITEM_CATS) */
  acceptKinds: string[]
  /** always ask about: custom items, items with values changed, and what would make the load a level worse */
  askCustom: boolean
  askChanged: boolean
  askLoad: boolean
}
export const COINS = 'Coins'
export const DEFAULT_GIFTS: GiftPrefs = { mode: 'ask', acceptKinds: [], askCustom: true, askChanged: true, askLoad: true }
