import { useMemo, useState } from 'react'
import { compute } from '../engine/compute'
import { settingsOf, viewFor } from '../engine/settings'
import { useStandard } from '../engine/standard'
import type { Character, CharacterSettings, Registry } from '../engine/types'
import { newCharacter } from '../state'
import { SettingsTab } from './SettingsTab'

/** The standard display settings and rules, edited on their own (menu → Standard settings). */
export function StandardPage({ reg }: { reg: Registry }) {
  const [part, setPart] = useState<'cosmetic' | 'rules'>('rules')
  // a stand-in character that uses the standard for everything, so the normal settings pages can edit it
  const [char, setChar] = useState<Character>(() => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), name: 'Standard', ownDisplay: false, ownRules: false }))
  const [draft, setDraft] = useState<CharacterSettings | null>(null)
  const standard = useStandard()
  const view = useMemo(() => viewFor(reg, settingsOf(char, reg)), [char, reg, standard])
  const comp = useMemo(() => compute(char, view), [char, view, standard])
  const update = (fn: (c: Character) => Character) => setChar((c) => ({ ...fn(structuredClone(c)), ownDisplay: false, ownRules: false }))
  return (
    <div>
      <div className="seg std-switch">
        <button className={part === 'rules' ? 'on' : ''} onClick={() => setPart('rules')}>Rules</button>
        <button className={part === 'cosmetic' ? 'on' : ''} onClick={() => setPart('cosmetic')}>Display settings</button>
      </div>
      <SettingsTab key={part} mode={part} standalone char={char} update={update} reg={view} fullReg={reg} comp={comp} draft={draft} setDraft={setDraft} />
    </div>
  )
}
