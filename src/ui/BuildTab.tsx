import type { ResolvedChoice } from '../engine/compute'
import type { Character } from '../engine/types'
import { roll, signed } from '../engine/dice'
import type { TabProps } from './common'

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8]

export function BuildTab({ char, update, reg, comp }: TabProps) {
  const cls = char.classId ? reg.classes[char.classId] : undefined
  const subclasses = Object.values(reg.subclasses).filter((s) => s.class === char.classId)
  const subLevel = cls?.subclassLevel ?? 3
  const set = <K extends keyof Character>(k: K, v: Character[K]) => update((c) => ({ ...c, [k]: v }))

  const bySource = new Map<string, ResolvedChoice[]>()
  for (const ch of comp.choices) {
    const list = bySource.get(ch.source) ?? []
    list.push(ch)
    bySource.set(ch.source, list)
  }
  const open = comp.choices.reduce((n, c) => n + Math.max(0, (c.choice.choose ?? 1) - c.selected.length), 0)

  return (
    <div className="build">
      <section className="card">
        <h2>Basics</h2>
        <div className="grid2">
          <label>Name<input value={char.name} onChange={(e) => set('name', e.target.value)} /></label>
          <label>Level
            <input type="number" min={1} max={reg.rules.maxLevel} value={char.level}
              onChange={(e) => set('level', Math.max(1, Math.min(reg.rules.maxLevel, +e.target.value || 1)))} />
          </label>
          <Picker label="Class" value={char.classId} items={reg.classes}
            onChange={(v) => update((c) => ({ ...c, classId: v, subclassId: undefined }))} />
          <Picker label={cls?.subclassLabel ?? 'Subclass'} value={char.subclassId}
            items={Object.fromEntries(subclasses.map((s) => [s.id, s]))}
            disabled={!cls || char.level < subLevel}
            hint={cls && char.level < subLevel ? `Available at level ${subLevel}` : undefined}
            onChange={(v) => set('subclassId', v)} />
          <Picker label="Species" value={char.speciesId} items={reg.species} onChange={(v) => set('speciesId', v)} />
          <Picker label="Background" value={char.backgroundId} items={reg.backgrounds} onChange={(v) => set('backgroundId', v)} />
        </div>
      </section>

      <section className="card">
        <h2>Ability scores</h2>
        <p className="muted">Enter base scores. Bonuses from your background, feats and items are added automatically.</p>
        <div className="abilities-edit">
          {reg.rules.abilities.map((a) => (
            <div key={a.id} className="ability-edit">
              <span className="abbr">{a.abbr}</span>
              <input type="number" value={char.baseScores[a.id] ?? 10}
                onChange={(e) => update((c) => ({ ...c, baseScores: { ...c.baseScores, [a.id]: +e.target.value } }))} />
              <span className="final">{comp.stat(`score.${a.id}`)} <small>({signed(comp.stat(a.id))})</small></span>
            </div>
          ))}
        </div>
        <div className="row">
          <button onClick={() => update((c) => ({
            ...c, baseScores: Object.fromEntries(reg.rules.abilities.map((a, i) => [a.id, STANDARD_ARRAY[i] ?? 10])),
          }))}>Standard array</button>
          <button onClick={() => update((c) => ({
            ...c, baseScores: Object.fromEntries(reg.rules.abilities.map((a) => [a.id, roll('4d6kh3').total])),
          }))}>Roll 4d6 drop lowest</button>
        </div>
      </section>

      <section className="card">
        <h2>Choices {open > 0 ? <span className="badge">{open} open</span> : comp.choices.length > 0 && <span className="ok">all made</span>}</h2>
        {comp.choices.length === 0 && <p className="muted">Pick a class, species and background to see their choices.</p>}
        {[...bySource.entries()].map(([source, list]) => (
          <div key={source} className="choice-group">
            <h3>{source}</h3>
            {list.map((ch) => <ChoiceEditor key={ch.key} ch={ch} update={update} />)}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Features gained</h2>
        <FeatureList comp={comp} />
      </section>
    </div>
  )
}

function Picker({ label, value, items, onChange, disabled, hint }: {
  label: string
  value?: string
  items: Record<string, { id: string; name: string; description?: string }>
  onChange: (v: string | undefined) => void
  disabled?: boolean
  hint?: string
}) {
  const cur = value ? items[value] : undefined
  return (
    <label>
      {label}
      <select value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">— choose —</option>
        {Object.values(items).sort((a, b) => a.name.localeCompare(b.name)).map((it) => (
          <option key={it.id} value={it.id}>{it.name}</option>
        ))}
      </select>
      {hint ? <small className="muted">{hint}</small> : cur?.description && <small className="muted">{cur.description}</small>}
    </label>
  )
}

function ChoiceEditor({ ch, update }: { ch: ResolvedChoice; update: TabProps['update'] }) {
  const n = ch.choice.choose ?? 1
  const setSel = (sel: string[]) =>
    update((c) => {
      const choices = Object.fromEntries(Object.entries(c.choices).filter(([k]) => !k.startsWith(`${ch.key}/`)))
      choices[ch.key] = sel
      return { ...c, choices }
    })
  const label = `${ch.feature}${ch.choice.name && ch.choice.name !== ch.feature ? ` — ${ch.choice.name}` : ''}`
  const missing = n - ch.selected.length

  if (n === 1 || ch.choice.allowDuplicates) {
    return (
      <div className={`choice ${missing > 0 ? 'open' : ''}`}>
        <div className="choice-label">{label}</div>
        <div className="row wrap">
          {Array.from({ length: n }, (_, i) => (
            <select key={i} value={ch.selected[i] ?? ''} onChange={(e) => {
              const sel = [...ch.selected]
              sel[i] = e.target.value
              setSel(sel.filter(Boolean))
            }}>
              <option value="">— choose —</option>
              {ch.options.map((o) => (
                <option key={o.id} value={o.id}
                  disabled={!ch.choice.allowDuplicates && ch.selected.includes(o.id!) && ch.selected[i] !== o.id}>{o.name}</option>
              ))}
            </select>
          ))}
        </div>
        {ch.selected.map((id) => ch.options.find((o) => o.id === id)?.description).filter(Boolean).map((d, i) => (
          <small key={i} className="muted block">{d}</small>
        ))}
      </div>
    )
  }
  return (
    <div className={`choice ${missing > 0 ? 'open' : ''}`}>
      <div className="choice-label">{label} <small className="muted">({ch.selected.length}/{n})</small></div>
      <div className="checks">
        {ch.options.map((o) => {
          const on = ch.selected.includes(o.id!)
          return (
            <label key={o.id} className={`check ${on ? 'on' : ''}`} title={o.description}>
              <input type="checkbox" checked={on} disabled={!on && ch.selected.length >= n}
                onChange={() => setSel(on ? ch.selected.filter((s) => s !== o.id) : [...ch.selected, o.id!])} />
              {o.name}
            </label>
          )
        })}
      </div>
    </div>
  )
}

export function FeatureList({ comp }: { comp: TabProps['comp'] }) {
  if (comp.features.length === 0) return <p className="muted">None yet.</p>
  return (
    <div className="features">
      {comp.features.map((f) => (
        <details key={f.key} className="feature">
          <summary>
            <span>{f.feature.name}</span>
            <small className="muted">{f.source}{f.feature.level ? ` · Lv ${f.feature.level}` : ''}</small>
          </summary>
          {f.feature.description && <p>{comp.interp(f.feature.description)}</p>}
        </details>
      ))}
    </div>
  )
}
