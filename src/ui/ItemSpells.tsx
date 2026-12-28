import { spellsOnWeapon } from '../engine/itemSpells'
import { settingsOf } from '../engine/settings'
import type { InventoryEntry, ItemDef } from '../engine/types'
import type { TabProps } from './common'
import { timesLeft } from './ConditionTag'
import { Icon } from './Icon'
import { spellTint } from './iconTint'
import { levelName } from '../engine/spells'
import { spellIcon } from './spells/show'

/** The spells on a weapon, under what it is: what each changes, and how long it has left. */
export function ItemSpells({ char, comp, reg, e, it }: Pick<TabProps, 'char' | 'comp' | 'reg'> & { e: InventoryEntry; it: ItemDef }) {
  const name = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  const list = spellsOnWeapon(char, reg, e.uid, it, (a) => comp.stat(a), name), units = settingsOf(char, reg).durationUnits
  if (!list.length) return null
  return <section className="item-spells" aria-label="Spells on it">
    <h4>Spells on it</h4>
    {list.map((x) => <div key={x.id} className="item-spell">
      <Icon name={spellIcon(x.def)} tint={spellTint(x.def)} /> <strong>{x.def.name}</strong>
      {x.level > x.def.level && <small className="muted"> · {levelName(x.level)}</small>}
      {x.left > 0 && <small className="muted"> · {timesLeft([x.left], units)}</small>}
      {x.does.length > 0 && <small className="block">{x.does.join(', ')}</small>}
    </div>)}
  </section>
}
