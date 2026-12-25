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
  sbed: { name: 'Sbed', url: undefined },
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
  ac: { by: 'sbed', title: 'Shield', page: 'shield' },
  blinded: { by: 'skoll', title: 'Sight disabled', page: 'sight-disabled' },
  charmed: { by: 'lorc', title: 'Charm', page: 'charm' },
  deafened: { by: 'skoll', title: 'Hearing disabled', page: 'hearing-disabled' },
  exhaustion: { by: 'lorc', title: 'Oppression', page: 'oppression' },
  frightened: { by: 'lorc', title: 'Terror', page: 'terror' },
  grappled: { by: 'lorc', title: 'Grab', page: 'grab' },
  incapacitated: { by: 'lorc', title: 'Internal injury', page: 'internal-injury' },
  invisible: { by: 'lorc', title: 'Ghost', page: 'ghost' },
  paralyzed: { by: 'delapouite', title: 'Frozen body', page: 'frozen-body' },
  petrified: { by: 'delapouite', title: 'Stone bust', page: 'stone-bust' },
  poisoned: { by: 'lorc', title: 'Poison bottle', page: 'poison-bottle' },
  prone: { by: 'delapouite', title: 'Half body crawling', page: 'half-body-crawling' },
  restrained: { by: 'lorc', title: 'Manacles', page: 'manacles' },
  stunned: { by: 'lorc', title: 'Star swirl', page: 'star-swirl' },
  unconscious: { by: 'lorc', title: 'Sleepy', page: 'sleepy' },
  bloodied: { by: 'lorc', title: 'Bleeding wound', page: 'bleeding-wound' },
  raging: { by: 'delapouite', title: 'Enrage', page: 'enrage' },
  hasted: { by: 'lorc', title: 'Sprint', page: 'sprint' },
  concentrating: { by: 'lorc', title: 'Meditation', page: 'meditation' },
  dashing: { by: 'lorc', title: 'Run', page: 'run' },
  disengaging: { by: 'delapouite', title: 'Exit door', page: 'exit-door' },
  reckless: { by: 'delapouite', title: 'Charging bull', page: 'charging-bull' },
  stonecunning: { by: 'lorc', title: 'Stone sphere', page: 'stone-sphere' },
  hidden: { by: 'lorc', title: 'Hidden', page: 'hidden' },
  dodging: { by: 'lorc', title: 'Dodging', page: 'dodging' },
  surging: { by: 'lorc', title: 'Rolling energy', page: 'rolling-energy' },
  shift: { by: 'skoll', title: 'Footsteps', page: 'footsteps' },
  blessed: { by: 'lorc', title: 'Prayer', page: 'prayer' },
  inspired: { by: 'lorc', title: 'Lyre', page: 'lyre' },
  helped: { by: 'delapouite', title: 'Shaking hands', page: 'shaking-hands' },
  opening: { by: 'delapouite', title: 'Eye target', page: 'eye-target' },
  distracted: { by: 'delapouite', title: 'Misdirection', page: 'misdirection' },
  stable: { by: 'delapouite', title: 'Heart beats', page: 'heart-beats' },
  feather: { by: 'lorc', title: 'Feather', page: 'feather' },
  backpack: { by: 'delapouite', title: 'Backpack', page: 'backpack' },
  strain: { by: 'delapouite', title: 'Weight lifting down', page: 'weight-lifting-down' },
  anvil: { by: 'lorc', title: 'Anvil', page: 'anvil' },
  stuck: { by: 'delapouite', title: 'Push', page: 'push' },
  norest: { by: 'delapouite', title: 'Night sleep', page: 'night-sleep' },
  hungry: { by: 'delapouite', title: 'Meal', page: 'meal' },
}
