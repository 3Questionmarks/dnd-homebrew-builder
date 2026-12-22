const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789' // none that look alike

/** A password nobody could guess, in groups that are easy to copy by hand. */
export function makePassword(): string {
  let out = ''
  while (out.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && out.length < 16) out += LETTERS[b % LETTERS.length]
  return out.match(/.{4}/g)!.join('-')
}

export const MIN_PASSWORD = 6

const WORDS = ['Goblin', 'Teapot', 'Lantern', 'Badger', 'Pickle', 'Wizard', 'Turnip', 'Anvil', 'Otter', 'Biscuit', 'Kraken', 'Ladder']
const TEMPTING = ['Continue', 'I agree', 'OK', 'Next', 'I understand', 'Yes']
export const CELLS = 9, STEPS = 3

export interface Step { word: string; buttons: { label: string; cell: number }[] }

const shuffled = <T,>(list: readonly T[], random: () => number): T[] => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/** The disclaimer's steps: in each, one word is right and only the text says which. Nothing repeats a place or a word. */
export function makeSteps(random: () => number = Math.random): Step[] {
  const words = shuffled(WORDS, random)
  let last = -1
  return Array.from({ length: STEPS }, (_, i) => {
    const word = words[i]
    const labels = shuffled([word, ...words.slice(STEPS + i * 2, STEPS + i * 2 + 2), ...shuffled(TEMPTING, random).slice(0, 3)], random)
    let cells = shuffled([...Array(CELLS).keys()], random)
    if (cells[labels.indexOf(word)] === last) cells = [...cells.slice(1), cells[0]]
    last = cells[labels.indexOf(word)]
    return { word, buttons: labels.map((label, k) => ({ label, cell: cells[k] })) }
  })
}
