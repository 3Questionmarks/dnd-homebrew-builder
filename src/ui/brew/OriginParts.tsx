// What a background and a species both give, in the same sections: ability scores, proficiencies, feats, benefits and more features.
import { useMemo } from 'react'
import { toolKindName, type OriginForm } from '../../engine/brew/background'
import { waysText } from '../../engine/brew/abilities'
import { slug } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { Actions } from './Actions'
import { AbilityWays } from './AbilityWays'
import { FeatGrantCard } from './FeatGrant'
import { ModTable, Options } from './Mods'
import { PickField } from './PickField'
import { SpellGrants } from './SpellGrants'
import { Chips, Field, Section, Segments } from './parts'

const KINDS: [string, string][] = [['artisan', "Artisan's Tools"], ['gaming', 'Gaming Set'], ['musical', 'Musical Instrument'], ['', 'Any tool']]

/** The shared sections; `kind` names what it is in their words, `r` the registry with this entry in it. */
export function OriginParts({ f, up, reg, r, kind, more }: { f: OriginForm; up: (p: Partial<OriginForm>) => void; reg: Registry; r: Registry; kind: 'background' | 'species'; more?: React.ReactNode }) {
  const abilities = reg.rules.abilities, skills = [...reg.rules.skills].sort((a, b) => a.name.localeCompare(b.name))
  const tools = useMemo(() => Object.values(reg.items).filter((i) => i.type === 'tool').flatMap((i) => i.variants?.length ? i.variants.map((v) => ({ id: v.id, name: v.name ?? v.label })) : [{ id: i.id, name: i.name }]).sort((a, b) => a.name.localeCompare(b.name)), [reg])
  const feats = useMemo(() => Object.values(reg.feats).sort((a, b) => a.name.localeCompare(b.name)), [reg])
  const toolWay = !f.tool ? '' : 'one' in f.tool ? 'one' : 'choice'
  return <>
    <Section title="Ability Scores">
      <Segments label="Ability Scores" value={f.abilityMode} options={[['standard', '+2 and +1, or +1 to each'], ['own', 'Your own']]} onChange={(v) => up({ abilityMode: v as OriginForm['abilityMode'] })} />
      {f.abilityMode === 'standard' ? <>
        <Chips label="Abilities it raises" value={f.abilities} options={abilities.map((a): [string, string] => [a.id, a.name])} onChange={(v) => up({ abilities: abilities.map((a) => a.id).filter((a) => v.includes(a)) })} />
        {kind === 'background' && f.abilities.length > 0 && f.abilities.length !== 3 && <small className="brew-warn">A background normally has three.</small>}
      </> : <>
        <AbilityWays ways={f.abilityWays} onChange={(abilityWays) => up({ abilityWays })} reg={r} />
        <Field label="Description" wide><input value={f.abilityText} placeholder={waysText(f.abilityWays.filter((w) => w.length), r) || 'Made from the above'} onChange={(e) => up({ abilityText: e.target.value })} /></Field>
      </>}
    </Section>

    <Section title="Proficiencies">
      <Field label="Skills" wide group><PickField label="Skills" value={f.skills} pick={f.skillPick} options={skills.map((s): [string, string] => [s.id, s.name])} onChange={(skills, skillPick) => up({ skills, skillPick })} /></Field>
      <Field label="Expertise" wide group><PickField label="Expertise" value={f.expertise} pick={f.expertPick} options={skills.map((s): [string, string] => [s.id, s.name])} onChange={(expertise, expertPick) => up({ expertise, expertPick })} /></Field>
      <Field label="Languages" wide group><PickField label="Languages" value={f.languages} pick={f.languagePick} options={(reg.rules.languages ?? []).map((l): [string, string] => [l.id ?? slug(l.name), l.name])} onChange={(languages, languagePick) => up({ languages, languagePick })} /></Field>
      <Field label="Tool" wide><div className="brew-row">
        <Segments label="Tool" value={toolWay} options={[['', 'None'], ['one', 'One tool'], ['choice', 'A choice']]}
          onChange={(v) => up({ tool: v === 'one' ? { one: tools[0]?.id ?? '' } : v === 'choice' ? { kind: 'artisan' } : undefined })} />
        {f.tool && 'one' in f.tool && <select aria-label="Which tool" value={f.tool.one} onChange={(e) => up({ tool: { one: e.target.value } })}>{tools.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
        {f.tool && 'kind' in f.tool && <select aria-label="Of which kind" value={f.tool.kind} onChange={(e) => up({ tool: { kind: e.target.value } })}>{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
      </div></Field>
      {f.tool && 'kind' in f.tool && <small className="muted">Choose one kind of {toolKindName(f.tool.kind, f.tool.name)}.</small>}
    </Section>

    <Section title="Feats">
      {f.featGrants.map((g, i) => <FeatGrantCard key={i} g={g} feats={feats} reg={reg} onChange={(g) => up({ featGrants: f.featGrants.map((x, j) => (j === i ? g : x)) })} onRemove={() => up({ featGrants: f.featGrants.filter((_, j) => j !== i) })} />)}
      <button type="button" onClick={() => up({ featGrants: [...f.featGrants, { way: 'one', feats: [], categories: ['origin'], count: 1 }] })}>+ A feat</button>
    </Section>

    {more}

    <Section title="Benefits" sub="Anything else it gives: modifiers, spells and choices">
      <ModTable mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={r} />
      <SpellGrants mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={r} />
      <Options groups={f.gives.groups} onChange={(groups) => up({ gives: { ...f.gives, groups } })} reg={r} />
    </Section>

    <Section title={kind === 'species' ? 'Traits' : 'More features'}>
      <Actions list={f.actions} onChange={(actions) => up({ actions })} reg={r} feat={f.name} />
    </Section>
  </>
}
