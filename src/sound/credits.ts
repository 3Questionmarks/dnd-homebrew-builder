import type { SoundName } from './index'

// Who made the recordings the site's sounds are mixed from. Most are in the public domain (CC0), which asks for no
// credit, but people should know who made them. What each sound is mixed from is in tools/make-sounds.mjs.
export const LICENCES = {
  cc0: { name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  by: { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' },
}
export const SOUND_MAKER = { name: 'Kenney', url: 'https://kenney.nl' }

interface Source { name: string; by: string; url: string; licence?: keyof typeof LICENCES }
const kenney = (name: string, page: string): Source => ({ name, by: 'Kenney', url: `${SOUND_MAKER.url}/assets/${page}` })
const open = (name: string, by: string, page: string, licence?: Source['licence']): Source => ({ name, by, url: `https://opengameart.org/${page}`, licence })
const freesound = (name: string, by: string, id: number): Source => ({ name, by, url: `https://freesound.org/s/${id}/` })

/** CC0 unless it says otherwise. Check a new one's own page: collections get this wrong. */
export const SOURCES = {
  casino: kenney('Casino Audio', 'casino-audio'),
  impact: kenney('Impact Sounds', 'impact-sounds'),
  rpg: kenney('RPG Audio', 'rpg-audio'),
  scifi: kenney('Sci-fi Sounds', 'sci-fi-sounds'),
  interface: kenney('Interface Sounds', 'interface-sounds'),
  jingles: kenney('Music Jingles', 'music-jingles'),
  thunder: open('100 CC0 SFX #2', 'rubberduck', 'content/100-cc0-sfx-2'),
  water: open('40 CC0 water / splash / slime SFX', 'rubberduck', 'content/40-cc0-water-splash-slime-sfx'),
  slam: open('100 CC0 SFX', 'rubberduck', 'content/100-cc0-sfx'),
  firework: freesound('Firework', 'kingsrow', 349797),
  match: freesound('Match', 'miekyj', 326463),
  fire: open('Fire Crackling', 'AntumDeluge', 'content/fire-crackling'),
  pop: open('Pop sounds', 'EZduzziteh', 'content/pop-sounds-0', 'by'),
  leaves: open('20 Rustles (dry leaves)', 'qubodup', 'content/20-rustles-dry-leaves'),
  applause: open('Applause in a large hall or church', 'eXpl0it3r', 'content/applause-in-a-large-hall-or-church'),
  steam: open('Steam release sounds', 'bart', 'content/steam-release-sounds'),
  twigs: open('Fantasy Sound Effects (Tinysized SFX)', 'Vehicle', 'content/fantasy-sound-effects-tinysized-sfx'),
  ice: open('150 Combat Sound Effects', 'several people, put together by untamedpixels', 'node/195932'),
} satisfies Record<string, Source>
export type SourceId = keyof typeof SOURCES
export const sourceOf = (id: SourceId): Source => SOURCES[id]

/** Each file in files/: what it's for, and the recordings it's made from. A new sound needs its line before the site will build. */
export const SOUND_CREDITS: Record<SoundName, { title: string; from: SourceId[] }> = {
  'dice-resin': { title: 'Resin dice', from: ['casino'] },
  'dice-wood': { title: 'Wooden dice', from: ['impact', 'casino'] },
  'dice-metal': { title: 'Metal dice', from: ['casino', 'impact'] },
  'dice-stone': { title: 'Stone dice', from: ['casino', 'impact'] },
  'dice-glass': { title: 'Gem and glass dice', from: ['impact', 'casino'] },
  'dice-roll': { title: 'Dice off screen', from: ['casino'] },
  sparks: { title: 'Sparks', from: ['rpg', 'impact', 'scifi'] },
  confetti: { title: 'Confetti', from: ['pop', 'leaves', 'applause'] },
  shockwave: { title: 'Shockwave', from: ['scifi', 'impact'] },
  lightning: { title: 'Lightning', from: ['thunder', 'firework'] },
  flames: { title: 'Flames', from: ['fire', 'match', 'scifi'] },
  smoke: { title: 'Smoke', from: ['steam'] },
  glow: { title: 'Glow', from: ['scifi', 'impact'] },
  frost: { title: 'Frost', from: ['ice'] },
  stars: { title: 'Falling stars', from: ['interface', 'impact', 'scifi'] },
  runes: { title: 'Runes', from: ['scifi', 'impact', 'rpg'] },
  beam: { title: 'Light beam', from: ['impact', 'scifi', 'interface'] },
  bubbles: { title: 'Bubbles', from: ['water'] },
  cracks: { title: 'Cracks', from: ['slam', 'impact', 'twigs', 'ice'] },
  'card-shuffle': { title: 'Shuffling a deck', from: ['casino'] },
  'card-draw': { title: 'Drawing a card', from: ['casino'] },
  'card-flip': { title: 'Turning a card over', from: ['casino'] },
  notice: { title: 'Notifications', from: ['interface'] },
  ask: { title: 'Waiting for your answer', from: ['jingles'] },
  turn: { title: 'Your turn', from: ['impact'] },
  level: { title: 'Levelling up', from: ['jingles', 'impact'] },
  coins: { title: 'Buying and selling', from: ['rpg'] },
}
