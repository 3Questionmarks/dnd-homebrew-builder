// What a piece of homebrew needs: what's worked out from what it uses (dashed), and what's added by hand.
import type { HomebrewEntry } from '../../engine/homebrew'
import type { Registry } from '../../engine/types'
import { kindName } from '../homebrewKinds'
import { Chips, Field } from './parts'

export function NeedsField({ auto, needs, needsBooks = [], entries, self, reg, onChange }: {
  auto: { homebrew: string[]; books: string[] }
  needs: string[]
  needsBooks?: string[]
  entries: HomebrewEntry[]
  /** its own key, which it can't need */
  self: string
  reg: Registry
  onChange: (needs: string[], needsBooks: string[]) => void
}) {
  const hb = entries.filter((e) => e.key !== self && (e.kind !== 'rules' || e.key.startsWith('rules:effect-')) && !e.key.includes(':patch-')).sort((a, b) => a.name.localeCompare(b.name))
  return <Field label="Needs" wide><div className="brew-row brew-needs">
    {auto.homebrew.map((k) => <span key={k} className="chip auto" title="It uses this">{entries.find((e) => e.key === k)?.name ?? k}</span>)}
    {auto.books.map((b) => <span key={b} className="chip auto" title="It uses this">{b}</span>)}
    <Chips label="Needs" value={[...needs, ...needsBooks.map((b) => `book:${b}`)]} options={[...needs.map((k): [string, string] => [k, hb.find((e) => e.key === k)?.name ?? k]), ...needsBooks.map((b): [string, string] => [`book:${b}`, b])]}
      onChange={(v) => onChange(v.filter((k) => !k.startsWith('book:')), v.filter((k) => k.startsWith('book:')).map((k) => k.slice(5)))} />
    <select aria-label="Add something it needs" value="" onChange={(e) => { const v = e.target.value; if (v.startsWith('book:')) onChange(needs, [...needsBooks, v.slice(5)]); else if (v) onChange([...needs, v], needsBooks) }}><option value="">Add…</option>
      <optgroup label="Books">{(reg.rules.books ?? []).filter((b) => !b.required && b.name !== 'Homebrew' && !auto.books.includes(b.name) && !needsBooks.includes(b.name)).map((b) => <option key={b.name} value={`book:${b.name}`}>{b.name}</option>)}</optgroup>
      {hb.length > 0 && <optgroup label="Homebrew">{hb.filter((e) => !needs.includes(e.key) && !auto.homebrew.includes(e.key)).map((e) => <option key={e.key} value={e.key}>{e.name} ({kindName(e)})</option>)}</optgroup>}</select></div></Field>
}
