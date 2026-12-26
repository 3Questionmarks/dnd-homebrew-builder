import { Icon, type IconName } from './Icon'
import { packOf, SOUND_CREDITS, SOUND_LICENCE, SOUND_MAKER } from '../sound/credits'
import { ARTISTS, ICON_CREDITS, ICON_LICENCE, ICON_SITE, type Artist } from './iconCredits'

const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>

/** Who made each icon and sound, with links to where they're from. */
export function Credits() {
  const all = Object.entries(ICON_CREDITS) as [IconName, (typeof ICON_CREDITS)[IconName]][]
  return <>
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
      <p>Mixed from recordings by <Out href={SOUND_MAKER.url}>{SOUND_MAKER.name}</Out>, and a few by others on <Out href={packOf('open').url}>{packOf('open').name}</Out>, released under <Out href={SOUND_LICENCE.url}>{SOUND_LICENCE.name}</Out>.</p>
      <ul className="sound-credits">{Object.values(SOUND_CREDITS).map((c) => <li key={c.title}><span><strong>{c.title}</strong><br />{c.from.map((p, i) => { const { name, url } = packOf(p); return <span key={p}>{i > 0 && ', '}<Out href={url}>{name}</Out></span> })}</span></li>)}</ul>
    </section>
  </>
}
