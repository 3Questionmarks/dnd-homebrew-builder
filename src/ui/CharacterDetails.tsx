import { useState } from 'react'
import type { TabProps } from './common'
import { Section } from './access'
import { RichText } from './RichText'
import { appendLine, plainText, RichEditor } from './RichEditor'

type Field = { id: string; label: string; placeholder?: string }

const PHYSICAL: Field[] = [
  { id: 'age', label: 'Age' }, { id: 'height', label: 'Height' }, { id: 'weight', label: 'Weight' },
  { id: 'hair', label: 'Hair' }, { id: 'eyes', label: 'Eyes' }, { id: 'skin', label: 'Skin' }, { id: 'gender', label: 'Gender' },
]
const PERSONAL: (Field & { table: 'traits' | 'ideals' | 'bonds' | 'flaws' })[] = [
  { id: 'personality', label: 'Personality traits', table: 'traits', placeholder: 'I quote old proverbs for every occasion. I am slow to trust strangers.' },
  { id: 'ideals', label: 'Ideals', table: 'ideals', placeholder: 'Charity. I always try to help those in need, whatever it costs me.' },
  { id: 'bonds', label: 'Bonds', table: 'bonds', placeholder: 'I owe my life to the priest who took me in when I was orphaned.' },
  { id: 'flaws', label: 'Flaws', table: 'flaws', placeholder: 'I can never resist a gamble, even when the odds are terrible.' },
]
const NOTES: Field[] = [
  { id: 'organizations', label: 'Organizations', placeholder: 'Guilds, temples, orders, factions…' },
  { id: 'allies', label: 'Allies', placeholder: 'Friends, mentors, contacts…' },
  { id: 'enemies', label: 'Enemies', placeholder: 'Rivals, villains, people you wronged…' },
  { id: 'backstory', label: 'Backstory', placeholder: 'Where you came from and what set you on this path…' },
  { id: 'other', label: 'Other', placeholder: 'Anything else worth remembering' },
]

