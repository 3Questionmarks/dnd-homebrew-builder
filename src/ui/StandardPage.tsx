import { useMemo, useState } from 'react'
import { compute } from '../engine/compute'
import { settingsOf, viewFor } from '../engine/settings'
import { useStandard } from '../engine/standard'
import type { Character, CharacterSettings, Registry } from '../engine/types'
import { newCharacter } from '../state'
import type { LayoutSample } from './LayoutEditor'
import { SettingsTab } from './SettingsTab'

/** The standard display settings and rules, edited on their own (the Settings page). */
export function StandardPage({ reg, part, setPart, sample }: { /** a character to show in the layout editor */ sample?: LayoutSample; reg: Registry; part: 'cosmetic' | 'rules'; setPart: (p: 'cosmetic' | 'rules') => void }) {
  // a stand-in character that uses the standard for everything, so the normal settings pages can edit it
  const [char, setChar] = useState<Character>(() => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), name: 'Standard', ownDisplay: false, ownRules: false }))
  const [draft, setDraft] = useState<CharacterSettings | null>(null)
  const standard = useStandard()
  const view = useMemo(() => viewFor(reg, settingsOf(char, reg)), [char, reg, standard])
  const comp = useMemo(() => compute(char, view), [char, view, standard])
  const update = (fn: (c: Character) => Character) => setChar((c) => ({ ...fn(structuredClone(c)), ownDisplay: false, ownRules: false }))
  return (
    <div>
      <div className="page-head"><h1>Settings</h1><div className="seg std-switch">
        <button className={part === 'cosmetic' ? 'on' : ''} onClick={() => setPart('cosmetic')}>Display</button>
        <button className={part === 'rules' ? 'on' : ''} onClick={() => setPart('rules')}>General rules</button>
      </div></div>
      <SettingsTab key={part} mode={part} standalone sample={sample} char={char} update={update} reg={view} fullReg={reg} comp={comp} draft={draft} setDraft={setDraft} />
    </div>
  )
}
