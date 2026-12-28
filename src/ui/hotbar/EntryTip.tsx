import { KIND_NAME } from '../../engine/actions'
import { DmgLine } from '../DmgText'
import { ItemText } from '../ItemText'
import { FeatureSource, PartsText } from '../RichText'
import { TipCard } from '../RichTip'
import { SpellGlance } from '../spells/SpellGlance'
import type { Entry } from './book'

/** What hovering says: its name and cost, its numbers, what stops it, what it does, and where it's from. */
export const EntryTip = ({ e }: { e: Entry }) => (
  <TipCard name={<ItemText text={e.name} />} sub={e.kind && KIND_NAME[e.kind]} text={e.text && <PartsText parts={e.text} damage={e.damage} />} from={e.feature ? <FeatureSource f={e.feature} /> : e.spell?.source}
    lines={[e.why && <span className="hot-why">Can't: {e.why}</span>, e.glance ? e.glance.length > 0 && <SpellGlance list={e.glance} /> : e.attack ? <DmgLine text={e.sub} /> : e.test && e.sub]} note={e.act?.toggles && 'Toggleable'} />
)