/** Alignment, physical and personal characteristics, and notes. Shown on the Background page. */
export function CharacterDetails({ char, update, reg, comp, sheet = false }: TabProps & { sheet?: boolean }) {
  const d = char.details ?? {}
  const set = (id: string, v: string) => update((c) => ({ ...c, details: { ...(c.details ?? {}), [id]: v } }))
  const species = char.speciesId ? reg.species[char.speciesId] : undefined
  const bg = char.backgroundId ? reg.backgrounds[char.backgroundId] : undefined
  const alignment = reg.rules.alignments?.find((a) => a.name === d.alignment)
  const lifestyle = reg.rules.lifestyles?.find((l) => l.name === d.lifestyle)

  // trait ideas: the background's own table if it has one, otherwise the PHB's alignment-based table
  const alignParts = (d.alignment ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const byAlign = [...new Set(alignParts)].flatMap((p) => reg.rules.personalityByAlignment?.[p] ?? [])
  const suggestions = (table: 'traits' | 'ideals' | 'bonds' | 'flaws') => {
    const fromBg = bg?.personality?.[table]
    if (fromBg?.length) return { list: fromBg, from: bg!.name }
    if (table === 'traits' && byAlign.length) return { list: byAlign, from: `${d.alignment} alignment` }
    return null
  }
  const placeholderFor = (id: string) => {
    const k = id === 'height' ? 'Height' : id === 'weight' ? 'Weight' : id === 'age' ? 'Lifespan' : null
    const rawV = k && species?.details?.[k]
    const v = rawV && (k === 'Height' ? comp.units.sizeText(rawV) : comp.units.text(rawV))
    return v ? (id === 'age' ? `${species!.name} lifespan: ${v}` : `${species!.name}: ${v}`) : undefined
  }

  return (
    <>
      <section className="card">
        <h2>Character details</h2>
        <Section id="about"><div className="detail-fields three">
          <label>Alignment
            <select value={d.alignment ?? ''} onChange={(e) => set('alignment', e.target.value)}>
              <option value="">Not chosen</option>
              {reg.rules.alignments?.map((a) => <option key={a.name} value={a.name}>{a.name}{a.abbr ? ` (${a.abbr})` : ''}</option>)}
            </select>
            {alignment?.description && (sheet ? <details className="cd-more"><summary aria-label={`What ${alignment.name} means`} /><small className="muted">{alignment.description}</small></details> : <small className="muted">{alignment.description}</small>)}
          </label>
          <label>Faith
            <input value={d.faith ?? ''} placeholder="A deity, pantheon, philosophy or none" onChange={(e) => set('faith', e.target.value)} />
          </label>
          <label>Lifestyle
            <select value={d.lifestyle ?? ''} onChange={(e) => set('lifestyle', e.target.value)}>
              <option value="">Not chosen</option>
              {reg.rules.lifestyles?.map((l) => <option key={l.name} value={l.name}>{l.name}{l.cost ? ` (${l.cost})` : ''}</option>)}
            </select>
            {lifestyle?.description && (sheet ? <details className="cd-more"><summary aria-label="About this lifestyle" /><small className="muted">{lifestyle.description}</small></details> : <small className="muted">{lifestyle.description}</small>)}
          </label>
        </div></Section>
      </section>

      <section className="card">
        <h2>Physical characteristics</h2>
        <Section id="about"><div className="detail-fields four">
          {PHYSICAL.map((f) => (
            <label key={f.id}>{f.label}
              <input value={d[f.id] ?? ''} placeholder={placeholderFor(f.id)} onChange={(e) => set(f.id, e.target.value)} />
            </label>
          ))}
        </div></Section>
      </section>

      <section className="card">
        <h2>Personal characteristics</h2>
        <div className="detail-fields two">
          {PERSONAL.map((f) => (
            <PersonalField key={f.id} id={f.id} label={f.label} placeholder={f.placeholder} value={d[f.id] ?? ''} onChange={(v) => set(f.id, v)}
              suggestions={sheet ? null : suggestions(f.table)} />
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Notes</h2>
        <div className="detail-fields two">
          {NOTES.map((f) => (
            <div key={f.id} className={`rich-field ${f.id === 'backstory' ? 'span2' : ''}`}><span className="field-label">{f.label}</span>
              <Section id={f.id}><RichEditor value={d[f.id] ?? ''} placeholder={f.placeholder} minRows={f.id === 'backstory' ? 8 : 3} onChange={(v) => set(f.id, v)} /></Section>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}

function PersonalField({ id, label, value, onChange, suggestions, placeholder }: {
  id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string
  suggestions: { list: string[]; from: string } | null
}) {
  const [rolled, setRolled] = useState<string | null>(null)
  const add = (s: string) => onChange(appendLine(value, s))
  return (
    <div className="personal-field">
      <div className="rich-field"><span className="field-label">{label}</span>
        <Section id={id}><RichEditor value={value} placeholder={placeholder} minRows={3} onChange={onChange} /></Section>
      </div>
      {suggestions && (
        <div className="suggest">
          <div className="row tight">
            <span className="muted small">Ideas from {suggestions.from}:</span>
            <button className="small-btn" onClick={() => {
              const i = Math.floor(Math.random() * suggestions.list.length)
              setRolled(`d${suggestions.list.length} → ${i + 1}: ${suggestions.list[i]}`)
              add(suggestions.list[i])
            }}>Roll d{suggestions.list.length}</button>
            {rolled && <span className="muted small">{rolled}</span>}
          </div>
          <div className="opt-chips">
            {suggestions.list.map((s, i) => (
              <button key={i} className={`opt-chip ${plainText(value).includes(s) ? 'on' : ''}`} title="Add to the box above" onClick={() => add(s)}>
                <span className="muted">{i + 1}.</span> <RichText text={s} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
