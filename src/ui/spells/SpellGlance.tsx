import { DmgFormula, Heals } from '../DmgText'
import type { Glance } from './show'

/** A spell's numbers, each under its name, apart from its description. */
export const SpellGlance = ({ list }: { list: Glance[] }) => (
  <dl className="sp-glance">{list.map((g, i) => {
    const n = g.damage && /^\d+ × /.exec(g.text)?.[0]
    return <div key={i}><dt>{g.name}</dt><dd>{g.damage ? <>{n}<DmgFormula expr={n ? g.text.slice(n.length) : g.text} /></> : g.heal ? <Heals>{g.text}</Heals> : g.text}{g.ability && <> <span style={{ color: g.ability.color }}>{g.ability.abbr}</span></>}</dd></div>
  })}</dl>
)
