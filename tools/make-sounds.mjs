// Mixes the site's sounds (src/sound/files) out of Kenney's recordings. Only needed to change them:
//   npm pack game-sound-effects, unpack it, then: node tools/make-sounds.mjs <its public/sounds folder>
// Needs ffmpeg. What each sound is made of is also what src/sound/credits.ts credits.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const from = process.argv[2], to = join(dirname(fileURLToPath(import.meta.url)), '../src/sound/files')
if (!from) { console.error('Say where the recordings are.'); process.exit(1) }

/** One recording in a mix. `at`: seconds in. `rate`: faster and higher above 1. `cut`: how much of it, in seconds of the mix. */
const put = (file, at = 0, gain = 1, rate = 1, { cut, skip = 0, fadeIn = 0, fadeOut, more } = {}) => ({ file, at, gain, rate, cut, skip, fadeIn, fadeOut, more })
const impact = (name, n) => `impact-sounds/impact${name}_00${n}`

/** Dice hits come four to a file, one every `HIT_EVERY` seconds, as src/sound/dice.ts plays them. */
const HIT_EVERY = 0.3, four = (f) => [0, 1, 2, 3].flatMap((i) => f(i, i * HIT_EVERY))
const knock = (i, at, gain, rate) => put(`casino-audio/die-throw-${i + 1}`, at, gain, rate, { cut: 0.12, fadeOut: 0.04 })
const chip = (i, at, gain, rate) => put(i === 3 ? 'casino-audio/chips-handle-3' : `casino-audio/chip-lay-${i + 1}`, at, gain, rate, { cut: 0.16, fadeOut: 0.06 })

