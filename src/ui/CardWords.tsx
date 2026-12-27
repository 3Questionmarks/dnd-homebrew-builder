import { useMemo, useState, type CSSProperties } from 'react'
import { RichText } from './RichText'

// What a card says, a sentence at a time and each word as if it were being read out, with what matters in it coloured.

const TONES: [tone: string, words: RegExp][] = [
  ['bad', /\b(?:you draw no more cards|disadvantage|hostile|enem(?:y|ies)|enmity|curse[sd]?|permanently reduce|reduces?|decreases?d?|penalty|los(?:es?|t)|disappears?|vanish(?:es)?|disintegrates?|destroyed|imprisoned|entombed|trapped|torments?|slay|grudge|incapacitated|unconscious)\b/gi],
  ['good', /\b(?:advantage|expertise|proficiency|increases?|you (?:also )?(?:gain|regain|learn)|temporary hit points|heroic inspiration|resistance|truthful answer|serves you loyally|(?:common|uncommon|rare or rarer) magic \w+|magic items?|additional cards?)\b/gi],
  ['amount', /(?<![\w.,])(?:[+−]?\d+d\d+(?: [+−] \d+)?|[+−]\d+|\d[\d,]*(?=(?:-foot| (?:GP|feet|minutes?|hours?|days?|weeks?|years?))\b)|(?<=\b(?:by|of|gain|DC) )\d+)(?:-foot)?(?: (?:GP|feet|minutes?|hours?|days?|weeks?|years?))?(?!\w)|\b(?:wish|one year|twenty-five|fifty|four gems|daily at dawn|until (?:you die|the next dawn|you finish a long rest))\b/gi],
]
interface Bit { text: string; tone?: string }
/** One sentence as words, each with the colour of what it's part of. A keyword in tags stays whole. */
export function wordsOf(sentence: string): Bit[] {
  const plain = sentence.replace(/\[(\w+)(?:=[^\]]+)?\]([\s\S]*?)\[\/\1\]/g, (all) => all.replace(/\[[^\]]*\]/g, (t) => '\u0000'.repeat(t.length)))
  // read as if the tags weren't there, but keep where everything was
  const at: number[] = [], bare = [...plain].filter((c, i) => c !== '\u0000' && at.push(i)).join(''), tone: (string | undefined)[] = []
  for (const [t, re] of TONES) for (const m of bare.matchAll(re)) if (!tone.slice(m.index, m.index + m[0].length).some(Boolean)) for (let i = m.index; i < m.index + m[0].length; i++) tone[i] = t
  const toneAt = new Map(at.map((where, i) => [where, tone[i]]))
  return [...sentence.matchAll(/(?:\[(\w+)(?:=[^\]]+)?\][\s\S]*?\[\/\1\]|\S)+/g)].map((m) => {
    let t: string | undefined
    for (let i = m.index; i < m.index + m[0].length && !t; i++) t = toneAt.get(i)
    return { text: m[0], tone: t }
  })
}
export const sentencesOf = (text: string) => text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean)

/** Between one word and the next, and one sentence and the next, in milliseconds. */
const WORD = 42, SENTENCE = 260
/** `still`: all of it at once. `after`: comes once it's all there. Pressing it skips to the end. */
export function CardWords({ text, still, after }: { text: string; still?: boolean; after?: React.ReactNode }) {
  const [skip, setSkip] = useState(false)
  const lines = useMemo(() => {
    let t = 0
    return sentencesOf(text).map((s) => { const words = wordsOf(s).map((w) => ({ ...w, at: (t += WORD) })); t += SENTENCE; return words })
  }, [text])
  const end = (lines.at(-1)?.at(-1)?.at ?? 0) + SENTENCE
  return <div className={`dk-words ${still || skip ? 'still' : ''}`} onClick={() => setSkip(true)}>
    {lines.map((words, i) => <p key={i}>{words.map((w, j) => <span key={j} className={`dk-word ${w.tone ?? ''}`} style={{ '--at': `${w.at}ms` } as CSSProperties}><RichText text={w.text} />{j < words.length - 1 && ' '}</span>)}</p>)}
    {after && <div className="dk-after" style={{ '--at': `${end}ms` } as CSSProperties}>{after}</div>}
  </div>
}
