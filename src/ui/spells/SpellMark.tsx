import { drawRune, RUNE_PARTS, type RuneStyle } from '../../engine/runes'
import type { SpellDef } from '../../engine/types'
import { Icon } from '../Icon'
import { spellTint } from '../iconTint'
import { useRuneLook } from './runeLook'
import { spellIcon, spellType } from './show'

/** A spell's spell writing (The Gorilla of Destiny's system), drawn from its level, school, damage type, area and range. */
export function SpellRune({ def, tint, style, className = 'icon' }: { def: SpellDef; tint?: string; style?: RuneStyle; className?: string }) {
  const look = useRuneLook(), st = style ?? look.style
  const d = drawRune({ level: def.level, school: def.school, damageType: spellType(def), area: def.area, range: def.range }, st)
  const colour = st.colour === 'one' ? st.color ?? 'currentColor' : tint ?? spellTint(def)
  return <svg className={`${className} rune`} viewBox="-1.18 -1.18 2.36 2.36" aria-hidden="true" style={{ color: colour }}>
    {d.guides.length > 0 && <g className="rune-guides">{d.guides.map((g, i) => <path key={i} d={g} />)}</g>}
    <g className="rune-lines" style={{ strokeWidth: st.width }}>{d.lines.map((l, i) => <path key={i} d={l.d} style={st.colour === 'parts' ? { stroke: st.partColors?.[l.part] || RUNE_PARTS[l.part] } : undefined} />)}</g>
    {st.dots && <g className="rune-dots" style={st.dotColor ? { color: st.dotColor } : undefined}>{d.points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i ? 0.045 : 0.075} className={i ? '' : 'first'} />)}</g>}
  </svg>
}

/** A spell's picture: its icon, or its spell writing where the character's settings or the spell's own choice say so. */
export function SpellMark({ def, tint, className }: { def: SpellDef; tint?: string; className?: string }) {
  const look = useRuneLook()
  // an icon picked for it keeps it an icon, unless its spell writing is picked too
  return (def.rune ?? (look.on && !def.icon)) ? <SpellRune def={def} tint={tint} className={className} /> : <Icon name={spellIcon(def)} tint={tint ?? spellTint(def)} className={className} />
}