const SOUNDS = {
  'dice-resin': { loud: -20, hits: true, mix: four((i, at) => [knock(i, at, 1, 1.25), chip(i, at, 0.3, 0.95)]) },
  'dice-wood': { loud: -20, hits: true, mix: four((i, at) => [put(impact('Wood_light', i), at, 1, 1.35, { cut: 0.2, fadeOut: 0.06 }), knock(i, at, 0.5, 0.95)]) },
  'dice-metal': { loud: -20, hits: true, mix: four((i, at) => [knock(i, at, 1, 0.95), put(impact('Metal_light', i), at, 0.45, 1.15, { cut: 0.27, fadeOut: 0.12 })]) },
  'dice-stone': { loud: -20, hits: true, mix: four((i, at) => [chip(i, at, 0.9, 0.62), put(impact('Generic_light', i), at, 0.7, 1)]) },
  'dice-glass': { loud: -20, hits: true, mix: four((i, at) => [put(impact('Glass_light', i), at, 0.8, 1.45), knock(i, at, 0.5, 1.4)]) },
  // for dice that aren't drawn
  'dice-roll': { loud: -20, mix: [put('casino-audio/dice-throw-1')] },

  sparks: { loud: -21, mix: [put('rpg-audio/metalLatch', 0, 0.8, 1.2), ...[0.03, 0.09, 0.14, 0.22, 0.29, 0.4, 0.52, 0.68, 0.87, 1.1].map((at, i) => put(impact('Metal_light', i % 5), at, 0.55 * 0.83 ** i, 1.8 + ((i * 7) % 5) * 0.14)), put('sci-fi-sounds/thrusterFire_004', 0, 0.25, 1.6, { cut: 1.1, fadeOut: 1, more: 'highpass=f=2500' })] },
  confetti: { loud: -21, mix: [put('casino-audio/cards-pack-open-1', 0, 0.8, 1.3, { skip: 0.25 }), put(impact('Punch_medium', 0), 0, 0.45, 1.6), put('casino-audio/cards-pack-take-out-2', 0.08, 0.35, 1.25, { fadeOut: 0.3 }), put('casino-audio/card-fan-1', 0.5, 0.22, 1.5), put('casino-audio/card-fan-2', 0.7, 0.2, 1.4)] },
  shockwave: { loud: -18, mix: [put('sci-fi-sounds/lowFrequency_explosion_001', 0, 1, 1.5), ...[0, 0.16, 0.34].map((at, i) => put(impact('Soft_heavy', i), at, 0.8 - i * 0.2, 1.5)), put('sci-fi-sounds/laserLarge_001', 0, 0.35, 0.55, { fadeOut: 0.7 })] },
  lightning: { loud: -18, mix: [...[0, 0.07, 0.3, 0.38, 0.72].map((at, i) => put(`sci-fi-sounds/laserLarge_00${[4, 3, 0, 4, 3][i]}`, at, [0.9, 0.5, 0.7, 0.5, 0.6][i], 1.5, { cut: 0.3, fadeOut: 0.22, more: 'highpass=f=700' })), put('sci-fi-sounds/explosionCrunch_002', 0, 0.7, 1.1, { fadeOut: 0.6 }), put('sci-fi-sounds/lowFrequency_explosion_000', 0.1, 0.8, 1, { fadeOut: 1.2 })] },
  flames: { loud: -21, mix: [put('sci-fi-sounds/thrusterFire_002', 0, 0.8, 0.9, { cut: 2.4, fadeIn: 0.25, fadeOut: 1, more: 'highpass=f=120' }), ...[0.2, 0.33, 0.61, 0.7, 0.98, 1.2, 1.31, 1.62, 1.9].map((at, i) => put(`casino-audio/chips-handle-${[3, 4][i % 2]}`, at, 0.22 + (i % 3) * 0.08, 0.7 + (i % 4) * 0.12, { cut: 0.09, fadeOut: 0.05 }))] },
  smoke: { loud: -24, mix: [put('sci-fi-sounds/thrusterFire_004', 0, 1, 0.7, { cut: 2.2, fadeIn: 0.35, fadeOut: 1.5, more: 'highpass=f=150,lowpass=f=1100' }), put('rpg-audio/cloth3', 0, 0.3, 0.7)] },
  glow: { loud: -23, mix: [put('sci-fi-sounds/forceField_002', 0, 0.6, 0.9), put('sci-fi-sounds/forceField_002', 0.6, 0.4, 0.9, { fadeOut: 0.6 }), put(impact('Bell_heavy', 0), 0, 0.35, 1.5)] },
  // grows for three quarters of a second
  frost: { loud: -21, mix: [0, 0.09, 0.16, 0.27, 0.35, 0.46, 0.55, 0.64, 0.74].flatMap((at, i) => [put(impact('Glass_light', i % 5), at, 0.35 + (i % 3) * 0.12, 1.9 + ((i * 3) % 5) * 0.17), put(`impact-sounds/footstep_snow_00${i % 5}`, at, 0.35, 1.7, { cut: 0.14, fadeOut: 0.06 })]).concat(put('interface-sounds/glass_004', 0.75, 0.5, 0.8)) },
  // the first lands at 0.4
  stars: { loud: -22, mix: [put('sci-fi-sounds/thrusterFire_004', 0, 0.25, 1.5, { cut: 0.42, fadeIn: 0.36, fadeOut: 0.06, more: 'highpass=f=2000' }), put(impact('Bell_heavy', 0), 0.4, 0.4, 2), ...[[0.4, 1], [0.62, 1.12], [0.8, 1.5], [0.97, 1.26], [1.15, 1.68], [1.3, 1.12], [1.45, 1.5], [1.6, 2]].map(([at, rate], i) => put('interface-sounds/glass_001', at, 0.7 - i * 0.05, rate))] },
  // drawn in 0.7, then pulsing
  runes: { loud: -20, mix: [put('sci-fi-sounds/forceField_003', 0, 0.9, 0.9), put('rpg-audio/creak3', 0.05, 0.12, 0.5), put(impact('Bell_heavy', 1), 0.7, 0.7, 0.75), put('sci-fi-sounds/forceField_001', 0.75, 0.6, 1), put('sci-fi-sounds/forceField_001', 1.35, 0.4, 1, { fadeOut: 0.5 })] },
  // opens over 0.35
  beam: { loud: -21, mix: [...[1, 1.25, 1.5, 2].map((rate, i) => put(impact('Bell_heavy', 0), 0.06 * i + 0.12, 0.6 - i * 0.08, rate)), put('sci-fi-sounds/forceField_002', 0, 0.45, 1.3), put('sci-fi-sounds/forceField_002', 0.5, 0.35, 1.3), put('interface-sounds/glass_004', 0.35, 0.25, 0.7)] },
  bubbles: { loud: -22, mix: [put('sci-fi-sounds/slime_001', 0.1, 1, 0.9, { cut: 2.2, skip: 0.5, fadeIn: 0.4, fadeOut: 0.7 }), ...[0.55, 0.9, 1.4, 1.95].map((at, i) => put('interface-sounds/drop_002', at, 0.35, 0.9 + (i % 3) * 0.25))] },
  cracks: { loud: -18, mix: [put(impact('Mining', 2), 0, 0.9, 1.1), put(impact('Plank_medium', 0), 0, 0.6, 1.2), put(impact('Glass_heavy', 1), 0.02, 0.5, 1.2), ...[0.05, 0.09, 0.13, 0.24, 0.41].map((at, i) => put(impact('Generic_light', i), at, 0.45 - i * 0.05, 1.4 + (i % 3) * 0.25)), put('casino-audio/chip-lay-1', 0.16, 0.3, 0.6)] },

  notice: { loud: -27, mix: [put('interface-sounds/glass_001', 0, 1, 0.75)] },
  ask: { loud: -24, mix: [put('music-jingles/jingles_PIZZI00')] },
  turn: { loud: -22, mix: [put(impact('Bell_heavy', 0), 0, 0.9, 1), put(impact('Bell_heavy', 0), 0.16, 0.7, 1.5)] },
  // a run up to G, then a G major chord (G, B, D, G) from its last note, with bells tuned to match: they ring a major third
  level: { loud: -22, mix: [put('music-jingles/jingles_PIZZI10'), ...[1, 1.26, 1.498, 2].map((rate, i) => put('music-jingles/jingles_PIZZI10', 0.52, 0.55 - i * 0.05, rate, { skip: 0.345 })), put(impact('Bell_heavy', 0), 0.52, 0.45, 1.034), put(impact('Bell_heavy', 0), 0.52, 0.35, 2.068)] },
  coins: { loud: -25, mix: [put('rpg-audio/handleCoins2')] },
}

