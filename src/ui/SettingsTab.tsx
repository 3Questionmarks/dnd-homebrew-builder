import { allBooks, HP_MODES, levelForXp, settingsOf } from '../engine/settings'
import type { CharacterSettings, Registry } from '../engine/types'
import type { TabProps } from './common'

// Only the rules this character is built with. Actual numbers (XP, HP rolls, scores) are entered on Build.
export function SettingsTab({ char, update, reg, fullReg }: TabProps & { fullReg: Registry }) {
  const st = settingsOf(char, reg)
  const setS = (patch: Partial<CharacterSettings>) => update((c) => {
    const settings = { ...settingsOf(c, reg), ...patch }
    const level = settings.advancement === 'xp' ? levelForXp(settings.xp, reg) : c.level
    return { ...c, settings, level }
  })
  const setStart = (lv: number) => update((c) => {
    const level = Math.max(1, Math.min(reg.rules.maxLevel, lv))
    const s = settingsOf(c, reg)
    return { ...c, level, settings: { ...s, startingLevel: level, xp: s.advancement === 'xp' ? reg.rules.xpTable?.[level - 1] ?? 0 : s.xp } }
  })
  const pb = st.pointBuy

  return (
    <div className="settings">
      <section className="card">
        <h2>Starting level</h2>
        <p className="muted small">The level this character begins at. Changing it sets the character to that level.</p>
        <div className="row tight">
          <button onClick={() => setStart(st.startingLevel - 1)} disabled={st.startingLevel <= 1}>−</button>
          <span className="level-num">{st.startingLevel}</span>
          <button onClick={() => setStart(st.startingLevel + 1)} disabled={st.startingLevel >= reg.rules.maxLevel}>+</button>
        </div>
      </section>

      <section className="card">
        <h2>Advancement</h2>
        <Choice value={st.advancement} onChange={(v) => setS({
          advancement: v,
          xp: v === 'xp' && st.xp === 0 ? (reg.rules.xpTable?.[char.level - 1] ?? 0) : st.xp,
        })} options={[
          ['milestone', 'Milestone', 'Your DM tells you when to level up.'],
          ['xp', 'Experience points', 'Track XP on the Build tab; your level follows from it.'],
        ]} />
      </section>

      <section className="card">
        <h2>Hit point type</h2>
        <Choice value={st.hpMode} onChange={(v) => setS({ hpMode: v })}
          options={HP_MODES.map((m) => [m.id, m.name, m.description])} />
        <p className="muted small mt">Level 1 always uses the maximum of your hit die. Rolls and bonuses are entered on the Build tab under Class.</p>
      </section>

      <section className="card">
        <h2>Ability score method</h2>
        <Choice value={st.abilityMethod} onChange={(v) => setS({ abilityMethod: v })} options={[
          ['manual', 'Manual', 'Type in any scores.'],
          ['rolled', 'Rolled', 'Roll 4d6 and drop the lowest die for each score.'],
          ['standard', 'Standard array', 'Assign 15, 14, 13, 12, 10 and 8, once each.'],
          ['pointbuy', 'Point buy', `Spend ${pb.budget} points on scores from ${pb.min} to ${pb.max}.`],
        ]} />
        {st.abilityMethod === 'pointbuy' && (
          <div className="grid3 mt">
            <label>Total points
              <input type="number" min={0} value={pb.budget} onChange={(e) => setS({ pointBuy: { ...pb, budget: Math.max(0, +e.target.value) } })} />
            </label>
            <label>Lowest score
              <input type="number" min={1} max={pb.max} value={pb.min} onChange={(e) => setS({ pointBuy: { ...pb, min: Math.min(pb.max, +e.target.value) } })} />
            </label>
            <label>Highest score
              <input type="number" min={pb.min} max={30} value={pb.max} onChange={(e) => setS({ pointBuy: { ...pb, max: Math.max(pb.min, +e.target.value) } })} />
            </label>
            <p className="muted small span3">Costs follow the standard table for 8 to 15 (14 costs 7, 15 costs 9). Each point above 15 costs 2 more, and each point below 8 gives 1 back.</p>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Optional rules</h2>
        <p className="muted small">These are defined in <code>content/rules.yaml</code> under <code>options</code>, so you can add your own.</p>
        {(reg.rules.options ?? []).map((o) => (
          <div key={o.id} className="setting-row">
            <div>
              <strong>{o.name}</strong>
              {o.description && <div className="muted small">{o.description}</div>}
              {o.type === 'select' && <div className="muted small">{o.values?.find((x) => x.id === st.options[o.id])?.description}</div>}
            </div>
            {o.type === 'select' ? (
              <div className="seg">
                {o.values?.map((v) => (
                  <button key={v.id} title={v.description} className={st.options[o.id] === v.id ? 'on' : ''}
                    onClick={() => setS({ options: { ...st.options, [o.id]: v.id } })}>{v.name}</button>
                ))}
              </div>
            ) : (
              <button className={`switch ${st.options[o.id] ? 'on' : ''}`} aria-pressed={!!st.options[o.id]}
                onClick={() => setS({ options: { ...st.options, [o.id]: !st.options[o.id] } })}>
                <span />
              </button>
            )}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Source books</h2>
        <p className="muted small">Switch off a book to hide its classes, species, feats and items for this character.</p>
        {allBooks(fullReg).map(([book, n]) => {
          const on = !st.disabledBooks.includes(book)
          return (
            <div key={book} className="setting-row">
              <div><strong>{book}</strong> <span className="muted small">{n} entries</span></div>
              <button className={`switch ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setS({
                disabledBooks: on ? [...st.disabledBooks, book] : st.disabledBooks.filter((b) => b !== book),
              })}><span /></button>
            </div>
          )
        })}
      </section>
    </div>
  )
}

function Choice<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: [T, string, string][]
}) {
  return (
    <div className="opt-grid">
      {options.map(([id, name, desc]) => (
        <button key={id} className={`opt-card ${value === id ? 'on' : ''}`} onClick={() => onChange(id)}>
          <span className="opt-head"><strong>{name}</strong><span className="opt-tick" /></span>
          <span className="opt-desc">{desc}</span>
        </button>
      ))}
    </div>
  )
}
