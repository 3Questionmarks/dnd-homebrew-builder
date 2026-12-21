import type React from 'react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { critDice, d20, signed } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import { profName } from '../engine/describe'
import { XpBar } from './XpBar'
import { RichText } from './RichText'
import type { Roller } from '../App'
import type { TabProps } from './common'

export function SheetTab({ char, update, reg, comp, roller }: TabProps & { roller: Roller }) {
  const { stat } = comp
  const maxHp = stat('hp')
  const cur = char.hp.current ?? maxHp
  const [amount, setAmount] = useState('')
  const cls = char.classId ? reg.classes[char.classId] : undefined
  const sub = char.subclassId ? reg.subclasses[char.subclassId] : undefined
  const sp = char.speciesId ? reg.species[char.speciesId] : undefined
  const check = (mod: number, label: string) => roller.roll(d20(mod, roller.mode), label)

  const setHp = (current: number, temp = char.hp.temp) =>
    update((c) => ({ ...c, hp: { current: Math.max(0, Math.min(maxHp, current)), temp: Math.max(0, temp) } }))
  const damage = () => {
    let n = parseInt(amount, 10)
    if (!n) return
    const fromTemp = Math.min(char.hp.temp, n)
    n -= fromTemp
    setHp(cur - n, char.hp.temp - fromTemp)
    setAmount('')
  }
  const heal = () => { const n = parseInt(amount, 10); if (n) { setHp(cur + n); setAmount('') } }
  const rest = (kind: 'short' | 'long') => update((c) => {
    const used = { ...c.resourcesUsed }
    for (const r of comp.resources) {
      const resetsOnShort = (r.reset ?? '').toLowerCase().includes('short')
      if (kind === 'long' || resetsOnShort) delete used[r.name]
    }
    return { ...c, resourcesUsed: used, hp: kind === 'long' ? { current: null, temp: 0 } : c.hp }
  })

  return (
    <div className="sheet">
      <section className="card sheet-head">
        <div>
          <h1>{char.name}</h1>
          <div className="muted">
            {[sp?.name, cls ? `${cls.name} ${char.level}` : `Level ${char.level}`, sub?.name].filter(Boolean).join(' · ')}
          </div>
        </div>
        {settingsOf(char, reg).advancement === 'xp' && <div className="sheet-xp"><XpBar xp={settingsOf(char, reg).xp} reg={reg} compact /></div>}
        <div className="row">
          <button onClick={() => rest('short')}>Short rest</button>
          <button onClick={() => rest('long')}>Long rest</button>
        </div>
      </section>

      <section className="stats">
        <Stat label="Armor Class" value={stat('ac')} />
        <Stat label="Initiative" value={signed(stat('initiative'))} onClick={() => check(stat('initiative'), 'Initiative')} />
        <Stat label="Speed" value={comp.units.distance(stat('speed'))} />
        <Stat label="Proficiency" value={signed(stat('prof'))} />
        <Stat label="Passive Perception" value={stat('passive.perception')} />
        <div className="stat hp">
          <div className="label">Hit Points</div>
          <div className="value">{cur}<small> / {maxHp}</small>{char.hp.temp > 0 && <small className="temp"> +{char.hp.temp} temp</small>}</div>
          <div className="row tight">
            <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="#" inputMode="numeric"
              onKeyDown={(e) => e.key === 'Enter' && damage()} />
            <button className="danger" onClick={damage}>Dmg</button>
            <button className="good" onClick={heal}>Heal</button>
            <button onClick={() => { const n = parseInt(amount, 10); if (n) { setHp(cur, Math.max(char.hp.temp, n)); setAmount('') } }}>Temp</button>
          </div>
        </div>
      </section>

      {(comp.warnings.length > 0 || comp.errors.length > 0) && (
        <section className="card warn">
          {comp.warnings.map((w) => <div key={w}>⚠ {w}</div>)}
          {comp.errors.map((w) => <div key={w} className="err">Formula error: {w}</div>)}
        </section>
      )}

      <div className="sheet-cols">
        <div className="col">
          <section className="card">
            <h2>Abilities</h2>
            <div className="abilities">
              {reg.rules.abilities.map((a) => (
                <button key={a.id} className="ability" style={{ '--ab': comp.colors[a.id] } as React.CSSProperties} onClick={() => check(stat(a.id), `${a.name} check`)}>
                  <span className="abbr">{a.abbr}</span>
                  <span className="mod">{signed(stat(a.id))}</span>
                  <span className="score">{stat(`score.${a.id}`)}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="card">
            <h2>Saving throws</h2>
            <div className="list">
              {reg.rules.abilities.map((a) => (
                <RollRow key={a.id} name={a.name} color={comp.colors[a.id]} value={stat(`save.${a.id}`)}
                  prof={comp.proficiencies.has(`save.${a.id}`)}
                  onRoll={() => check(stat(`save.${a.id}`), `${a.name} save`)} />
              ))}
            </div>
          </section>
          <section className="card">
            <h2>Skills</h2>
            <div className="list">
              {reg.rules.skills.map((s) => (
                <RollRow key={s.id} name={s.name} sub={reg.rules.abilities.find((a) => a.id === s.ability)?.abbr} color={comp.colors[s.ability]}
                  value={stat(`skill.${s.id}`)} prof={comp.proficiencies.has(`skill.${s.id}`)}
                  expert={comp.expertise.has(`skill.${s.id}`)}
                  onRoll={() => check(stat(`skill.${s.id}`), s.name)} />
              ))}
            </div>
          </section>
        </div>

        <div className="col wide">
          <section className="card">
            <h2>Attacks</h2>
            <table className="attacks">
              <thead><tr><th>Name</th><th>Hit</th><th>Damage</th><th>Notes</th></tr></thead>
              <tbody>
                {comp.attacks.map((a, i) => (
                  <tr key={i}>
                    <td><strong>{a.name}</strong>{a.range && <small className="muted block">{comp.units.range(a.range)}</small>}</td>
                    <td>{a.toHit === null ? '—' : (
                      <button className="roll" onClick={() => roller.roll(d20(a.toHit!, roller.mode), `${a.name} attack`)}>{signed(a.toHit)}</button>
                    )}</td>
                    <td>
                      <button className="roll" onClick={() => roller.roll(a.damage, `${a.name} damage`)}>{a.damage}</button>
                      <button className="roll crit" title="Critical hit (double dice)" onClick={() => roller.roll(critDice(a.damage), `${a.name} CRIT damage`)}>crit</button>
                      {a.altDamage && <button className="roll" title="Two-handed" onClick={() => roller.roll(a.altDamage!, `${a.name} damage (2H)`)}>{a.altDamage} 2H</button>}
                      {a.damageType && <small className="muted block">{a.damageType}</small>}
                    </td>
                    <td><small>{a.notes}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">Equip weapons on the Equipment tab to add them here.</p>
          </section>

          {comp.resources.length > 0 && (
            <section className="card">
              <h2>Limited uses</h2>
              {comp.resources.map((r) => {
                const used = char.resourcesUsed[r.name] ?? 0
                return (
                  <div key={r.name} className="resource">
                    <span>{r.name} <small className="muted">{r.reset}</small></span>
                    <span className="pips">
                      {Array.from({ length: Math.max(0, r.max) }, (_, i) => (
                        <input key={i} type="checkbox" checked={i < used} title={i < used ? 'Used' : 'Available'}
                          onChange={() => update((c) => ({ ...c, resourcesUsed: { ...c.resourcesUsed, [r.name]: i < used ? i : i + 1 } }))} />
                      ))}
                    </span>
                  </div>
                )
              })}
            </section>
          )}

          {comp.notes.length > 0 && (
            <section className="card">
              <h2>Reminders</h2>
              <ul className="notes">{comp.notes.map((n, i) => <li key={i}>{n.text} <small className="muted">— {n.source}</small></li>)}</ul>
            </section>
          )}

          <section className="card">
            <h2>Features &amp; traits</h2>
            <FeatureList comp={comp} />
          </section>

          <section className="card">
            <h2>Proficiencies</h2>
            <p className="small">{[...comp.proficiencies].filter((p) => !p.startsWith('skill.') && !p.startsWith('save.'))
              .map((p) => profName(p, reg)).join(' · ') || '—'}</p>
          </section>

          <section className="card">
            <h2>Notes</h2>
            <textarea rows={6} value={char.notes} onChange={(e) => update((c) => ({ ...c, notes: e.target.value }))} />
          </section>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, onClick }: { label: string; value: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={`stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </Tag>
  )
}

function RollRow({ name, sub, value, prof, expert, onRoll, color }: {
  name: string; sub?: string; value: number; prof: boolean; expert?: boolean; onRoll: () => void; color?: string
}) {
  return (
    <button className="rollrow" style={color ? { '--ab': color } as React.CSSProperties : undefined} onClick={onRoll}>
      <span className={`dot ${expert ? 'expert' : prof ? 'prof' : ''}`} />
      <span className="name">{name} {sub && <small className="ab-tag">{sub}</small>}</span>
      <span className="val">{signed(value)}</span>
    </button>
  )
}

function FeatureList({ comp }: { comp: TabProps['comp'] }) {
  if (comp.features.length === 0) return <p className="muted">None yet.</p>
  return (
    <div className="features">
      {comp.features.map((f) => (
        <details key={f.key} className="feature">
          <summary>
            <span>{f.feature.name}</span>
            <small className="muted">{f.source}{f.feature.level ? ` · Lv ${f.feature.level}` : ''}</small>
          </summary>
          {f.feature.description && <p><RichText text={f.feature.description} /></p>}
        </details>
      ))}
    </div>
  )
}
