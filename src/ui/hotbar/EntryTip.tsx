import { KIND_NAME } from '../../engine/actions'
import { timeName } from '../../engine/spells'
import { DmgLine } from '../DmgText'
import { ItemText } from '../ItemText'
import { FeatureSource, PartsText } from '../RichText'
import { TipCard } from '../RichTip'
import { SpellGlance } from '../spells/SpellGlance'
import type { Entry } from './book'

/** "10 minutes or Ritual" */
const castTime = (d: NonNullable<Entry['spell']>['def']) => { const t = timeName(d) + (d.ritual ? ' or Ritual' : ''); return t.charAt(0).toUpperCase() + t.slice(1) }

/** What hovering says: its name and cost (a spell's casting time), its numbers, what stops it, what it does, and where it's from. */
export const EntryTip = ({ e }: { e: Entry }) => (
  <TipCard name={<ItemText text={e.name} />} sub={e.spell ? castTime(e.spell.def) : e.kind && KIND_NAME[e.kind]} text={e.text && <PartsText parts={e.text} damage={e.damage} />} from={e.feature ? <FeatureSource f={e.feature} /> : e.spell?.source}
    lines={[e.why && <span className="hot-why">Can't: {e.why}</span>, e.glance ? e.glance.length > 0 && <SpellGlance list={e.glance} /> : e.attack ? <DmgLine text={e.sub} /> : e.test && e.sub]} note={e.act?.toggles && 'Toggleable'} />
)
