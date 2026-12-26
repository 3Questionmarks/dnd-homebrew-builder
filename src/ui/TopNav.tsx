import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Page } from '../route'
import { SITE_NAME } from '../site'
import { useCampaigns } from '../online/campaigns'
import { HAS_ACCOUNTS } from '../online/config'
import { unread } from '../online/party'
import { useOnline } from '../online/session'
import { useNewReports } from '../online/reports'
import { Feedback } from './Feedback'
import { Flip } from './Flip'
import { Link } from './Link'
import { SECTIONS } from './RulesPage'
import { MuteButton } from './SoundSettings'

/** A twenty-sided die, the app's mark. */
export function D20({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" aria-hidden="true">
      <path d="M50 4 90 27v46L50 96 10 73V27Z" /><path d="M50 26 72 64H28Z" />
      <path d="M50 4v22M90 27 50 26 10 27M10 27l18 37M90 27 72 64M10 73l18-9M90 73l-18-9M50 96 28 64M50 96l22-32" />
    </svg>
  )
}

/** A menu under a button in the bar. With `beside`, a link of its own that the button sits next to. */
function Drop({ beside, label, say, current, children }: { beside?: ReactNode; label: ReactNode; say?: string; /** one of its pages is open */ current?: boolean; children: (close: () => void) => ReactNode }) {
  const [menu, setMenu] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    window.addEventListener('keydown', key); window.addEventListener('pointerdown', away)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', away) }
  }, [menu])
  return (
    <div className="nav-drop" ref={box}>
      {beside}
      <button className={beside ? undefined : 'nav-word'} aria-label={say} aria-expanded={menu} aria-current={current || undefined} onClick={() => setMenu(!menu)}>{label}</button>
      {menu && <div className="nav-menu">{children(() => setMenu(false))}</div>}
    </div>
  )
}
/** Go to a part of the page that's just been opened. */
const showPart = (part: string) => setTimeout(() => document.querySelector(part)?.scrollIntoView(), 50)

/** The bar on top of every page. */
export function TopNav({ page, errors }: { page: Page; /** mistakes in the homebrew files */ errors: number }) {
  const online = useOnline(), { campaigns } = useCampaigns(), reports = useNewReports()
  const news = online.phase === 'in' ? campaigns.reduce((n, c) => n + unread(c).length + (c.waiting ?? 0), 0) : 0
  // the sheet's corner widgets stay clear of the bar while it's on screen: --nav is how much of it is
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = bar.current!, set = () => document.documentElement.style.setProperty('--nav', `${Math.max(0, Math.round(el.getBoundingClientRect().bottom))}px`)
    const size = new ResizeObserver(set)
    size.observe(el); window.addEventListener('scroll', set, { passive: true })
    return () => { size.disconnect(); window.removeEventListener('scroll', set) }
  }, [])
  const bad = online.phase === 'in' && (online.sync === 'error' || online.sync === 'update')
  const tab = (to: Page, name: string, n = 0, title?: string) => <Link to={[to]} current={page === to} title={title}>{name}{n > 0 && <span className="badge">{n}</span>}</Link>
  return (
    <header className="topnav" ref={bar}>
      <div className="topnav-in">
        <Link to={['home']} className="brand" title="Home" current={page === 'home'}><D20 /><span>{SITE_NAME}</span></Link>
        <nav aria-label="Main">
          {tab('characters', 'My Characters')}
          {HAS_ACCOUNTS && tab('campaigns', 'My Campaigns', news)}
          <Drop beside={tab('rules', 'Rules')} label="▾" say="Browse the rules">{(close) => <><small>Browse</small>{SECTIONS.map((s) => <Link key={s.id} to={['rules', s.id]} onGo={close}>{s.name}</Link>)}</>}</Drop>
          {tab('homebrew', 'Homebrew', errors, errors ? 'There are mistakes in your content files' : undefined)}
          <Drop label={<>Other <span aria-hidden="true">▾</span></>} current={page === 'music' || page === 'host'}>{(close) => <>
            {HAS_ACCOUNTS && <Link to={['music']} current={page === 'music'} onGo={close}>My music</Link>}
            <Link to={['settings']} onGo={() => { close(); showPart('.rule-group[aria-label="Dice"]') }}>Dice looks</Link>
            <Link to={['host']} current={page === 'host'} onGo={close}>Host your own copy</Link>
            <Link to={['home']} onGo={() => { close(); showPart('.credits') }}>Credits</Link>
          </>}</Drop>
        </nav>
        <span className="spacer" />
        {HAS_ACCOUNTS && <Flip />}
        <nav aria-label="You" className="nav-you">
          {reports !== null && tab('reports', 'Reports', reports)}
          {HAS_ACCOUNTS && <Feedback />}
          <MuteButton />
          {tab('settings', 'Settings')}
          {HAS_ACCOUNTS && <Link to={['profile']} className="nav-profile" current={page === 'profile'} title={bad ? "Your characters aren't being saved online" : 'Profile and online saves'}>
            {online.user && online.phase === 'in' ? <><span className="face">{online.user.name[0].toUpperCase()}</span><span className="who">{online.user.name}</span></> : online.phase === 'starting' ? 'Signing in…' : 'Sign in'}{bad && <span className="badge">!</span>}
          </Link>}
        </nav>
      </div>
    </header>
  )
}
