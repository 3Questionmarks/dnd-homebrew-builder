import type { IconName } from './Icon'

// Every icon in Icon.tsx is by one of these people, from game-icons.net under CC BY 3.0, which asks for credit. The
// homepage lists them from here. A new icon needs its line before the site will build.
export const ICON_SITE = 'https://game-icons.net'
export const ICON_LICENCE = { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' }

/** `url`: the artist's own site, where game-icons.net gives one. */
export const ARTISTS = {
  lorc: { name: 'Lorc', url: 'https://lorcblog.blogspot.com' },
  delapouite: { name: 'Delapouite', url: 'https://delapouite.com' },
  skoll: { name: 'Skoll', url: undefined },
}
export type Artist = keyof typeof ARTISTS

/** `page`: the icon's own page is ICON_SITE/1x1/<artist>/<page>.html */
export const ICON_CREDITS: Record<IconName, { by: Artist; title: string; page: string }> = {
  short: { by: 'lorc', title: 'Campfire', page: 'campfire' },
  long: { by: 'delapouite', title: 'Camping tent', page: 'camping-tent' },
  full: { by: 'delapouite', title: 'Bed', page: 'bed' },
  attack: { by: 'lorc', title: 'Crossed swords', page: 'crossed-swords' },
  quests: { by: 'lorc', title: 'Scroll unfurled', page: 'scroll-unfurled' },
  dice: { by: 'delapouite', title: 'Dice 6 faces 5', page: 'dice-six-faces-five' },
  hp: { by: 'skoll', title: 'Hearts', page: 'hearts' },
  speed: { by: 'lorc', title: 'Leather boot', page: 'leather-boot' },
  gift: { by: 'delapouite', title: 'Present', page: 'present' },
  bag: { by: 'lorc', title: 'Swap bag', page: 'swap-bag' },
  effect: { by: 'lorc', title: 'Magic swirl', page: 'magic-swirl' },
  time: { by: 'lorc', title: 'Hourglass', page: 'hourglass' },
  dm: { by: 'lorc', title: 'Crown', page: 'crown' },
  party: { by: 'delapouite', title: 'Three friends', page: 'three-friends' },
}
