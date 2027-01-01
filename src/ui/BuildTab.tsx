import { noteSwap, swapLock } from '../engine/swap'
import { statTip } from './calcTip'
import { offered } from '../engine/sources'
import { OffTag } from './OffTag'
import { Portrait } from './Portrait'
import type React from 'react'
import { durLeft, durOf, type Dur, type DurUnit } from '../engine/timed'
import type { ReactNode } from 'react'
import { Fragment, useContext, useState } from 'react'
import { sizeFeature, sizeOf, sizesOf, compute, featureKey, slug, type Contribution, type ResolvedChoice } from '../engine/compute'
import { describeEffect, describeFeature, languageName } from '../engine/describe'
import type { Character, ChoiceOption, FeatDef, Feature, SpeciesDef } from '../engine/types'
import { signed } from '../engine/dice'
import { evaluate } from '../engine/formula'
import type { TabProps } from './common'
import { cantAdd, classesOf, classFeatures, classProblems, classText, dicePools, givesSaves, levelOrder, mostClasses, needsText, removeClass, replaceClass, setLevelClass, setSubclass, toLevel } from '../engine/classes'
import { ask } from './Ask'
import { hpForLevel, levelsWaiting, maxLevelOf, pointCost, rollArray, patchSettings, rollHitDieLog, settingsOf } from '../engine/settings'
import type { CharacterSettings, RolledArray } from '../engine/types'
import { LevelControl } from './XpBar'
import { FeatDetail, featMet, FeatPicker } from './FeatPicker'
import { CharacterDetails } from './CharacterDetails'
import { EquipmentTab } from './EquipmentTab'
import { HoldLock, useLock } from './HoldLock'
import { AtFeature, featureLink, hasFormulas, refUrl, RichCtx, RichDoc, RichText, SourceSuffix } from './RichText'

type Page = 'rules' | 'class' | 'background' | 'species' | 'abilities' | 'equipment'

const openCount = (list: ResolvedChoice[]) =>
  list.reduce((n, c) => n + (c.choice.unlimited ? 0 : Math.max(0, (c.choice.choose ?? 1) - c.selected.length)), 0)

export function BuildTab({ rulesPage, rulesDirty, ...props }: TabProps & { rulesPage: ReactNode; rulesDirty: boolean }) {
  const { char, update, reg, comp } = props
  const [page, setPage] = useState<Page>('rules')
  const set = <K extends keyof Character>(k: K, v: Character[K]) => update((c) => ({ ...c, [k]: v }))

  const open = (prefixes: string[]) => openCount(comp.choices.filter((c) => prefixes.some((p) => c.key.startsWith(p))))
  const pages: { id: Page; label: string; value?: string; open: number }[] = [
    { id: 'rules', label: 'Rules', value: rulesDirty ? 'Unsaved changes' : `Start at level ${settingsOf(char, reg).startingLevel}`, open: 0 },
    { id: 'class', label: 'Class', value: classText(char, reg), open: open(['class:', 'subclass:']) },
    { id: 'species', label: 'Species', value: char.speciesId && reg.species[char.speciesId]?.name, open: open(['species:']) },
    { id: 'background', label: 'Background', value: char.backgroundId && reg.backgrounds[char.backgroundId]?.name, open: open(['bg:', 'rules/languages']) },
    { id: 'abilities', label: 'Abilities', value: reg.rules.abilities.map((a) => comp.stat(`score.${a.id}`)).join(' · '), open: 0 },
    { id: 'equipment', label: 'Equipment', value: `${char.inventory.length} item${char.inventory.length === 1 ? '' : 's'} · ${char.currency.gp ?? 0} GP`, open: 0 },
  ]

  // nothing is rolled while building, so dice in descriptions only show their stats
  const rich = useContext(RichCtx)
  return (
    <RichCtx.Provider value={rich ? { ...rich, roll: undefined } : null}>
    <div className="build">
      <section className="card basics">
        <div className="portrait-field"><span className="field-label">Portrait</span><Portrait char={char} update={update} size="small" /></div>
        <label className="grow">Character name<input value={char.name} onChange={(e) => set('name', e.target.value)} /></label>
        <LevelControl char={char} update={update} reg={reg} comp={comp} />
      </section>

      <nav className="steps">
        {pages.map((p, i) => (
          <button key={p.id} className={page === p.id ? 'on' : ''} onClick={() => setPage(p.id)}>
            <span className="step-n">{i + 1}</span>
            <span className="step-text">
              <span>{p.label}{p.open > 0 && <span className="badge">{p.open}</span>}</span>
              <small>{p.value || 'Not chosen'}</small>
            </span>
          </button>
        ))}
      </nav>

      {page === 'rules' && rulesPage}
      {page === 'class' && <ClassPage {...props} />}
      {page === 'background' && (
        <SimplePage {...props} kind="background" items={reg.backgrounds} selected={char.backgroundId}
          prefix={(id) => `bg:${id}`} onSelect={(id) => set('backgroundId', id)} />
      )}
      {page === 'background' && char.backgroundId && <LanguagesCard {...props} />}
      {page === 'background' && <CharacterDetails {...props} />}
      {page === 'species' && <SpeciesPage {...props} />}
      {page === 'abilities' && <AbilitiesPage {...props} />}
      {page === 'abilities' && <ScoreCalculations {...props} />}
      {page === 'equipment' && <EquipmentTab {...props} />}
    </div>
    </RichCtx.Provider>
  )
}

// ---------- pages ----------

interface Entry { id: string; name: string; description?: string; features: Feature[]; book?: string; page?: number | string; link?: string; switchedOff?: boolean; replacedBy?: string[] }

