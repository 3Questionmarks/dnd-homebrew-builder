// Which parts of an item's description are something it's used for. [use=Animate Shield]…[/use] around a part names it;
// the loader takes the marks out and keeps the parts in `uses`, so everything else reads a plain description.
import type { ForcedSave, ItemDef, ItemPower } from './types'

const MARK = /\[use=([^\]]+)\]([\s\S]*?)\[\/use\]/g
/** Marked parts can start in the middle of a sentence. */
const asSentence = (t: string) => t.trim().replace(/^[a-z]/, (c) => c.toUpperCase())

export function readMarks<T extends Pick<ItemDef, 'description' | 'uses'>>(it: T): T {
  if (!it.description?.includes('[use=')) return it
  const uses: Record<string, string> = {}
  for (const [, name, text] of it.description.matchAll(MARK)) { const n = name.trim(); uses[n] = [uses[n], asSentence(text)].filter(Boolean).join('\n\n') }
  return { ...it, description: it.description.replace(MARK, '$2'), uses }
}

/** What using it takes, going by the words. */
export function guessPower(name: string, text: string): ItemPower {
  const plain = text.replace(/\[\/?\w[^\]]*\]/g, ''), charges = plain.match(/expend(?:ing)? (?:up to )?(\d+)(?: to (\d+))?(?: of [^.]*?)? charges?\b/i)
  const first = plain.match(/\b(Bonus Action|Reaction|(?:Magic|Utilize|Attack|Search|Study) action|as an action)\b/i)?.[1].toLowerCase()
  const until = plain.match(/can't (?:be used|use|do)[^.]*?(?:until[^.]*?(dawn|Short or Long Rest|Short Rest|Long Rest))/i)?.[1].toLowerCase()
  // a save for others, not one of yours
  const dc = plain.match(/(?<!\b[Yy]ou (?:must )?(?:make|succeed on) a )DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/)
  const forces: ForcedSave | undefined = dc ? { ability: dc[2].slice(0, 3).toLowerCase(), dc: +dc[1], ...(/half (?:as much|the|that) damage/i.test(plain) ? { saved: 'half' as const } : {}) } : undefined
  return {
    name, ...(forces ? { forces } : {}), action: !first ? 'other' : first === 'bonus action' ? 'bonus' : first === 'reaction' ? 'reaction' : 'action',
    ...(charges ? { charges: charges[2] ? `${charges[1]}-${charges[2]}` : +charges[1] } : until ? { uses: 1, per: until === 'dawn' ? 'dawn' as const : until.startsWith('short') ? 'short' as const : 'long' as const } : {}),
  }
}

/** A homebrew file with the part from `a` to `b` marked. A description can't start with "[" on its own line's end in YAML, so one that would moves to a block. */
export function markUse(text: string, a: number, b: number, name: string): string {
  while (a < b && /\s/.test(text[a])) a++
  while (b > a && /\s/.test(text[b - 1])) b--
  const line = text.slice(text.lastIndexOf('\n', a - 1) + 1, a), marked = `[use=${name.trim()}]${text.slice(a, b)}[/use]`
  const key = line.match(/^(\s*(?:- )?)description: *$/)
  return text.slice(0, key ? a - line.length + line.trimEnd().length : a) + (key ? ` |-\n${' '.repeat(key[1].length + 2)}${marked}` : marked) + text.slice(b)
}
