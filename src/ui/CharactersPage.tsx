import { useState, type ReactNode } from 'react'
import type { Character, Registry } from '../engine/types'
import { campaignOf, useCampaigns } from '../online/campaigns'
import { leaveCampaign } from '../online/party'
import { askLeave } from './askLeave'
import { Link } from './Link'
import { usePicture } from './usePicture'
import { useTask } from './useTask'

/** "Human | Fighter / Champion" */
export function whatOf(c: Character, reg: Registry) {
  const cls = c.classId && reg.classes[c.classId]?.name, sub = c.subclassId && reg.subclasses[c.subclassId]?.name
  return [c.speciesId && reg.species[c.speciesId]?.name, cls && (sub ? `${cls} / ${sub}` : cls)].filter(Boolean).join(' | ')
}

/** The character's picture, name, level and class. */
export function CharacterFace({ char, reg }: { char: Character; reg: Registry }) {
  const pic = usePicture(char.portrait?.img), what = whatOf(char, reg)
  return (
    <span className="cc-face">
      {pic && <span className="cc-back" style={{ backgroundImage: `url("${pic}")` }} />}
      <span className="cc-pic">{pic ? <img src={pic} alt="" /> : [...char.name.trim()][0]?.toUpperCase() ?? '?'}</span>
      <span className="cc-text"><strong>{char.name || 'No name'}</strong><small>{[`Level ${char.level}`, what || 'No class yet'].join(' | ')}</small></span>
    </span>
  )
}

export function CharacterCard({ char, reg, children }: { char: Character; reg: Registry; children?: ReactNode }) {
  const campaign = campaignOf(char.id, useCampaigns())
  return (
    <article className="char-card">
      <Link to={['characters', char.id, 'sheet']} className="cc-top" title={`Open ${char.name}'s sheet`}>
        <CharacterFace char={char} reg={reg} />
      </Link>
      {campaign && <div className="cc-camp"><Link to={['campaigns', campaign.id]} className="button cc-go" title={`Open ${campaign.name}`}><small>Campaign</small><strong>{campaign.name}</strong><span aria-hidden>›</span></Link>{children && <Leave char={char} name={campaign.name} />}</div>}
      <div className="card-acts">
        <Link to={['characters', char.id, 'sheet']}>View</Link>
        <Link to={['characters', char.id, 'build']}>Edit</Link>
        {children}
      </div>
    </article>
  )
}

function Leave({ char, name }: { char: Character; name: string }) {
  const online = useCampaigns().ids[char.id], t = useTask()
  if (!online) return null
  const leave = async (id: string) => { if (await askLeave(char.name, name)) void t.run(() => leaveCampaign(id)) }
  return <button className="danger" disabled={t.busy} title={t.error || undefined}
    onClick={() => void leave(online)}>{t.busy ? 'Leaving…' : t.error ? "Couldn't leave. Try again" : 'Leave'}</button>
}

const SORTS = { newest: 'Newest first', oldest: 'Oldest first', name: 'Name', level: 'Level' }

export function CharactersPage({ chars, regFor, create, importChar, copy, exportChar, remove }: {
  chars: Character[]; regFor: (c: Character) => Registry; create: () => void; importChar: (f: File) => void
  copy: (c: Character) => void; exportChar: (c: Character) => void; remove: (c: Character) => void
}) {
  const [find, setFind] = useState(''), party = useCampaigns()
  const [sort, setSort] = useState<keyof typeof SORTS>(() => { const s = localStorage.getItem('dndb.chars.sort'); return s && s in SORTS ? s as keyof typeof SORTS : 'newest' })
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = chars.filter((c) => { const text = `${c.name} level ${c.level} ${whatOf(c, regFor(c))} ${campaignOf(c.id, party)?.name ?? ''}`.toLowerCase(); return words.every((w) => text.includes(w)) })
  if (sort === 'newest') shown.reverse()
  if (sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'level') shown.sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))
  return (
    <div>
      <div className="page-head">
        <h1>My characters</h1>{chars.length > 0 && <span className="muted">{chars.length}</span>}<span className="spacer" />
        <label className="button">Import<input type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importChar(f); e.target.value = '' }} /></label>
        <button className="on" onClick={create}>Create a character</button>
      </div>
      {chars.length === 0 ? <section className="card empty"><p>No characters yet.</p><p className="muted">Create one, import one from a file, or sign in to get the ones you've saved online.</p></section> : <>
        <div className="list-tools">
          <input type="search" aria-label="Search your characters" placeholder="Search by name, level, class, species or campaign" value={find} onChange={(e) => setFind(e.target.value)} />
          <select aria-label="Sort by" value={sort} onChange={(e) => { setSort(e.target.value as keyof typeof SORTS); localStorage.setItem('dndb.chars.sort', e.target.value) }}>{Object.entries(SORTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        </div>
        {shown.length === 0 && <p className="muted">No character matches that.</p>}
        <div className="char-cards">{shown.map((c) => (
          <CharacterCard key={c.id} char={c} reg={regFor(c)}>
            <button onClick={() => copy(c)}>Copy</button>
            <button onClick={() => exportChar(c)}>Export</button>
            <button className="danger" onClick={() => remove(c)}>Delete</button>
          </CharacterCard>
        ))}</div>
      </>}
    </div>
  )
}