function EntryPicker({ items, onSelect, facts, current, blocked }: {
  items: Record<string, Entry>
  onSelect: (id: string) => void
  facts?: (id: string) => string[]
  current?: string
  /** why one can't be chosen */
  blocked?: (id: string) => string | undefined
}) {
  return (
    <div className="entry-grid">
      {offered(items, current).sort((a, b) => a.name.localeCompare(b.name)).map((it) => (
        <button key={it.id} className={`entry-card ${current === it.id ? 'on' : ''}`} disabled={!!blocked?.(it.id)} onClick={() => onSelect(it.id)}>
          <strong>{it.name}{it.switchedOff && <OffTag by={it.replacedBy?.map((id) => items[id]?.name ?? id)} />}</strong>
          {blocked?.(it.id) && <small className="err">{blocked(it.id)}</small>}
          {(it as { tags?: string[] }).tags?.length ? <span className="feat-tags">{(it as { tags?: string[] }).tags!.map((t) => <span key={t} className="tag subtle">{t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</span>)}</span> : null}
          {facts && <small className="facts">{facts(it.id).join(' · ')}</small>}
          {it.description && <span className="desc"><RichText text={it.description} /></span>}
          <SourceSuffix book={it.book} page={it.page} link={it.link} />
          <small className="feat-names">{[...new Set(it.features.filter((f) => !f.hidden).map((f) => f.name))].join(', ')}</small>
        </button>
      ))}
    </div>
  )
}

function EntryHeader({ title, description, facts, onChange, changeLabel, onRemove, removeLabel, book, page, lock, link, off }: {
  title: string; description?: string; facts?: string[]; onChange: () => void; changeLabel: string; onRemove?: () => void; removeLabel?: string
  book?: string; page?: number | string; lock?: string; link?: string; off?: boolean
}) {
  const { locked, setLocked } = useLock()
  return (
    <section className="card entry-head">
      <div className="row between">
        <h1>{title}{off && <OffTag />}</h1>
        <div className="row tight">
          <div className={`lock-group ${lock && locked ? 'locked' : ''}`}>
            <button onClick={() => { onChange(); setLocked(true) }} disabled={!!lock && locked}>{changeLabel}</button>
            {onRemove && <button className="danger" onClick={() => { onRemove(); setLocked(true) }} disabled={!!lock && locked}>{removeLabel}</button>}
          </div>
          {lock && <HoldLock locked={locked} setLocked={setLocked} what={lock} />}
        </div>
      </div>
      {facts && facts.length > 0 && <div className="facts">{facts.map((f) => <span key={f}>{f}</span>)}</div>}
      {description && <div className="entry-desc"><RichDoc text={description} /></div>}
      <SourceSuffix book={book} page={page} link={link} />
    </section>
  )
}

function SimplePage(props: TabProps & {
  kind: string
  items: Record<string, Entry>
  selected?: string
  prefix: (id: string) => string
  onSelect: (id: string | undefined) => void
  facts?: (id: string) => string[]
}) {
  const { items, selected, onSelect, facts, kind } = props
  const [picking, setPicking] = useState(false)
  const cur = selected ? items[selected] : undefined
  if (!cur || picking) {
    return (
      <section className="card">
        <h2>Choose a {kind}</h2>
        <EntryPicker items={items} facts={facts} current={selected} onSelect={(id) => { onSelect(id); setPicking(false) }} />
        {cur && <button className="mt" onClick={() => setPicking(false)}>Cancel</button>}
      </section>
    )
  }
  return (
    <>
      <EntryHeader title={cur.name} description={cur.description} facts={facts?.(cur.id)} book={cur.book} page={cur.page} link={cur.link} off={cur.switchedOff}
        onChange={() => setPicking(true)} changeLabel={`Change ${kind}`} />
      <section className="card">
        <h2>Traits</h2>
        {cur.features.filter((f) => !f.hidden && props.comp.requiresOk(f.requires)).map((f) => (
          <FeatureCard key={f.name} {...props} feature={f} fkey={featureKey(props.prefix(cur.id), f)} book={cur.book} source={cur.name} link={featureLink(cur.link, f, false)} />
        ))}
      </section>
    </>
  )
}

const speciesFacts = (s: SpeciesDef, reg: TabProps['reg'], comp: TabProps['comp']) => [
  `Creature type: ${s.creatureType ?? 'Humanoid'}`,
  s.size && `Size: ${s.size}${s.sizeNote ? ` (${comp.units.sizeText(s.sizeNote)})` : ''}`,
  `Speed: ${comp.units.distance(s.speed ?? 30)}`,
  s.languages?.length && `Languages: ${s.languages.map((l) => languageName(slug(l), reg)).join(', ')}`,
].filter(Boolean) as string[]

function SpeciesPage(props: TabProps) {
  const { char, update, reg, comp } = props
  const [picking, setPicking] = useState(false)
  const cur = char.speciesId ? reg.species[char.speciesId] : undefined
  if (!cur || picking) {
    return (
      <section className="card">
        <h2>Choose a species</h2>
        <EntryPicker items={reg.species} facts={(id) => speciesFacts(reg.species[id], reg, comp).slice(0, 3)} current={char.speciesId}
          onSelect={(id) => { update((c) => ({ ...c, speciesId: id })); setPicking(false) }} />
        {cur && <button className="mt" onClick={() => setPicking(false)}>Cancel</button>}
      </section>
    )
  }
  const details = Object.entries(cur.details ?? {})
  const readUrl = refUrl(reg, cur.book, cur.link)
  return (
    <>
      <EntryHeader title={cur.name} description={cur.description} facts={speciesFacts(cur, reg, comp)} book={cur.book} page={cur.page} link={cur.link} off={cur.switchedOff}
        onChange={() => setPicking(true)} changeLabel="Change species" lock="species" />

      {(cur.lore || details.length > 0) && (
        <section className="card species-details">
          <div className="card-head">
            <h2>Details</h2>
            {readUrl && <a className="ext-link" href={readUrl} target="_blank" rel="noreferrer">{cur.name} on D&D Beyond ↗</a>}
          </div>
          <div className="details-grid">
            <dl className="details-list">
              <div><dt>Creature type</dt><dd>{cur.creatureType ?? 'Humanoid'}</dd></div>
              {cur.size && <div><dt>Size</dt><dd>{sizesOf(cur).length > 1 && char.speciesId === cur.id ? sizeOf(char, reg) : cur.size}{cur.sizeNote && <span className="muted"> · {comp.units.sizeText(cur.sizeNote)}</span>}</dd></div>}
              <div><dt>Speed</dt><dd>{comp.units.distance(cur.speed ?? 30)}</dd></div>
              {details.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{/^height$/i.test(k) ? comp.units.sizeText(v) : <RichText text={v} />}</dd></div>)}
            </dl>
            {cur.lore && (
              <div className="lore">
                {cur.lore.split(/\n\s*\n/).map((para, i) => <p key={i}><RichText text={para.trim()} /></p>)}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="card">
        <h2>Traits</h2>
        {[...[sizeFeature(cur)].filter((f) => !!f), ...cur.features].filter((f) => !f.hidden && comp.requiresOk(f.requires)).map((f) => (
          <FeatureCard key={f.name} {...props} feature={f} fkey={featureKey(`species:${cur.id}`, f)} book={cur.book} source={cur.name} link={featureLink(cur.link, f, false)} />
        ))}
      </section>

    </>
  )
}

/** 2024 rules: languages come from character origin, not species — Common plus two standard languages. */
function LanguagesCard(props: TabProps) {
  const { reg, comp } = props
  const langFeature = reg.rules.features?.find((f) => f.id === 'languages')
  if (!langFeature) return null
  const known = [...comp.proficiencies].filter((p) => p.startsWith('language.')).map((p) => languageName(p.slice(9), reg))
  return (
    <section className="card">
      <h2>Languages</h2>
      <FeatureCard {...props} feature={langFeature} fkey={featureKey('rules', langFeature)} source="Core rules" />
      <p className="muted small">You know: {known.join(', ') || 'none yet'}</p>
    </section>
  )
}

function ClassPage(props: TabProps) {
  const { char, update, reg, comp } = props
  const [picking, setPicking] = useState<'change' | 'add' | null>(null), [view, setView] = useState('')
  const st = settingsOf(char, reg), most = maxLevelOf(st, reg), xpMode = st.advancement === 'xp'
  const taken = classesOf(char).filter((k) => reg.classes[k.id])
  const mine = taken.find((k) => k.id === view) ?? taken[0], cls = mine && reg.classes[mine.id]
  const score = (a: string) => comp.stat(`score.${a}`)
  // no more Hit Points than the classes it has now give
  const keepHp = (c: Character): Character => (c.hp.current === null ? c : { ...c, hp: { ...c.hp, current: Math.min(c.hp.current, compute(c, reg).stat('hp')) } })
  const classFacts = (id: string) => {
    const c = reg.classes[id], needs = st.options.multiclass !== false && st.options.multiclassRequire !== false && needsText(c, st, reg)
    return [`Hit die d${c.hitDie}`, c.savingThrows && givesSaves(!mine || (picking !== 'add' && mine.starting), st) && `Saves: ${c.savingThrows.map((s) => s.toUpperCase()).join(', ')}`, picking === 'add' && needs && `Needs ${needs}`].filter(Boolean) as string[]
  }

  if (!cls || picking === 'change') {
    return (
      <section className="card">
        <h2>Choose a class</h2>
        <EntryPicker items={reg.classes} facts={classFacts} current={cls?.id}
          blocked={(id) => {
            if (!cls || id === cls.id || taken.length < 2) return undefined
            if (taken.some((k) => k.id === id)) return `Already has levels in ${reg.classes[id].name}.`
            return cantAdd(char, id, st, reg, score, cls.id)
          }}
          onSelect={(id) => { update((c) => keepHp(replaceClass(c, cls?.id, id, reg))); setView(id); setPicking(null) }} />
        {cls && <button className="mt" onClick={() => setPicking(null)}>Cancel</button>}
      </section>
    )
  }

  // a new class is a new level, unless there's none to gain now: then it's the last one
  const gains = xpMode ? levelsWaiting(char, st, reg) > 0 : char.level < most, newLevel = gains ? char.level + 1 : char.level
  const noRoom = !gains && char.level < 2 && 'It takes a character of level 2.'
  if (picking === 'add') {
    return (
      <section className="card">
        <h2>{gains ? `Add a class at level ${newLevel}` : `Take level ${newLevel} in a new class`}</h2>
        <EntryPicker items={Object.fromEntries(Object.entries(reg.classes).filter(([id]) => !taken.some((k) => k.id === id)))} facts={classFacts}
          blocked={(id) => cantAdd(char, id, st, reg, score)}
          onSelect={(id) => { update((c) => (gains ? toLevel(c, c.level + 1, reg, id) : setLevelClass(c, c.level, id, reg))); setView(id); setPicking(null) }} />
        <button className="mt" onClick={() => setPicking(null)}>Cancel</button>
      </section>
    )
  }

  const level = mine.level, order = levelOrder(char)
  const changeLevel = async (lv: number, id: string) => {
    const rolled = st.hpMode !== 'fixed' && st.hpRolls[lv - 2] != null && reg.classes[id].hitDie !== reg.classes[order[lv - 1]]?.hitDie
    if (rolled && !await ask({ title: `Take level ${lv} as ${reg.classes[id].name}?`, yes: 'Change it', body: <p>Its hit points were {st.hpMode === 'rolled' ? 'rolled' : 'entered'} for another Hit Die, so they'll be cleared.</p> })) return
    update((c) => setLevelClass(c, lv, id, reg))
  }
  const remove = async () => {
    const levels = `${level} level${level === 1 ? '' : 's'}`
    if (await ask({ title: `Remove ${cls.name}?`, yes: `Remove ${cls.name}`, danger: true,
      body: <p>{xpMode ? `Its ${levels} will be in the class before instead.` : `Its ${levels} go, so the character will be level ${char.level - level}.`}</p> })) { update((c) => keepHp(removeClass(c, cls.id, reg, xpMode))); setView('') }
  }
  const subLevel = cls.subclassLevel ?? 3
  const sub = mine.subclassId ? reg.subclasses[mine.subclassId] : undefined
  // a class that replaces another, or is offered with it, has its subclasses too
  const subclasses = offered(reg.subclasses, mine.subclassId).filter((s) => s.class === cls.id || (!!s.class && (s.class === cls.replaces || s.class === cls.alongside)))
  // the levels the other classes have can't be this one's
  const levels = Array.from({ length: Math.max(level, most - (char.level - level)) }, (_, i) => i + 1)
  const { requiresOk } = comp.at(`class:${cls.id}`), ok = (f: Feature) => requiresOk(f.requires)
  const featuresAt = (lv: number) => [
    ...classFeatures(cls, mine.starting, st).filter((f) => (f.level ?? 1) === lv && ok(f)).map((f) => ({ f, key: featureKey(`class:${cls.id}`, f), src: cls.name, book: cls.book, link: featureLink(cls.link, f, true) })),
    ...(sub ? sub.features.filter((f) => (f.level ?? subLevel) === lv && ok(f)).map((f) => ({ f, key: featureKey(`subclass:${sub.id}`, f), src: sub.name, book: sub.book, link: featureLink(sub.link, f, true) })) : []),
  ]
  const hpFirst = cls.hitDie
  const hpAfter = Math.floor(cls.hitDie / 2) + 1

  return (
    <>
      {(taken.length > 1 || st.options.multiclass !== false) && (
        <section className="card class-tabs">
          {taken.length > 1 && <div className="class-grid">{taken.map((k) => {
            const open = openCount(comp.choices.filter((c) => c.key.startsWith(`class:${k.id}/`) || (k.subclassId && c.key.startsWith(`subclass:${k.subclassId}/`))))
            const name = reg.classes[k.id].name
            return (
              <Fragment key={k.id}>
                <button className={`class-name ${k.id === cls.id ? 'on' : ''}`} aria-pressed={k.id === cls.id} onClick={() => setView(k.id)}><span>{name}</span> <b>{k.level}</b>{open > 0 && <span className="badge">{open}</span>}</button>
                <div className="class-levels" role="group" aria-label={`${name} levels`}>{order.map((id, i) => {
                  // a class's only level stays, as moving it would take the class away
                  const has = id === k.id, only = taken.find((x) => x.id === id)?.level === 1
                  const why = i === 0 ? 'Level 1 is in the starting class' : only ? `${reg.classes[id].name}'s only level. Use Remove class instead.` : undefined
                  return <button key={i} className={has ? 'on' : ''} aria-pressed={has} aria-label={`Level ${i + 1}: ${name}`} disabled={!has && !!why} title={has ? undefined : why ?? `Take level ${i + 1} as ${name}`}
                    onClick={() => { if (!has) void changeLevel(i + 1, k.id) }}>{i + 1}</button>
                })}</div>
              </Fragment>
            )
          })}</div>}
          {st.options.multiclass !== false && taken.length < Math.min(mostClasses(st), offered(reg.classes).length) && <button disabled={!!noRoom} title={noRoom || undefined} onClick={() => setPicking('add')}>+ Add a class</button>}
        </section>
      )}
      {classProblems(char, st, reg, score).map((p) => <section key={p} className="card warn">{p}</section>)}
      <EntryHeader title={cls.name} description={cls.description} book={cls.book} page={cls.page} link={cls.link} off={cls.switchedOff} facts={[
        ...classFacts(cls.id), mine.starting ? `HP: ${hpFirst} + Con at level 1, then ${hpAfter} + Con per level` : `HP: ${hpAfter} + Con per level`,
        `Current max HP: ${props.comp.stat('hp')}`,
      ]} onChange={() => setPicking('change')} changeLabel="Change class" onRemove={mine.starting ? undefined : () => void remove()} removeLabel="Remove class" lock="class" />
      <HitPointsCard {...props} />
      {cls.featureTable && <ClassTable name={cls.name} table={cls.featureTable} level={level} pb={taken.length > 1 ? undefined : (lv) => evaluate(props.reg.rules.formulas.proficiencyBonus ?? 2, (n) => (n === 'level' ? lv : 0))} />}

      {levels.filter((lv) => lv <= level).map((lv) => {
        const feats = featuresAt(lv)
        const showSub = lv === subLevel
        if (feats.length === 0 && !showSub) return null
        return (
          <section key={lv} className="card level-block">
            <h2 className="level-h"><span className="lv">Level {lv}</span></h2>
            {showSub && (
              <div className={`feature-card ${sub ? '' : 'needs'}`}>
                <div className="feature-head">
                  <strong>{cls.subclassLabel ?? 'Subclass'}</strong>
                  {!sub && <span className="badge">1 to choose</span>}
                </div>
                <div className="feature-body">
                  <p>Choose a {(cls.subclassLabel ?? 'subclass').toLowerCase()} to specialise your {cls.name.toLowerCase()}.</p>
                  <div className="opt-chips">
                    {subclasses.map((s) => (
                      <button key={s.id} className={`opt-chip ${mine.subclassId === s.id ? 'on' : ''}`}
                        onClick={() => update((c) => setSubclass(c, cls.id, mine.subclassId === s.id ? undefined : s.id))}>
                        {s.name}{s.switchedOff && <OffTag by={s.replacedBy?.map((id) => reg.subclasses[id]?.name ?? id)} />}
                      </button>
                    ))}
                    {subclasses.length === 0 && <p className="muted">No subclasses found. Add a file to content/classes/{cls.id}/.</p>}
                  </div>
                  {sub && (
                    <div className="subclass-box">
                      <div className="subclass-box-head">
                        <strong>{sub.name}</strong>
                        <SourceSuffix book={sub.book} page={sub.page} link={sub.link} />
                      </div>
                      {sub.description && <div className="entry-desc"><RichDoc text={sub.description} /></div>}
                      <div className="sub-levels">
                        {[...new Set(sub.features.map((f) => f.level ?? subLevel))].sort((a, b) => a - b).map((lv) => (
                          <div key={lv} className={`sub-level ${lv > level ? 'future' : ''}`}>
                            <span className="lv">Level {lv}</span>
                            <span>{sub.features.filter((f) => (f.level ?? subLevel) === lv).map((f) => f.name).join(', ')}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            {feats.map(({ f, key, src, book, link }) => (
              <FeatureCard key={key} {...props} feature={f} fkey={key} tag={src !== cls.name ? src : undefined} book={book} source={src} link={link} />
            ))}
          </section>
        )
      })}

      {levels.length > level && (
        <section className="card later">
          <h2>Later levels</h2>
          {levels.filter((lv) => lv > level).map((lv) => {
            const feats = featuresAt(lv)
            const names = [...feats.map((x) => x.f.name), ...(lv === subLevel ? [cls.subclassLabel ?? 'Subclass'] : [])]
            if (names.length === 0) return null
            return (
              <details key={lv} className="later-row">
                <summary><span className="lv">Level {lv}</span><span>{names.join(', ')}</span></summary>
                <div className="later-body">
                  {lv === subLevel && (
                    <div className="feature-card">
                      <div className="feature-head">
                        <strong>{cls.subclassLabel ?? 'Subclass'}</strong>
                        <SourceSuffix book={cls.book} extra={cls.name} link={cls.link} />
                      </div>
                      <div className="feature-body">
                        <p>At this level you choose a {(cls.subclassLabel ?? 'subclass').toLowerCase()} to specialise your {cls.name.toLowerCase()}. Options:</p>
                        <div className="sub-options">
                          {subclasses.map((s) => (
                            <div key={s.id} className="sub-option">
                              <strong>{s.name}</strong>
                              {s.description && <span className="muted"> · <RichText text={s.description} /></span>}
                              <div className="muted small">{s.features.map((f) => `Lv ${f.level ?? subLevel}: ${f.name}`).join(' · ')}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  {feats.map(({ f, key, src, book, link }) => (
                    <FeatureCard key={key} {...props} feature={f} fkey={key} preview
                      tag={src !== cls.name ? src : undefined} book={book} source={src} link={link} />
                  ))}
                </div>
              </details>
            )
          })}
        </section>
      )}
    </>
  )
}

const HP_COLLAPSE_KEY = 'hpTableCollapsed'

function HitPointsCard({ char, update, reg, comp }: TabProps) {
  const [collapsed, setCollapsedState] = useState(() => localStorage.getItem(HP_COLLAPSE_KEY) === '1')
  const setCollapsed = (v: boolean) => { setCollapsedState(v); localStorage.setItem(HP_COLLAPSE_KEY, v ? '1' : '0') }
  const cls = char.classId ? reg.classes[char.classId] : undefined
  if (!cls) return null
  const st = settingsOf(char, reg)
  const setS = (patch: Partial<CharacterSettings>) => update((c) => patchSettings(c, reg, patch))
  // each level uses the Hit Die of the class it was taken in; i counts from level 2, as the rolls do
  const order = levelOrder(char), dieAt = (i: number) => reg.classes[order[i + 1]]?.hitDie ?? 0, avgAt = (i: number) => Math.floor(dieAt(i) / 2) + 1
  const pools = dicePools(char, reg), mixed = pools.length > 1, die = cls.hitDie, dice = pools.map((p) => (mixed ? `${p.max}d${p.die}` : `d${p.die}`)).join(' + ')
  const con = comp.stat('con')
  const rolledMode = st.hpMode === 'rolled'
  const modeText = st.hpMode === 'manual' ? 'Manual: type in the hit points gained at each level.'
    : st.hpMode === 'fixed'
      ? `Fixed: ${st.hpFixed.type === 'max' ? `maximum${mixed ? '' : ` (${die})`}` : st.hpFixed.type === 'number' ? `${st.hpFixed.value}` : `average${mixed ? '' : ` (${avgAt(-1)})`}`} every level.`
      : `Rolled${st.hpRoll.avgFloor ? ', never below average' : ''}${st.hpRoll.rerollBelow > 0 ? `, re-roll ${st.hpRoll.rerollBelow} or lower${st.hpRoll.rerollMax ? ` (up to ${st.hpRoll.rerollMax}×)` : ''}` : ''}.`
  const setRoll = (i: number, v: number | null, log: number[] | null = null) => {
    const rolls = [...st.hpRolls]
    const logs = [...st.hpRollLog]
    rolls[i] = v
    logs[i] = log
    setS({ hpRolls: rolls, hpRollLog: logs })
  }
  const rollAt = (i: number) => { const r = rollHitDieLog(st, dieAt(i)); setRoll(i, r.value, r.rolls) }
  // e.g. "rolled 1, re-rolled → 1, re-rolled → 7" or "rolled 3, raised to average 6"
  const explain = (i: number) => {
    const log = st.hpRollLog[i]
    const raw = st.hpRolls[i]
    if (raw == null) return ''
    const parts = log && log.length > 0 ? [`rolled ${log[0]}`, ...log.slice(1).map((v) => `re-rolled → ${v}`)] : [`rolled ${raw}`]
    if (st.hpRoll.avgFloor && raw < avgAt(i)) parts.push(`raised to average ${avgAt(i)}`)
    return parts.join(', ')
  }
  const missing = Array.from({ length: char.level - 1 }, (_, i) => i).filter((i) => st.hpRolls[i] == null)
  const adjust = st.hpAdjust
  const setAdjust = (list: CharacterSettings['hpAdjust']) => setS({ hpAdjust: list })

  return (
    <section className="card hp-card">
      <div className="card-head">
        <h2>Hit points</h2>
        <button className="link" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
          {collapsed ? 'Show table ▾' : 'Hide table ▴'}
        </button>
      </div>
      {collapsed ? (
        <div className="hp-summary">
          <span><span className="muted small">Hit die</span> <strong className="hit-die">{dice}</strong></span>
          <span><span className="muted small">Max HP</span> <strong className="hp-max" {...statTip(comp, 'hp', 'Hit Point maximum')}>{comp.stat('hp')}</strong></span>
          {rolledMode && missing.length > 0 && <span className="muted small">{missing.length} level{missing.length > 1 ? 's' : ''} not rolled yet</span>}
        </div>
      ) : (<>
      <p className="muted small"><strong className="hit-die">Hit {mixed ? 'dice' : 'die'}: {dice}</strong> · {modeText}</p>

      <table className="hp-table">
        <thead>
          <tr><th>Level</th><th>{rolledMode ? 'Roll' : st.hpMode === 'manual' ? 'Entered' : 'Hit die'}</th><th className="num">Hit die</th><th className="num">Con</th><th className="num">Gained</th><th className="num">Running total</th></tr>
        </thead>
        <tbody>
          {(() => {
            let running = 0
            return Array.from({ length: char.level }, (_, lv) => {
              const i = lv - 1
              const value = lv === 0 ? die : hpForLevel(st, dieAt(i), i)
              const raw = lv === 0 ? die : st.hpRolls[i]
              const pending = lv > 0 && rolledMode && raw == null
              running += value + con
              return (
                <tr key={lv} className={pending ? 'pending' : ''}>
                  <td><span className="lv">Level {lv + 1}</span>{mixed && <small className="muted"> {reg.classes[order[lv]]?.name} d{lv ? dieAt(i) : die}</small>}</td>
                  <td className="hp-action">
                    {lv === 0 ? <span className="muted small">maximum</span>
                      : st.hpMode === 'manual' ? (
                        <input type="number" min={1} max={dieAt(i)} placeholder={String(avgAt(i))} value={raw ?? ''}
                          onChange={(e) => setRoll(i, e.target.value === '' ? null : Math.max(1, Math.min(dieAt(i), +e.target.value)))} />
                      ) : rolledMode ? (
                        <>
                          <button onClick={() => rollAt(i)}>{raw == null ? 'Roll' : 'Re-roll'}</button>
                          <span className="muted small roll-log">{raw == null ? `not rolled (counts as ${avgAt(i)})` : explain(i)}</span>
                        </>
                      ) : <span className="muted small">{st.hpFixed.type === 'max' ? 'maximum' : st.hpFixed.type === 'number' ? 'set number' : 'average'}</span>}
                  </td>
                  <td className="num">{value}</td>
                  <td className="num">{signed(con)}</td>
                  <td className="num"><strong>{value + con}</strong></td>
                  <td className="num muted">{running}</td>
                </tr>
              )
            })
          })()}
          {adjust.map((a, i) => (
            <tr key={`adj${i}`} className="adjust-row">
              <td><span className="tag">Bonus</span></td>
              <td colSpan={3}>
                <input className="note" placeholder="Source (optional), e.g. Blessing of Health" value={a.note}
                  onChange={(e) => setAdjust(adjust.map((x, j) => j === i ? { ...x, note: e.target.value } : x))} />
              </td>
              <td className="num">
                <input type="number" value={a.amount} onChange={(e) => setAdjust(adjust.map((x, j) => j === i ? { ...x, amount: +e.target.value } : x))} />
              </td>
              <td className="num"><button className="danger" onClick={() => setAdjust(adjust.filter((_, j) => j !== i))}>✕</button></td>
            </tr>
          ))}
          {comp.contributions('hp').length > 0 && (
            <tr className="hp-section"><td colSpan={6}>From features and traits</td></tr>
          )}
          {comp.contributions('hp').map((c, i) => (
            <tr key={`fx${i}`} className="adjust-row from-features">
              <td><span className="tag">Feature</span></td>
              <td colSpan={3}>{c.source}</td>
              <td className="num"><strong>{signed(c.amount)}</strong></td>
              <td />
            </tr>
          ))}
          {st.hpBonus !== 0 && (
            <tr className="adjust-row">
              <td><span className="tag">Bonus</span></td>
              <td colSpan={3} className="muted small">Older bonus</td>
              <td className="num"><input type="number" value={st.hpBonus} onChange={(e) => setS({ hpBonus: +e.target.value })} /></td>
              <td />
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4}>
              <div className="row tight">
                <button onClick={() => setAdjust([...adjust, { amount: 0, note: '' }])}>+ Add bonus or penalty</button>
                {rolledMode && missing.length > 1 && (
                  <button onClick={() => {
                    const rolls = [...st.hpRolls]
                    const logs = [...st.hpRollLog]
                    for (const i of missing) { const r = rollHitDieLog(st, dieAt(i)); rolls[i] = r.value; logs[i] = r.rolls }
                    setS({ hpRolls: rolls, hpRollLog: logs })
                  }}>Roll all {missing.length} missing</button>
                )}
                <label className="inline">Override max HP
                  <input type="number" placeholder="Not set" value={st.hpOverride ?? ''} style={{ width: '6rem' }}
                    onChange={(e) => setS({ hpOverride: e.target.value === '' ? null : +e.target.value })} />
                </label>
              </div>
            </td>
            <td className="num" colSpan={2}><span className="muted small">Max HP </span><strong className="hp-max" {...statTip(comp, 'hp', 'Hit Point maximum')}>{comp.stat('hp')}</strong></td>
          </tr>
        </tfoot>
      </table>
      </>)}
    </section>
  )
}

function AbilitiesPage({ char, update, reg, comp }: TabProps) {
  const st = settingsOf(char, reg)
  const method = st.abilityMethod
  const pb = st.pointBuy
  const setScore = (id: string, v: number) => update((c) => ({ ...c, baseScores: { ...c.baseScores, [id]: v } }))
  const cost = (v: number) => pointCost(v, pb)
  const spent = reg.rules.abilities.reduce((n, a) => n + cost(char.baseScores[a.id] ?? pb.start), 0)
  const arr = st.standardArray
  // a value is available if the array holds it more times than other abilities already use it
  const available = (v: number, self: string) =>
    arr.filter((x) => x === v).length > reg.rules.abilities.filter((a) => a.id !== self && char.baseScores[a.id] === v).length
  const rollCfg = st.abilityRoll
  const drops = [rollCfg.dropLowest && `the lowest ${rollCfg.dropLowest}`, rollCfg.dropHighest && `the highest ${rollCfg.dropHighest}`].filter(Boolean).join(' and ')
  const rollText = `Roll ${rollCfg.count}d${rollCfg.die}${rollCfg.rerollBelow ? `, re-rolling ${rollCfg.rerollBelow} or lower${rollCfg.rerollMax ? ` up to ${rollCfg.rerollMax}×` : ' until higher'}` : ''}${drops ? `, drop ${drops}` : ''}.`
  const setS = (patch: Partial<CharacterSettings>) => update((c) => patchSettings(c, reg, patch))
  const label = { manual: 'Manual', rolled: 'Rolled', standard: 'Standard array', pointbuy: 'Point buy' }[method]

  return (
    <section className="card">
      <h2>Ability scores <span className="muted small method">{label}</span></h2>
      {method === 'pointbuy' && (
        <p className={spent > pb.budget ? 'err' : 'muted'}>Points spent: {spent} / {pb.budget} · scores start at {pb.start}, up to {pb.max}</p>
      )}
      {method === 'standard' && <p className="muted">Assign each value of {arr.join(', ')} once.</p>}
      {method === 'rolled' && (
        <RolledArrays st={st} rollText={rollText} abilities={reg.rules.abilities} setS={setS} colors={comp.colors}
          apply={(i) => update((c) => {
            const cs = settingsOf(c, reg)
            const arr = cs.rolledArrays[i]
            const baseScores = { ...c.baseScores }
            for (const ab of reg.rules.abilities) baseScores[ab.id] = arr.values[arr.assign?.[ab.id] ?? -1]?.total ?? 10
            return { ...patchSettings(c, reg, { chosenArray: i }), baseScores }
          })} />
      )}
      <div className="abilities-edit">
        {reg.rules.abilities.map((a) => {
          const base = char.baseScores[a.id] ?? 10
          const total = comp.stat(`score.${a.id}`)
          const canUp = base < pb.max && spent - cost(base) + cost(base + 1) <= pb.budget
          return (
            <div key={a.id} className="ability-edit" style={{ '--ab': comp.colors[a.id] } as React.CSSProperties}>
              <span className="abbr">{a.name}</span>
              {method === 'standard' ? (
                <select value={arr.includes(base) ? base : ''} onChange={(e) => setScore(a.id, +e.target.value)}>
                  <option value="">—</option>
                  {[...new Set(arr)].map((v) => <option key={v} value={v} disabled={!available(v, a.id) && base !== v}>{v}</option>)}
                </select>
              ) : method === 'pointbuy' ? (
                <div className="row tight">
                  <button disabled={base <= pb.start} onClick={() => setScore(a.id, Math.max(pb.start, base - 1))}>−</button>
                  <span className="pb">{base}</span>
                  <button disabled={!canUp} onClick={() => setScore(a.id, base + 1)}>+</button>
                </div>
              ) : method === 'rolled' ? (
                <span className="pb">{st.chosenArray != null ? base : '—'}</span>
              ) : (
                <input type="number" value={base} onChange={(e) => setScore(a.id, +e.target.value)} />
              )}
              {method === 'pointbuy' && <span className="muted small">cost {cost(base)}</span>}
              {total !== base && <span className="muted small">{signed(total - base)} from bonuses</span>}
              <span className="final"><span {...statTip(comp, `score.${a.id}`, `${a.name} score`)}>{total}</span> <small {...statTip(comp, a.id, `${a.name} modifier`, { bonus: true })}>({signed(comp.stat(a.id))})</small></span>
            </div>
          )
        })}
      </div>
      <div className="row">
        {method === 'standard' && <button onClick={() => update((c) => ({
          ...c, baseScores: Object.fromEntries(reg.rules.abilities.map((a, i) => [a.id, arr[i] ?? 10])),
        }))}>Fill in order</button>}
        {method === 'pointbuy' && <button onClick={() => update((c) => ({
          ...c, baseScores: Object.fromEntries(reg.rules.abilities.map((a) => [a.id, pb.start])),
        }))}>Reset to {pb.start}s</button>}
      </div>
    </section>
  )
}

function RolledArrays({ st, rollText, abilities, setS, apply, colors }: {
  st: CharacterSettings; rollText: string; abilities: { id: string; name: string; abbr?: string }[]; colors: Record<string, string>
  setS: (p: Partial<CharacterSettings>) => void; apply: (i: number) => void
}) {
  const rc = st.abilityRoll
  const arrays = st.rolledArrays
  const validCount = arrays.filter((a) => a.valid).length
  const canRoll = validCount < rc.arrays && !arrays.some((a) => !a.valid)
  const save = (list: RolledArray[], extra: Partial<CharacterSettings> = {}) => setS({ rolledArrays: list, ...extra })
  const roll = (replace?: number) => {
    const prev = replace != null ? arrays[replace] : undefined
    const next: RolledArray = rollArray(rc, abilities.length, (prev?.attempt ?? 0) + 1)
    if (prev) {
      const { history, ...old } = prev
      next.history = [...(history ?? []), old]
    }
    const list = [...arrays]
    if (replace != null) list[replace] = next; else list.push(next)
    save(list)
  }
  const setAssign = (i: number, valueIdx: number, abilityId: string) => {
    const arr = arrays[i]
    const assign = { ...(arr.assign ?? {}) }
    // one value per ability: picking an ability that's already used here swaps the two
    const prevAbility = Object.entries(assign).find(([, v]) => v === valueIdx)?.[0]
    const prevValue = abilityId ? assign[abilityId] : undefined
    if (prevAbility) delete assign[prevAbility]
    if (abilityId) {
      if (prevValue != null && prevAbility && prevAbility !== abilityId) assign[prevAbility] = prevValue
      assign[abilityId] = valueIdx
    }
    save(arrays.map((a, j) => (j === i ? { ...a, assign } : a)))
  }
  const abbr = (a: { id: string; abbr?: string }) => a.abbr ?? a.id.toUpperCase()
  // which attempt is being looked at for each array (undefined = the current one)
  const [viewing, setViewing] = useState<Record<number, number>>({})

  return (
    <div className="rolled-arrays">
      <div className="roll-groups-head">
        <span className="muted">{rollText}{rc.limitTotals && <> Arrays must total {rc.validMin}–{rc.validMax}{Math.max(abilities.length, rc.rollsPerArray) > abilities.length && (rc.totalOf === 'all' ? ' counting every score' : ` counting the highest ${abilities.length}`)}.</>}</span>
        <span className="grow" />
        <span className="muted small">Arrays: {validCount} / {rc.arrays}</span>
        <button className="good" disabled={!canRoll} onClick={() => roll()}>+ Roll array</button>
      </div>
      {arrays.length === 0 && <p className="muted small">No arrays yet.</p>}
      {arrays.map((current, i) => {
        const attempts = [...(current.history ?? []), current]
        const at = Math.min(viewing[i] ?? attempts.length - 1, attempts.length - 1)
        const arr = attempts[at]
        const old = at < attempts.length - 1
        const assign = old ? {} : (current.assign ?? {})
        const applied = st.chosenArray === i
        const complete = abilities.every((a) => assign[a.id] != null)
        return (
          <div key={i} className={`roll-group ${arr.valid ? '' : 'invalid'} ${applied ? 'applied' : ''}`}>
            <div className="roll-group-head">
              <strong>Array {i + 1}</strong>
              <span className={`count ${arr.valid ? 'done' : 'todo'}`}>{arr.values.length > abilities.length && rc.totalOf !== 'all' ? `Top ${abilities.length} total` : 'Total'} {arr.total}{arr.valid ? '' : ' · invalid'}</span>
              {applied && <span className="tag">Applied</span>}
              {attempts.length > 1 && (
                <span className="attempt-switch">
                  <button className="small-btn" disabled={at === 0} onClick={() => setViewing({ ...viewing, [i]: at - 1 })}>‹</button>
                  <span className="muted small">Attempt {at + 1} / {attempts.length}{old ? ' (invalid, view only)' : ''}</span>
                  <button className="small-btn" disabled={at === attempts.length - 1} onClick={() => setViewing({ ...viewing, [i]: at + 1 })}>›</button>
                </span>
              )}
            </div>
            {!arr.valid && !old && <p className="err small">This array totals {arr.total}, outside {rc.validMin}–{rc.validMax}, so it can't be used. Roll it again.</p>}
            <div className="roll-values">
              {arr.values.map((v, j) => {
                const owner = Object.entries(assign).find(([, x]) => x === j)?.[0] ?? ''
                return (
                  <div key={j} className="roll-value">
                    <span className="roll-total">{v.total}</span>
                    <span className="dice-chips">
                      {v.dice.map((d, k) => (
                        <span key={k} className={`chip ${d.kept ? '' : 'dropped'}`}
                          title={`${d.rolls.length > 1 ? `Rolled ${d.rolls.join(' → ')}` : `Rolled ${d.rolls[0]}`}${d.kept ? '' : ', dropped'}`}>
                          {d.rolls.at(-1)}{d.rolls.length > 1 && <sup>↻</sup>}
                        </span>
                      ))}
                    </span>
                    <select value={owner} disabled={!arr.valid || old} style={owner ? { color: colors[owner], borderColor: colors[owner] } : undefined} onChange={(e) => setAssign(i, j, e.target.value)}>
                      <option value="">--</option>
                      {abilities.map((a) => <option key={a.id} value={a.id}>{abbr(a)}{assign[a.id] != null && assign[a.id] !== j ? ' (swap)' : ''}</option>)}
                    </select>
                  </div>
                )
              })}
            </div>
            <div className="roll-group-actions">
              {old ? <button onClick={() => setViewing({ ...viewing, [i]: attempts.length - 1 })}>Back to latest attempt</button>
                : !arr.valid
                ? <button onClick={() => { roll(i); setViewing({ ...viewing, [i]: Infinity }) }}>Roll again</button>
                : <>
                  <button className="danger" disabled={Object.keys(assign).length === 0} onClick={() => save(arrays.map((a, j) => (j === i ? { ...a, assign: {} } : a)))}>Reset assignments</button>
                  <button className="good" disabled={!complete} onClick={() => apply(i)}>{applied ? 'Re-apply ability scores' : 'Apply ability scores'}</button>
                </>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

type Mod = { amount: number; note: string; dur?: Dur }

/** Bonuses grouped by where they come from: a header per group, one line per bonus. */
function BonusRows({ list }: { list: Contribution[] }) {
  const groups = new Map<string, Contribution[]>()
  for (const c of list) groups.set(c.group, [...(groups.get(c.group) ?? []), c])
  return <>{[...groups].map(([g, items]) => (
    <Fragment key={g}>
      <tr className="grp-row"><td>{g}</td><td className="num">{signed(items.reduce((n, c) => n + c.amount, 0))}</td></tr>
      {/* a single bonus is already described by its group line */}
      {items.length > 1 && items.map((c, i) => <tr key={i} className="src-row"><td>{c.label}</td><td className="num">({signed(c.amount)})</td></tr>)}
    </Fragment>
  ))}</>
}

/** Editable list of extra modifiers, each with an optional source note. */
/** A duration for a hand-set modifier or value: off ("lasts until removed") or N rounds / minutes / hours / days, counting down by itself. */
export function DurPick({ dur, onChange }: { dur?: Dur; onChange: (d?: Dur) => void }) {
  const [open, setOpen] = useState(false)
  const [n, setN] = useState(dur?.n ?? 1)
  const [unit, setUnit] = useState<DurUnit>(dur?.unit ?? 'day')
  if (!open) return (
    <span className="dur-pick">
      <button className={`linkish small dur-btn ${dur ? 'dur-on' : ''}`} onClick={() => setOpen(true)} title={dur ? `Lasts ${dur.n} ${dur.unit}${dur.n === 1 ? '' : 's'}: removed by itself when it runs out (it follows the clock: turns, rests and time passing all count)` : 'Give it a duration: it goes by itself when the time is up'}>
        ⏱ {dur ? durLeft(dur) : 'Until removed'}</button>
      {dur && <button className="link danger small" title="No time limit" onClick={() => onChange(undefined)}>✕</button>}
    </span>
  )
  return (
    <span className="dur-pick editing">
      ⏱ <input type="number" min={1} value={n} onChange={(e) => setN(Math.max(1, Math.floor(+e.target.value || 1)))} />
      <select value={unit} onChange={(e) => setUnit(e.target.value as DurUnit)}>
        {(['round', 'minute', 'hour', 'day'] as DurUnit[]).map((u) => <option key={u} value={u}>{u}{n === 1 ? '' : 's'}</option>)}
      </select>
      <button className="small good" onClick={() => { onChange(durOf(n, unit)); setOpen(false) }}>Set</button>
      <button className="linkish small" onClick={() => setOpen(false)}>Cancel</button>
    </span>
  )
}

export function ModRows({ mods, onChange, label, step = 1, fmt = signed }: { mods: Mod[]; onChange: (m: Mod[]) => void; label: string; /** new modifiers start at, and the arrows move by, this */ step?: number; /** how the total is written (e.g. in the unit setting) */ fmt?: (n: number) => string }) {
  return <>
    {mods.length > 1 && <tr><td>{label}</td><td className="num">{fmt(mods.reduce((n, m) => n + (m.amount || 0), 0))}</td></tr>}
    {mods.map((m, i) => (
      <tr key={i} className="mod-row">
        <td><input className="mod-note" placeholder="Source (optional)" value={m.note} onChange={(e) => onChange(mods.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
          <DurPick dur={m.dur} onChange={(d) => onChange(mods.map((x, j) => (j === i ? { ...x, dur: d } : x)))} /></td>
        <td className="num">
          <input type="number" step={step} value={m.amount} onChange={(e) => onChange(mods.map((x, j) => (j === i ? { ...x, amount: +e.target.value } : x)))} />
          <button className="link danger" title="Remove" onClick={() => onChange(mods.filter((_, j) => j !== i))}>✕</button>
        </td>
      </tr>
    ))}

    <tr className="add-row"><td colSpan={2}><button className="link" onClick={() => onChange([...mods, { amount: step, note: '' }])}>+ Add {label.toLowerCase().replace(/ \(.*\)$/, '').replace(/s$/, '')}</button></td></tr>
  </>
}

/** Like D&D Beyond's score calculations: base, bonuses by source, other modifiers, override, and the score maximum. */
function ScoreCalculations(props: TabProps) {
  return (
    <section className="card">
      <h2>Score calculations</h2>
      <div className="score-calcs">
        {props.reg.rules.abilities.map((a) => <AbilityCalc key={a.id} {...props} abilityId={a.id} />)}
      </div>
    </section>
  )
}

/** One ability's calculation: base, bonuses by source, other modifiers, override, and its maximum. */
export function AbilityCalc({ char, update, reg, comp, abilityId, bare }: TabProps & { abilityId: string; bare?: boolean }) {
  const a = reg.rules.abilities.find((x) => x.id === abilityId)!
  const adj = char.abilityAdjust ?? {}
  type Adj = NonNullable<Character['abilityAdjust']>
  const patch = (fn: (a: Adj) => Adj) => update((c) => ({ ...c, abilityAdjust: fn(c.abilityAdjust ?? {}) }))
  const othersOf = (id: string): Mod[] => [
    ...(adj.other?.[id] ? [{ amount: adj.other[id], note: '' }] : []), ...(adj.others?.[id] ?? []),
  ]
  const setOthers = (id: string, m: Mod[]) => patch((a) => ({ ...a, other: { ...(a.other ?? {}), [id]: 0 }, others: { ...(a.others ?? {}), [id]: m } }))
  const setMaxOthers = (id: string, m: Mod[]) => patch((a) => ({ ...a, maxOthers: { ...(a.maxOthers ?? {}), [id]: m } }))
  const setOverride = (kind: 'override' | 'maxOverride', id: string, v: number | null) =>
    patch((a) => ({ ...a, [kind]: { ...(a[kind] ?? {}), [id]: v } }))
  const baseMax = comp.evalF(reg.rules.formulas.abilityMax ?? 20)
  const base = char.baseScores[a.id] ?? 10
  const bonuses = comp.contributions(`score.${a.id}`)
  const bonus = bonuses.reduce((n, s) => n + s.amount, 0)
  const others = othersOf(a.id)
  const total = comp.stat(`score.${a.id}`)
  const max = comp.stat(`max.${a.id}`)
  const raw = base + bonus + others.reduce((n, m) => n + (m.amount || 0), 0)
  const maxBonuses = comp.contributions(`max.${a.id}`)
  return (
    <table className={`score-calc ${bare ? 'bare' : ''}`} style={{ '--ab': comp.colors[a.id] } as React.CSSProperties}>
      {!bare && <thead><tr><th colSpan={2}>{a.name}</th></tr></thead>}
      <tbody>
        <tr className="hl-row"><td>Total score</td><td className="num">{total}</td></tr>
        <tr className="hl-row"><td>Modifier</td><td className="num">{signed(comp.stat(a.id))}</td></tr>
        <tr><td>Base score</td><td className="num">{base}</td></tr>
        {bonuses.length > 0 && <tr><td>Bonus</td><td className="num">{signed(bonus)}</td></tr>}
        <BonusRows list={bonuses} />
        <ModRows label="Other modifiers" mods={others} onChange={(m) => setOthers(a.id, m)} />
        <tr><td>Override score</td><td className="num">
          <input type="number" placeholder="—" value={adj.override?.[a.id] ?? ''} onChange={(e) => setOverride('override', a.id, e.target.value === '' ? null : +e.target.value)} />
        {adj.override?.[a.id] != null && <DurPick dur={adj.overrideDur?.[a.id]} onChange={(d) => patch((x) => ({ ...x, overrideDur: { ...(x.overrideDur ?? {}), [a.id]: d! } }))} />}
        </td></tr>
        {raw > max && adj.override?.[a.id] == null && <tr className="cap-row"><td colSpan={2}>Capped at {max} (would be {raw})</td></tr>}

        <tr className="hl-row sub-head"><td>Maximum</td><td className="num">{max}</td></tr>
        <tr><td>Base maximum</td><td className="num">{baseMax}</td></tr>
        {maxBonuses.length > 0 && <>
          <tr><td>Bonus</td><td className="num">{signed(maxBonuses.reduce((n, s) => n + s.amount, 0))}</td></tr>
          <BonusRows list={maxBonuses} />
        </>}
        <ModRows label="Other modifiers" mods={adj.maxOthers?.[a.id] ?? []} onChange={(m) => setMaxOthers(a.id, m)} />
        <tr><td>Override maximum</td><td className="num">
          <input type="number" placeholder="—" value={adj.maxOverride?.[a.id] ?? ''} onChange={(e) => setOverride('maxOverride', a.id, e.target.value === '' ? null : +e.target.value)} />
        {adj.maxOverride?.[a.id] != null && <DurPick dur={adj.maxOverrideDur?.[a.id]} onChange={(d) => patch((x) => ({ ...x, maxOverrideDur: { ...(x.maxOverrideDur ?? {}), [a.id]: d! } }))} />}
        </td></tr>
      </tbody>
    </table>
  )
}

// ---------- features & choices ----------

function Grants({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null
  return <div className="grant-pills">{lines.map((g, i) => <span key={i} className="pill">{g}</span>)}</div>
}

function FeatureCard(props: TabProps & {
  feature: Feature; fkey: string; tag?: string; book?: string; source?: string; preview?: boolean; link?: string
}) {
  const { feature: f, fkey, reg, tag, book, source, preview, link } = props, comp = props.comp.at(fkey)
  const [raw, setRaw] = useState(false)
  const grants = describeFeature(f, reg, comp.evalF).map(comp.interp)
  const choices = comp.choices.filter((c) => (f.choices ?? []).some((ch) => c.key === `${fkey}/${ch.id}`))
  const open = openCount(comp.choices.filter((c) => c.key.startsWith(`${fkey}/`)))
  return (
    <div className={`feature-card ${open > 0 ? 'needs' : ''}`}>
      <div className="feature-head">
        <strong>{f.name}</strong>
        {tag && <span className="tag">{tag}</span>}
        <SourceSuffix book={book} page={f.page} extra={source} link={link} />
        <span className="spacer" />
        {hasFormulas(f.description) && (
          <button className={`raw-toggle ${raw ? 'on' : ''}`} onClick={() => setRaw(!raw)}
            title="Switch between your calculated numbers and the rule's original wording">
            {raw ? 'Raw text' : 'Calculated'}
          </button>
        )}
        {!preview && open > 0 && <span className="badge">{open} to choose</span>}
      </div>
      <div className="feature-body">
        {f.description && <div className="feat-desc"><AtFeature k={fkey}><RichDoc text={f.description} raw={raw} /></AtFeature></div>}
        <Grants lines={grants} />
        {preview
          ? (f.choices ?? []).map((ch) => <p key={ch.id} className="muted small">Choice: {ch.name ?? ch.id}{ch.choose && ch.choose > 1 ? ` (choose ${ch.choose})` : ''}</p>)
          : choices.map((ch) => <ChoiceBlock key={ch.key} {...props} ch={ch} />)}
      </div>
    </div>
  )
}

export function ChoiceBlock(props: TabProps & { ch: ResolvedChoice }) {
  // a feat's text and prerequisites go by the character's level, also when it's taken with a class's feature
  const feats = props.ch.options.some((o) => o.feat)
  return <AtFeature k={feats ? undefined : props.ch.key}><Choosing {...props} comp={feats ? props.comp.at() : props.comp.at(props.ch.key)} /></AtFeature>
}
function Choosing(props: TabProps & { ch: ResolvedChoice }) {
  const { ch, update, reg, comp } = props
  const n = ch.choice.choose ?? 1
  const dup = !!ch.choice.allowDuplicates
  // picks unlocked by level: when the next ones come
  const next = ch.choice.levels ? [...ch.choice.levels].sort((a, b) => a - b).slice(n) : [], later = next.length ? `${next.filter((l) => l === next[0]).length}${n ? " more" : ""} at ${ch.choice.levelsBy === 'character' || (!ch.choice.levelsBy && !/^(class|subclass):/.test(ch.key)) ? '' : 'class '}level ${next[0]}` : ''
  const compact = ch.choice.from === 'skills' || ch.choice.from === 'abilities' || ch.choice.from === 'languages' || ch.choice.from === 'spells'

  const setSel = (sel: string[]) => update((c) => {
    // drop nested selections under this choice so they don't linger after a change
    const choices = Object.fromEntries(Object.entries(c.choices).filter(([k]) => !k.startsWith(`${ch.key}/`)))
    choices[ch.key] = sel
    return noteSwap({ ...c, choices }, ch.choice, ch.key, ch.selected, sel)
  })
  // a pick that can only be swapped now and then
  const locked = swapLock(props.char, ch.choice, ch.key)
  const toggle = (id: string) => {
    const count = ch.selected.filter((s) => s === id).length
    if (locked && count > 0) return
    if (locked && n === 1 && ch.selected.length) return
    if (n === 1) return setSel(count ? [] : [id])
    if (dup && count > 0 && ch.selected.length < n) return setSel([...ch.selected, id])
    if (count > 0) return setSel(ch.selected.filter((s) => s !== id))
    if (ch.selected.length < n) return setSel([...ch.selected, id])
  }

  // Proficiencies this choice would grant that the character already has from somewhere else
  // (another choice, a background, a second copy of a repeatable feat...) can't be picked again.
  const grantKind = ch.choice.grant === 'expertise' ? 'expertise' : 'proficiency'
  const haveElsewhere = new Set(comp.effects
    .filter((e) => !e.key || !(e.key === ch.key || e.key.startsWith(`${ch.key}/`)))
    .flatMap((e) => e.effect[grantKind] ?? []))
  const profPrefix = ch.choice.from === 'skills' ? 'skill.' : ch.choice.from === 'languages' ? 'language.' : null
  // an ability raised (or lowered) by one choice can't be the one another choice beside it changes: "+2 to one, +1 to a different one"
  const parent = ch.key.slice(0, ch.key.lastIndexOf('/')), scores = ch.choice.from === 'abilities' && !ch.choice.spellAbility
  const bySibling = new Set(scores ? comp.choices.filter((x) => x.key !== ch.key && x.key.slice(0, x.key.lastIndexOf('/')) === parent && x.choice.from === 'abilities' && !x.choice.spellAbility).flatMap((x) => x.selected) : [])
  const alreadyHave = (o: ChoiceOption) => (!!profPrefix && haveElsewhere.has(`${profPrefix}${o.id}`)) || bySibling.has(o.id ?? '')
  const optionDesc = (o: ChoiceOption) => o.description ?? (o.feat ? reg.feats[o.feat]?.description : undefined)
  const optionGrants = (o: ChoiceOption) => {
    // the description already explains the option; only describe mechanics when there isn't one
    if (optionDesc(o)) return []
    const lines = (o.effects ?? []).flatMap((e) => describeEffect(e, reg, comp.evalF))
    if (o.feat && reg.feats[o.feat]) lines.push(...reg.feats[o.feat].features.flatMap((f) => describeFeature(f, reg, comp.evalF)))
    if (o.option && reg.options[o.option]) lines.push(...reg.options[o.option].features.flatMap((f) => describeFeature(f, reg, comp.evalF)))
    lines.push(...(o.features ?? []).flatMap((f) => describeFeature(f, reg, comp.evalF)))
    // generated skill/ability options already say what they do in the description
    return compact ? [] : lines.map(comp.interp)
  }

  const children = (i: number) => comp.choices.filter((c) => {
    const pre = `${ch.key}/${i}/`
    if (!c.key.startsWith(pre)) return false
    const rest = c.key.slice(pre.length).split('/')
    return rest.length === 1 || (rest[0] === 'feat' && rest.length === 3)
  })

  const nested = ch.selected.map((_, i) => children(i).map((c) => (
    <div key={c.key} className="nested"><ChoiceBlock {...props} ch={c} /></div>
  )))

  // Nothing to decide (e.g. the Soldier's Origin feat is always Savage Attacker): show what's granted, no toggles.
  const fixed = !dup && !ch.choice.unlimited && ch.options.length > 0 && ch.options.length <= n
  if (fixed) {
    return (
      <div className="choice granted">
        <div className="choice-label"><span>{ch.choice.name ?? 'Granted'}</span><span className="count done">Granted</span></div>
        {ch.options.map((o) => {
          const ft = o.feat ? reg.feats[o.feat] : undefined
          if (ft) return <div key={o.id} className="feat-chosen"><FeatDetail ft={ft} reg={reg} comp={comp} met={featMet(ft, comp)} /></div>
          const desc = optionDesc(o)
          const grants = optionGrants(o)
          return (
            <div key={o.id} className="granted-item">
              <strong>{o.name}</strong>
              {desc && <span className="muted"> · <RichText text={desc} /></span>}
              {grants.length > 0 && <div className="opt-grants">{grants.map((g, i) => <span key={i} className="pill">{g}</span>)}</div>}
            </div>
          )
        })}
        {nested}
      </div>
    )
  }

  // none unlocked yet: say when they come
  if (n === 0) return <div className="choice">
    <div className="choice-label"><span>{ch.choice.name ?? 'Choose'}</span><span className="muted small">{later}</span></div>
    {ch.choice.description && <div className="choice-desc entry-desc"><RichDoc text={ch.choice.description} /></div>}</div>
  return (
    <div className={`choice ${ch.selected.length < n && !ch.choice.unlimited ? 'open' : ''}`}>
      <div className="choice-label">
        <span>{ch.choice.name ?? 'Choose'}</span>
        {locked && <small className="muted">{locked}</small>}<span className={`count ${ch.selected.length < n && !ch.choice.unlimited ? 'todo' : 'done'}`}>{ch.selected.length}{ch.choice.unlimited ? '' : `/${n}`}{dup ? ' · can repeat' : ''}</span>
        {later && <span className="muted small">{later}</span>}
      </div>
      {ch.choice.description && <div className="choice-desc entry-desc"><RichDoc text={ch.choice.description} /></div>}
      {ch.choice.from === 'feats' && ch.options.length > 1 ? (
        <FeatPicker options={ch.options} selected={ch.selected} max={n} onToggle={toggle} reg={reg} comp={comp}
          skipsDm={ch.choice.skipsDm} allowDm={reg.campaign ? undefined : (id) => update((c) => ({ ...c, settings: { ...c.settings, dmAllows: [...new Set([...(c.settings?.dmAllows ?? []), id])] } as typeof c.settings }))} />
      ) : (
      <div className={compact ? 'opt-chips' : 'opt-grid'}>
        {ch.options.map((o) => {
          const count = ch.selected.filter((s) => s === o.id).length
          const on = count > 0
          const full = !on && ch.selected.length >= n && n > 1
          const desc = optionDesc(o)
          const grants = optionGrants(o)
          // an option from a list can have a prerequisite: it can still be taken, after asking
          // an option from a list, or one written in the choice, with a prerequisite of its own
          const od = o.option ? reg.options[o.option] as unknown as FeatDef | undefined : o.prerequisiteCheck || o.prerequisite ? { prerequisite: o.prerequisite, prerequisiteCheck: o.prerequisiteCheck } as FeatDef : undefined
          const unmet = !!od && !featMet(od, comp)
          const take = async () => { if (unmet && !on && !await ask({ title: `Take ${o.name} anyway?`, yes: 'Take it', body: <p>Its prerequisite isn't met: {od!.prerequisite}.</p> })) return; toggle(o.id!) }
          return compact ? (
            <button key={o.id} className={`opt-chip ${on ? 'on' : ''} ${alreadyHave(o) && !on ? 'have' : ''}`}
              disabled={full || (alreadyHave(o) && !on)}
              title={alreadyHave(o) && !on ? (bySibling.has(o.id ?? '') ? 'Already changed by another choice here' : `You already have ${grantKind === 'expertise' ? 'expertise' : 'proficiency'} in ${o.name}`) : desc}
              onClick={() => toggle(o.id!)}>
              {o.name}{count > 1 && ` ×${count}`}{alreadyHave(o) && !on && <span className="have-mark"> ✓</span>}
            </button>
          ) : (
            <button key={o.id} className={`opt-card ${on ? 'on' : ''} ${unmet ? 'unmet' : ''}`} disabled={full} onClick={() => void take()}>
              <span className="opt-head"><strong>{o.name}{count > 1 && ` ×${count}`}</strong><span className="opt-tick" /></span>
              {od?.prerequisite && <span className={`feat-prereq ${unmet ? 'unmet' : ''}`}><span className="muted">Prerequisite:</span> {od.prerequisite}{unmet && ' (not met)'}</span>}
              {desc && <span className="opt-desc"><RichText text={desc} /></span>}
              {grants.length > 0 && <span className="opt-grants">{grants.map((g, i) => <span key={i} className="pill">{g}</span>)}</span>}
            </button>
          )
        })}
      </div>
      )}
      {compact && ch.selected.length > 0 && (
        <div className="chosen-desc">
          {[...new Set(ch.selected)].map((id) => ch.options.find((o) => o.id === id)).filter(Boolean).map((o) => (
            <small key={o!.id} className="muted block">{o!.name}: <RichText text={o!.description} /></small>
          ))}
          {dup && <button className="link" onClick={() => setSel([])}>Clear</button>}
        </div>
      )}
      {nested}
    </div>
  )
}

/** The book's class table: one row per level, your level and below highlighted. Starts open; folds away. */
function ClassTable({ name, table, level, pb }: { name: string; table: { columns: string[]; rows: (string | number)[][] }; level: number; /** left out with several classes: it goes by the character's level, not this one */ pb?: (lv: number) => number }) {
  return (
    <details className="card class-table" open>
      <summary><h2>{name} Features</h2></summary>
      <div className="class-table-wrap">
        <table>
          <thead><tr><th>Level</th>{pb && <th>Proficiency Bonus</th>}<th className="ct-feats">Class Features</th>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {table.rows.map(([lv, feats, ...vals]) => (
              <tr key={lv} className={Number(lv) === level ? 'ct-now' : Number(lv) > level ? 'ct-future' : ''}>
                <td>{lv}</td>{pb && <td>{signed(pb(Number(lv)))}</td>}<td className="ct-feats">{feats}</td>{vals.map((v, i) => <td key={i}>{v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
