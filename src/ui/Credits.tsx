import { RUNE_VIDEO } from './spells/RuneSettings'
import { Icon, type IconName } from './Icon'
import { LICENCES, SOUND_CREDITS, SOUND_MAKER, sourceOf } from '../sound/credits'
import { ARTISTS, ICON_CREDITS, ICON_LICENCE, ICON_SITE, type Artist } from './iconCredits'

const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>

/** Who made each icon and sound, with links to where they're from. */
export function Credits() {
  const all = Object.entries(ICON_CREDITS) as [IconName, (typeof ICON_CREDITS)[IconName]][]
  return <>
    <section className="card credits">
      <h2>Spell texts</h2>
      <p>This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at <Out href="https://www.dndbeyond.com/srd">dndbeyond.com/srd</Out>. The SRD 5.2.1 is licensed under the <Out href="https://creativecommons.org/licenses/by/4.0/legalcode">Creative Commons Attribution 4.0 International License</Out>. Keyword marks were added.</p>
    </section>
    <section className="card credits">
      <h2>Spell writing</h2>
      <p>Spell symbols are drawn by <Out href={RUNE_VIDEO}>The Gorilla of Destiny's spell writing system</Out> ("How to Write Spells"), used with credit as they ask.</p>
    </section>
    <section className="card credits">
      <h2>Icon credits</h2>
      <p>All from <Out href={ICON_SITE}>game-icons.net</Out>, used under <Out href={ICON_LICENCE.url}>{ICON_LICENCE.name}</Out> and recoloured.</p>
      {(Object.keys(ARTISTS) as Artist[]).map((id) => {
        const { name, url } = ARTISTS[id]
        return <div key={id}>
          <h3>{url ? <Out href={url}>{name}</Out> : name}</h3>
          <ul>{all.filter(([, c]) => c.by === id).map(([icon, c]) => <li key={icon}><Icon name={icon} /><Out href={`${ICON_SITE}/1x1/${id}/${c.page}.html`}>{c.title}</Out></li>)}</ul>
        </div>
      })}
    </section>
    <section className="card credits">
      <h2>Sound credits</h2>
      <p>Mixed and edited from recordings by <Out href={SOUND_MAKER.url}>{SOUND_MAKER.name}</Out> and others, released under <Out href={LICENCES.cc0.url}>{LICENCES.cc0.name}</Out> unless marked.</p>
      <ul className="sound-credits">{Object.values(SOUND_CREDITS).map((c) => <li key={c.title}><span><strong>{c.title}</strong><br />{c.from.map((id, i) => {
        const { name, by, url, licence } = sourceOf(id)
        return <span key={id}>{i > 0 && ', '}<Out href={url}>{name}</Out>{by !== SOUND_MAKER.name && ` by ${by}`}{licence && <> (<Out href={LICENCES[licence].url}>{LICENCES[licence].name}</Out>)</>}</span>
      })}</span></li>)}</ul>
    </section>
  </>
}