const RATE = 32000
function mix(list, slots) {
  const args = [], parts = list.map((p, i) => {
    args.push('-i', join(from, `${p.file}.mp3`))
    const long = p.cut ?? (+execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(from, `${p.file}.mp3`)]) - p.skip) / p.rate
    // the cut and fades are after the change of speed
    return `[${i}]aformat=channel_layouts=mono,aresample=${RATE},atrim=start=${p.skip},asetpts=PTS-STARTPTS,asetrate=${Math.round(RATE * p.rate)},aresample=${RATE}${p.cut ? `,atrim=end=${p.cut}` : ''}${p.fadeIn ? `,afade=t=in:d=${p.fadeIn}` : ''},afade=t=out:st=${Math.max(0, long - (p.fadeOut ?? 0.02))}:d=${p.fadeOut ?? 0.02}${p.more ? `,${p.more}` : ''},volume=${p.gain},adelay=${Math.round(p.at * 1000)}[p${i}]`
  })
  const end = slots ? `,apad,atrim=end=${4 * HIT_EVERY}` : ''
  return { args, graph: `${parts.join(';')};${list.map((_, i) => `[p${i}]`).join('')}amix=inputs=${list.length}:normalize=0${end}` }
}
mkdirSync(to, { recursive: true })
for (const [name, { loud, hits, mix: list }] of Object.entries(SOUNDS)) {
  const { args, graph } = mix(list, hits)
  // how loud its loudest moment is, then brought to where it should be, without going over
  const said = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args, '-filter_complex', `${graph},apad=pad_dur=1,ebur128=framelog=verbose[o]`, '-map', '[o]', '-loglevel', 'verbose', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
  const most = Math.max(...[...said.matchAll(/ M:\s*(-?[\d.]+)/g)].map((m) => +m[1]))
  if (!Number.isFinite(most)) throw new Error(`${name}: ${said.slice(-600)}`)
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, '-filter_complex', `${graph},volume=${(loud - most).toFixed(2)}dB,alimiter=limit=0.9:level=false:attack=1:release=40[o]`, '-map', '[o]', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '56k', join(to, `${name}.mp3`)])
  console.log(name, `${(loud - most).toFixed(1)} dB`)
}
