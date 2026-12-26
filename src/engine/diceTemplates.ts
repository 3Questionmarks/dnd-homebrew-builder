import { diceLook, DICE_KINDS, facesOf, type DiceLook, type DieFace } from './diceLook'
import { readLook } from './diceShare'

// How a player's dice look, saved under a name to use again or send to someone else. How fast and how big dice roll, and
// whether they're shown at all, stay as they are: those are about the player's screen, not the dice.

export type TemplateLook = Pick<DiceLook, 'all' | 'own' | 'faces' | 'pips' | 'crit' | 'fumble'>
export interface DiceTemplate {
  id: string
  name: string
  /** when it was last changed: the later one wins when two computers changed it */
  saved: number
  look: TemplateLook
}

export const lookOf = ({ all, own, faces, pips, crit, fumble }: DiceLook): TemplateLook => ({ all, own, faces, pips, crit, fumble })
export const applyLook = (d: DiceLook, t: DiceTemplate): DiceLook => diceLook({ ...d, ...lookOf(diceLook(t.look)) })

// ---------- as a file ----------

const FORMAT = 'dice-template', VERSION = 1
/** Characters in a picture on a face (they're shrunk to 320 px, so this is plenty) and in a whole file. */
const PICTURE_LIMIT = 600_000
export const DICE_FILE_LIMIT = 12_000_000
const PICTURES = 60

/** Change every face, leaving out those that come back as nothing. */
const eachFace = (faces: DiceLook['faces'], f: (x: DieFace) => DieFace | null): DiceLook['faces'] =>
  Object.fromEntries(DICE_KINDS.flatMap((k) => (faces[k] ? [[k, faces[k]!.flatMap((x) => f(x) ?? [])]] : [])))

/** The template as a file with its pictures in it, as they're shown: what was cropped away isn't sent. `missing`: faces whose picture isn't on this computer. */
export async function diceTemplateFile(t: DiceTemplate, picture: (id: string) => Promise<string | undefined>): Promise<{ text: string; missing: number }> {
  const pictures: Record<string, string> = {}
  let missing = 0
  for (const f of Object.values(t.look.faces).flat()) if (f.img && !pictures[f.img]) { const p = await picture(f.img); if (p) pictures[f.img] = p; else missing++ }
  const faces = eachFace(t.look.faces, ({ from, to, icon, img, number }) => (img && !pictures[img] ? null : { from, to, ...(img ? { img } : { icon }), ...(number !== undefined && { number }) }))
  return { text: JSON.stringify({ format: FORMAT, version: VERSION, name: t.name, look: { ...lookOf(diceLook(t.look)), faces }, pictures }, null, 1), missing }
}

export interface ImportedDice { name: string; look: TemplateLook; /** its pictures, by the ids the look has for them */ pictures: Record<string, string>; /** faces left out */ left: number }
/**
 * Read a template file. Anyone can have written it, so only known settings with sensible values get through.
 * Throws, in words for the player, when it isn't one. `icons`: those a face can have.
 */
export function readDiceTemplate(text: string, icons: readonly string[]): ImportedDice {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error("This isn't a dice template.") }
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (!isObj(raw) || raw.format !== FORMAT || !isObj(raw.look)) throw new Error(isObj(raw) && raw.format === 'rules-template' ? 'This is a rule template. Import it under Settings → General rules.' : "This isn't a dice template.")
  if (typeof raw.version !== 'number' || raw.version > VERSION) throw new Error('This template was saved by a newer version of the app. Refresh the page and try again.')
  const pictures: Record<string, string> = {}, sent = isObj(raw.pictures) ? raw.pictures : {}
  let left = 0
  // the ids are only this file's: the pictures get new ones when they're saved here
  const ids = new Map<string, string>()
  const take = (id: string) => {
    const p = Object.hasOwn(sent, id) ? sent[id] : undefined
    if (ids.has(id)) return ids.get(id)
    if (typeof p !== 'string' || p.length > PICTURE_LIMIT || ids.size >= PICTURES || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z\d+/]+=*$/.test(p)) return undefined
    const as = `p${ids.size}`
    ids.set(id, as); pictures[as] = p
    return as
  }
  const look = readLook(raw.look, true)
  const faces = Object.fromEntries(DICE_KINDS.flatMap((k) => {
    const all = facesOf(k)
    return look.faces[k] ? [[k, look.faces[k]!.flatMap((f) => {
      const img = f.img ? take(f.img) : undefined, ok = f.from <= f.to && all.includes(f.from) && all.includes(f.to) && (f.img ? !!img : icons.includes(f.icon!))
      if (!ok) { left++; return [] }
      return [{ ...f, ...(img && { img }) }]
    })]] : []
  }))
  const name = (typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '') || 'Imported dice'
  return { name, look: { ...lookOf(look), faces }, pictures, left }
}

/** The look with its pictures' ids swapped for the ones they were saved under. A face whose picture has none is left out. */
export const withPictures = (look: TemplateLook, ids: Record<string, string>): TemplateLook =>
  ({ ...look, faces: eachFace(look.faces, (f) => (f.img ? (ids[f.img] ? { ...f, img: ids[f.img] } : null) : f)) })
