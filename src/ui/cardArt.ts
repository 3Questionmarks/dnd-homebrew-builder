import { NO_CARDS, type CardPictures } from '../online/engine'
import { useStored } from '../state'
import { usePicture } from './usePicture'

// Pictures for the faces of cards. A card has its icon on a plain frame, unless the player has added a picture of their
// own for it. Only they see it, as with their other display settings.

/** What the back of the cards is called among their pictures. */
export const BACK = 'back'

/** The player's picture for a card's `icon`. `always`: even when they're switched off. */
export function useCardArt(icon: string, always?: boolean): string | undefined {
  const [own] = useStored<CardPictures>('cardPictures', NO_CARDS)
  return usePicture(own.off && !always ? undefined : own.pics[icon])
}

const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter((w) => w && w !== 'the')
/** Which card a picture is of, going by its file's name. The longest name that fits wins, and whole words beat parts of them. */
export function cardInName(file: string, cards: { key: string; title: string }[]): string | undefined {
  const have = words(file.replace(/\.\w+$/, '')), run = have.join('')
  const fits = (whole: boolean) => cards.filter((c) => { const w = words(c.title); return w.length > 0 && (whole ? w.every((x) => have.some((h) => h === x || h === `${x}s` || `${h}s` === x)) : w.join('').length > 3 && run.includes(w.join(''))) })
    .toSorted((a, b) => b.title.length - a.title.length)[0]?.key
  return fits(true) ?? fits(false)
}
