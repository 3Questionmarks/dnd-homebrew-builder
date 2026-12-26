import type { SoundName } from './index'

// Who recorded the site's sounds. They're all in the public domain (CC0), which asks for no credit, but people should
// know who made them. What each sound is mixed from is in tools/make-sounds.mjs.
export const SOUND_LICENCE = { name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' }
export const SOUND_MAKER = { name: 'Kenney', url: 'https://kenney.nl' }

const PACKS = {
  casino: { name: 'Casino Audio', page: 'casino-audio' },
  impact: { name: 'Impact Sounds', page: 'impact-sounds' },
  rpg: { name: 'RPG Audio', page: 'rpg-audio' },
  scifi: { name: 'Sci-fi Sounds', page: 'sci-fi-sounds' },
  interface: { name: 'Interface Sounds', page: 'interface-sounds' },
  jingles: { name: 'Music Jingles', page: 'music-jingles' },
  // real thunder, sparking and ice, which Kenney has none of. The collection they came in doesn't say who recorded which
  open: { name: 'OpenGameArt', url: 'https://opengameart.org' },
}
export type Pack = keyof typeof PACKS
export const packOf = (p: Pack) => { const k = PACKS[p]; return { name: k.name, url: 'url' in k ? k.url : `${SOUND_MAKER.url}/assets/${k.page}` } }

/** Each file in files/: what it's for, and the packs it's made from. A new sound needs its line before the site will build. */
export const SOUND_CREDITS: Record<SoundName, { title: string; from: Pack[] }> = {
  'dice-resin': { title: 'Resin dice', from: ['casino'] },
  'dice-wood': { title: 'Wooden dice', from: ['impact', 'casino'] },
  'dice-metal': { title: 'Metal dice', from: ['casino', 'impact'] },
  'dice-stone': { title: 'Stone dice', from: ['casino', 'impact'] },
  'dice-glass': { title: 'Gem and glass dice', from: ['impact', 'casino'] },
  'dice-roll': { title: 'Dice off screen', from: ['casino'] },
  sparks: { title: 'Sparks', from: ['rpg', 'impact', 'scifi'] },
  confetti: { title: 'Confetti', from: ['casino', 'impact'] },
  shockwave: { title: 'Shockwave', from: ['scifi', 'impact'] },
  lightning: { title: 'Lightning', from: ['open', 'scifi'] },
  flames: { title: 'Flames', from: ['scifi', 'casino'] },
  smoke: { title: 'Smoke', from: ['scifi', 'rpg'] },
  glow: { title: 'Glow', from: ['scifi', 'impact'] },
  frost: { title: 'Frost', from: ['open', 'interface'] },
  stars: { title: 'Falling stars', from: ['interface', 'impact', 'scifi'] },
  runes: { title: 'Runes', from: ['scifi', 'impact', 'rpg'] },
  beam: { title: 'Light beam', from: ['impact', 'scifi', 'interface'] },
  bubbles: { title: 'Bubbles', from: ['scifi', 'interface'] },
  cracks: { title: 'Cracks', from: ['impact', 'casino'] },
  notice: { title: 'Notifications', from: ['interface'] },
  ask: { title: 'Waiting for your answer', from: ['jingles'] },
  turn: { title: 'Your turn', from: ['impact'] },
  level: { title: 'Levelling up', from: ['jingles', 'impact'] },
  coins: { title: 'Buying and selling', from: ['rpg'] },
}
