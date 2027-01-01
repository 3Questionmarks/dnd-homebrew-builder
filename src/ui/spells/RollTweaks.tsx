import type { RollMode } from '../../engine/dice'
import type { CastRolls, Rolls } from '../../engine/spells'
import { useHolding } from '../rolls'
import type { RollChanges } from './rollSpell'

/** What's changed about a spell's rolls before they're made. */
export interface Tweaks { mode: 'auto' | RollMode; crit: boolean; hit: string; damage: string }
export const PLAIN: Tweaks = { mode: 'auto', crit: false, hit: '', damage: '' }
export const changesOf = (t: Tweaks): RollChanges => ({ mode: t.mode === 'auto' ? undefined : t.mode, toHit: parseInt(t.hit, 10) || 0, damage: t.damage, crit: t.crit })

/** `modes`: only how it's rolled, for rolling it again */
export function RollTweaks({ part, rolls, tweaks, setTweaks, modes }: { part?: Rolls; rolls: CastRolls; tweaks: Tweaks; setTweaks: (t: Tweaks) => void; modes?: boolean }) {
  const holding = useHolding(), { mode, crit } = tweaks, set = (p: Partial<Tweaks>) => setTweaks({ ...tweaks, ...p }), hits = !!part?.attack
  return <>
    {hits && <div className="cast-line"><span>{modes ? 'Reroll with' : 'Roll'}</span><span className="cast-kinds">{(['disadvantage', 'auto', 'advantage'] as const).map((m) => <button type="button" key={m} className={`role-chip ${mode === m || (mode === 'auto' && holding === m) ? 'on' : ''}`} aria-pressed={mode === m} onClick={() => set({ mode: m })}>{m === 'auto' ? 'Normal' : m === 'advantage' ? 'Advantage' : 'Disadvantage'}</button>)}
      <button type="button" className={`role-chip ${crit ? 'on' : ''}`} aria-pressed={crit} onClick={() => set({ crit: !crit })}>Critical hit</button></span></div>}
    {part?.damage && !modes && <div className="cast-line"><span>{rolls.times > 1 ? `Add to each ${rolls.timesName ?? 'hit'}` : 'Add'}</span><span className="cast-kinds sp-adds">
      {hits && <label>To hit +<input value={tweaks.hit} placeholder="0" onChange={(e) => set({ hit: e.target.value.replace(/[^-\d]/g, '') })} /></label>}
      <label>Damage +<input value={tweaks.damage} placeholder="e.g. 1d6 fire" onChange={(e) => set({ damage: e.target.value })} /></label></span></div>}
  </>
}
