import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import type { CardPictures } from '../online/engine'
import { lendImage } from '../engine/images'
import { getCardPictures, type SentCards } from '../online/party'
import { onlineState, openly } from '../online/session'
import { showPicture } from '../online/pictures'
import { useStored } from '../state'
import { usePicture } from './usePicture'

// Pictures for the faces of cards. A player adds their own, which are kept with their account and seen by everyone in their
// campaigns, and one account's can be for everyone on the site. A card without one has its icon on a plain frame.

/** What the back of the cards is called among their pictures. */
export const BACK = 'back'
const NONE: CardPictures = { pics: {}, credit: '' }

/** The campaign whose cards are being shown. */
export const CardCampaign = createContext<string | undefined>(undefined)

const theirs = new Map<string, CardPictures>(), subs = new Set<() => void>()
/** Everyone's on this site, for cards that have no other picture. */
const SITE = 'site'
function got(from: string, r: SentCards | null | undefined) {
  const pics = Object.entries(r?.pics ?? {})
  theirs.set(from, { credit: r?.credit ?? '', link: r?.link, pics: Object.fromEntries(pics.map(([k, v]) => [k, v.img])) })
  subs.forEach((f) => f())
  return pics
}
let site: Promise<void> | null = null
const fetchSite = () => (site ??= openly(async (c) => {
  for (const [, { img, file }] of got(SITE, await c.rpc<SentCards | null>('get_site_cards'))) void lendImage(img, file, () => c.download(file)).catch(() => {})
}).catch(() => { site = null /* the icons do, and it's tried again for the next deck */ }))
/** Fetch the pictures the cards have, ahead of any being turned over. */
export function useCardPictures(campaign?: string) {
  useEffect(() => {
    void fetchSite()
    if (!campaign || !onlineState().user) return
    getCardPictures(campaign).then((r) => { for (const [, { img, file }] of got(campaign, r)) showPicture(img, file) }).catch(() => { /* the others do */ })
  }, [campaign])
}

/** An address to link to. Another player can have typed it, so nothing but a website's will do. */
export function webAddress(text?: string): string | undefined {
  const t = text?.trim()
  if (!t) return undefined
  try { const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(t) ? t : `https://${t}`); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined } catch { return undefined }
}

const listen = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
/** The picture for a card's `icon`, and who made it. */
export function useCardArt(icon: string, mine?: boolean): { src?: string; credit: string; link?: string } {
  const campaign = useContext(CardCampaign), [own] = useStored<CardPictures>('cardPictures', NONE)
  const everyones = useSyncExternalStore(listen, () => theirs.get(SITE)), shared = useSyncExternalStore(listen, () => (campaign ? theirs.get(campaign) : undefined))
  const from = !mine && shared?.pics[icon] ? shared : mine || own.pics[icon] ? own : everyones ?? own, src = usePicture(from.pics[icon])
  return { src, credit: src ? from.credit : '', link: src ? webAddress(from.link) : undefined }
}

const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter((w) => w && w !== 'the')
/** Which card a picture is of, going by its file's name. The longest name that fits wins, and whole words beat parts of them. */
export function cardInName(file: string, cards: { key: string; title: string }[]): string | undefined {
  const have = words(file.replace(/\.\w+$/, '')), run = have.join('')
  const fits = (whole: boolean) => cards.filter((c) => { const w = words(c.title); return w.length > 0 && (whole ? w.every((x) => have.some((h) => h === x || h === `${x}s` || `${h}s` === x)) : w.join('').length > 3 && run.includes(w.join(''))) })
    .toSorted((a, b) => b.title.length - a.title.length)[0]?.key
  return fits(true) ?? fits(false)
}
