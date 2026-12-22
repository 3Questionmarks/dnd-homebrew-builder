import { useState } from 'react'
import guide from '../../HOSTING.md?raw'
import { pieces, readGuide, type Block } from '../guide'
import { setupSql } from '../setupSql'
import { Link } from './Link'

// How to host your own copy of the site. The words are in HOSTING.md, which GitHub shows too.

const [intro, ...sections] = readGuide(guide)

export function HostPage() {
  return (
    <div className="host">
      <div className="page-head"><h1>{intro.title}</h1></div>
      <Blocks list={intro.blocks} />
      {sections.map((s) => <section className="card" key={s.title}><h2>{s.title}</h2><Blocks list={s.blocks} /></section>)}
    </div>
  )
}

/** In place of a page that needs a database, when site.config.ts has none. */
export function NoAccounts({ title }: { title: string }) {
  return (
    <section className="card account"><h2>{title}</h2>
      <p>This copy of the site has no accounts or campaigns. Your characters are saved in this browser, and you can export them to a file from <Link to={['characters']}>My Characters</Link>.</p>
      <p className="muted small">Is this your site? <Link to={['host']}>How to add a database</Link></p>
    </section>
  )
}

function Text({ text }: { text: string }) {
  return pieces(text).map((p, i) => 'href' in p ? <a key={i} href={p.href} target="_blank" rel="noreferrer">{p.text}</a>
    : p.kind === 'b' ? <strong key={i}>{p.text}</strong> : p.kind === 'code' ? <code key={i}>{p.text}</code> : p.text)
}

function Blocks({ list }: { list: Block[] }) {
  return list.map((b, i) => {
    switch (b.kind) {
      case 'p': return <p key={i}><Text text={b.text} /></p>
      case 'code': return <div className="host-code" key={i}><pre>{b.text}</pre><CopyButton get={async () => b.text}>Copy</CopyButton></div>
      case 'sql': return <p key={i}><CopyButton className="on" get={setupSql}>Copy the setup script</CopyButton></p>
      default: {
        const items = b.items.map((t) => <li key={t}><Text text={t} /></li>)
        return b.kind === 'ul' ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>
      }
    }
  })
}

function CopyButton({ get, className, children }: { get: () => Promise<string>; className?: string; children: string }) {
  const [said, setSaid] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(await get()); setSaid('Copied') } catch { setSaid("Couldn't copy") }
    setTimeout(() => setSaid(''), 2000)
  }
  return <button type="button" className={className} aria-live="polite" onClick={() => void copy()}>{said || children}</button>
}
