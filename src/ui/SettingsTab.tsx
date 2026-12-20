import { roll } from '../engine/dice'
import { allBooks, levelForXp, settingsOf } from '../engine/settings'
import type { CharacterSettings, Registry } from '../engine/types'
import type { TabProps } from './common'
import { LevelControl } from './XpBar'

export function SettingsTab({ char, update, reg, fullReg, comp }: TabProps & { fullReg: Registry }) {
  const st = settingsOf(char, reg)
  const setS = (patch: Partial<CharacterSettings>) => update((c) => {
    const settings = { ...settingsOf(c, reg), ...patch }
    const level = settings.advancement === 'xp' ? levelForXp(settings.xp, reg) : c.level
    return { ...c, settings, level }
  })
  const cls = char.classId ? reg.classes[char.classId] : undefined
  const avg = cls ? Math.floor(cls.hitDie / 2) + 1 : 0
  const con = comp.stat('con')

  return (
    <div className="settings">
      <section className="card">
        <h2>Advancement</h2>
        <Toggle2 value={st.advancement} onChange={(v) => setS({
          advancement: v,
          // switching to XP: start at the minimum XP for the current level
          xp: v === 'xp' && st.xp === 0 ? (reg.rules.xpTable?.[char.level - 1] ?? 0) : st.xp,
        })} options={[
          ['milestone', 'Milestone', 'Your DM tells you when to level up. Set the level yourself.'],
          ['xp', 'Experience points', 'Track XP. Your level follows from your XP total.'],
        ]} />
        <div className="mt row wrap">
          <LevelControl char={char} update={update} reg={reg} />
          {st.advancement === 'xp' && (
            <label className="narrow">Current XP
              <input type="number" min={0} value={st.xp} onChange={(e) => setS({ xp: Math.max(0, +e.target.value) })} />
            </label>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Hit points</h2>
        <Toggle2 value={st.hpMode} onChange={(v) => setS({ hpMode: v })} options={[
          ['fixed', 'Fixed (average)', `Take the average for each level after 1st${cls ? ` (${avg} + Con)` : ''}.`],
          ['manual', 'Manual / rolled', 'Enter what you rolled for each level after 1st.'],
        ]} />
        {st.hpMode === 'manual' && (
          cls ? (
            <div className="hp-rolls">
              <div className="hp-roll"><span className="lv">Level 1</span><span>{cls.hitDie} <small className="muted">(max die)</small></span></div>
              {Array.from({ length: char.level - 1 }, (_, i) => (
                <div key={i} className="hp-roll">
                  <span className="lv">Level {i + 2}</span>
                  <input type="number" min={1} max={cls.hitDie} placeholder={String(avg)} value={st.hpRolls[i] ?? ''}
                    onChange={(e) => {
                      const rolls = [...st.hpRolls]
                      rolls[i] = e.target.value === '' ? null : Math.max(1, Math.min(cls.hitDie, +e.target.value))
                      setS({ hpRolls: rolls })
                    }} />
                  <button onClick={() => {
                    const rolls = [...st.hpRolls]
                    rolls[i] = roll(`1d${cls.hitDie}`).total
                    setS({ hpRolls: rolls })
                  }}>Roll d{cls.hitDie}</button>
                </div>
              ))}
              <p className="muted small">Blank levels use the average ({avg}). Your Con modifier ({con >= 0 ? '+' : ''}{con}) is added to every level.</p>
            </div>
          ) : <p className="muted">Choose a class first.</p>
        )}
        <div className="grid3 mt">
          <label>HP bonus / penalty
            <input type="number" value={st.hpBonus} onChange={(e) => setS({ hpBonus: +e.target.value })} />
          </label>
          <label>Override max HP
            <input type="number" placeholder="Not set" value={st.hpOverride ?? ''}
              onChange={(e) => setS({ hpOverride: e.target.value === '' ? null : +e.target.value })} />
          </label>
          <div className="hp-result"><span className="muted small">Max HP</span><strong>{comp.stat('hp')}</strong></div>
        </div>
      </section>

      <section className="card">
        <h2>Ability score method</h2>
        <Toggle2 value={st.abilityMethod} onChange={(v) => setS({ abilityMethod: v })} options={[
          ['manual', 'Manual / rolled', 'Type any scores, or roll 4d6 drop lowest.'],
          ['standard', 'Standard array', 'Assign 15, 14, 13, 12, 10, 8.'],
          ['pointbuy', 'Point buy', 'Spend 27 points on scores from 8 to 15.'],
        ]} />
      </section>

      <section className="card">
        <h2>Optional rules</h2>
        <p className="muted small">These are defined in <code>content/rules.yaml</code> under <code>options</code>, so you can add your own.</p>
        {(reg.rules.options ?? []).map((o) => (
          <div key={o.id} className="setting-row">
            <div>
              <strong>{o.name}</strong>
              {o.description && <div className="muted small">{o.description}</div>}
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
        {(reg.rules.options ?? []).filter((o) => o.type === 'select').map((o) => {
          const v = o.values?.find((x) => x.id === st.options[o.id])
          return v?.description ? <p key={o.id} className="muted small">{o.name}: {v.description}</p> : null
        })}
      </section>

      <section className="card">
        <h2>Source books</h2>
        <p className="muted small">Switch off a book to hide its classes, species, feats and items for this character. Set <code>book:</code> on any content entry to put it in a book.</p>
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

function Toggle2<T extends string>({ value, onChange, options }: {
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
