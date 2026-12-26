import { useEffect, useRef, useState, type ReactNode } from 'react'
import { setStandard, useStandard } from '../engine/standard'
import { useCampaigns, type Campaign } from '../online/campaigns'
import { copySongs, mb, musicUse, SOUND_FILES, uploadSong, type Change, type Playlist, type Song, type Sort } from '../online/music'
import { useOnline } from '../online/session'
import { aboutOf, byOf, nameOf, newSongId, readLinks, songsFrom, timeOf, type Found } from '../music/links'
import { exactTime, type Loop } from '../music/loop'
import { anySong, inOrder, matches } from '../music/order'
import { videosIn } from '../music/players'
import { songKey } from '../music/prefs'
import { campaignShelf, useCampaignShelf, useOwnShelf, type Shelf } from '../music/shelf'
import { readTags } from '../music/tags'
import { ask } from './Ask'
import { Icon } from './Icon'
import { LoopEditor } from './LoopEditor'
import { UpNext } from './UpNext'
import { useSort } from './useSort'
import { useTask } from './useTask'

/** The campaign's playlists, for those who may change them. */
export function CampaignMusic({ campaign: c }: { campaign: Campaign }) {
  const s = useCampaignShelf(c)
  return s?.lists ? <><JukeboxOff /><Playlists s={s} lists={s.lists} /></> : <section className="card"><p className="muted">Loading…</p></section>
}
/** The player's own, which only they see and hear. */
export function MyMusic() {
  const own = useOwnShelf(), { phase } = useOnline(), off = useStandard()?.jukebox === false
  const s = own && off ? { ...own, may: { ...own.may, play: false, skip: false, pick: false, queue: false } } : own
  return <><h1>My music</h1><JukeboxOff />{s?.lists ? <Playlists s={s} lists={s.lists} /> : <section className="card"><p className="muted">{phase === 'in' ? 'Loading…' : 'Log in to have playlists of your own.'}</p></section>}</>
}

/** Why nothing is heard here. */
function JukeboxOff() {
  const std = useStandard()
  return std?.jukebox === false ? <p className="row wrap mu-off"><span>Your jukebox is off, so you won't hear any music.</span><button className="small" onClick={() => setStandard({ ...std, jukebox: true })}>Turn it on</button></p> : null
}

function Playlists({ s, lists }: { s: Shelf; lists: Playlist[] }) {
  const [at, setAt] = useState<string>(), [find, setFind] = useState(''), [tag, setTag] = useState<string>(), t = useTask()
  const tags = [...new Set(lists.flatMap((l) => l.tags ?? []))].sort((a, b) => a.localeCompare(b)), only = tag && tags.includes(tag) ? tag : undefined, narrowed = !!only || !!find.trim()
  const sorted = inOrder(lists), shown = sorted.filter((l) => (!only || l.tags?.includes(only)) && (matches(l, find) || anySong(l, find)))
  const sort = useSort(shown.map((l) => l.id), (ids) => t.run(() => s.order(ids))), list = lists.find((l) => l.id === (at ?? s.now?.list)) ?? sorted[0]
  return (
    <div className="music-page">
      <div>
        <section className="card"><h2>Playlists</h2>
          {lists.length > 0 && <input type="search" className="mu-find" aria-label="Search playlists and songs" placeholder="Search playlists and songs" value={find} onChange={(e) => setFind(e.target.value)} />}
          {tags.length > 0 && <div className="mu-tags">{tags.map((x) => <button key={x} className={`small ${x === only ? 'on' : ''}`} aria-pressed={x === only} onClick={() => setTag(x === only ? undefined : x)}>{x}</button>)}</div>}
          <div className="mu-lists" data-sorts>{sort.ids.map((id) => { const l = lists.find((x) => x.id === id); return l && (
            <div key={id} className="mu-list" {...sort.item(id)}>
              {s.full && !narrowed && sort.grip(id, l.name)}
              <button className={`mu-open ${l === list ? 'on' : ''}`} aria-pressed={l === list} onClick={() => setAt(id)}><span>{l.name}{l.hidden && <small className="mu-only"> only you</small>}</span><small>{l.songs.length}</small></button>
              {s.full && <button className={`mu-pin ${l.pinned ? 'pinned' : ''}`} aria-pressed={!!l.pinned} aria-label={`Favourite ${l.name}`} title={l.pinned ? 'Take out of favourites' : 'Add to favourites'} disabled={t.busy} onClick={() => void t.run(() => s.pin(id, !l.pinned))}><Icon name="dieStar" /></button>}
            </div>) })}</div>
          {narrowed && !shown.length && <p className="muted small">Nothing found.</p>}
          {t.error && <p className="err small" role="alert">{t.error}</p>}
          <NewList s={s} made={setAt} />
          <Room s={s} lists={lists} />
        </section>
        {s.now?.song && <section className="card"><UpNext s={s} /></section>}
      </div>
      {list && <OneList key={list.id} s={s} list={list} find={find} />}
    </div>
  )
}

/** What the uploads take up. */
function Room({ s, lists }: { s: Shelf; lists: Playlist[] }) {
  const [used, setUsed] = useState(0), { now, held, id } = s
  useEffect(() => { let over = false; musicUse(id, lists, [...(now?.song ? [now.song] : []), ...(now?.up ?? [])], held).then((n) => { if (!over) setUsed(n) }).catch(() => {}); return () => { over = true } }, [id, lists, now, held])
  return used > 0 ? <p className="muted small mt">Uploads: {mb(used)} of {mb(s.room)} MB</p> : null
}

/** Songs from links, with a YouTube playlist opened out into its videos. */
function useGather(artists: boolean) {
  const box = useRef<HTMLDivElement>(null), [say, setSay] = useState(''), [reading, setReading] = useState(false)
  const gather = async (found: Found[], whole: boolean) => {
    const links: Pick<Song, 'kind' | 'ref'>[] = [], notes: string[] = []
    try {
      for (const f of found) {
        if (f.list && (whole || !f.song)) {
          setReading(true); setSay('Opening the playlist…')
          await new Promise((r) => setTimeout(r, 50)) // until its box is on the page
          const ids = await videosIn(box.current!, f.list).finally(() => setReading(false))
          if (ids.length >= 200) notes.push('YouTube only gives the first 200 videos of a playlist.')
          links.push(...ids.map((ref) => ({ kind: 'youtube' as const, ref })))
        } else if (f.song) links.push(f.song)
      }
      const { songs, left } = await songsFrom(links, artists, (n) => setSay(links.length > 1 ? `Finding titles, ${n} of ${links.length}…` : 'Finding the title…'))
      if (left) notes.push(links.length === 1 ? "That can't be played here: it's private, removed, or its owner doesn't let it play on other sites." : `${left} left out: private, removed, or their owners don't let them play on other sites.`)
      setSay(notes.join(' '))
      return songs
    } catch (e) { setSay(''); throw e }
  }
  return { gather, setSay, status: <>{reading && <div ref={box} className="mu-reading" />}{say && <p className="muted small" role="status">{say}</p>}</> }
}

function NewList({ s, made }: { s: Shelf; made: (id: string) => void }) {
  const [text, setText] = useState(''), t = useTask(), { gather, status } = useGather(s.full)
  const f = readLinks(text).found[0], whole = f?.list ? f : null
  const create = async () => {
    const id = crypto.randomUUID()
    if (!whole) await s.save(id, null, { name: text.trim().slice(0, 80), songs: [] })
    else {
      const about = await aboutOf(`https://www.youtube.com/playlist?list=${whole.list}`)
      const songs = await gather([whole], true)
      if (!songs.length) return
      await s.save(id, null, { name: (about?.title || 'New playlist').slice(0, 80), songs })
    }
    setText(''); made(id)
  }
  return (
    <form className="mu-new" onSubmit={(e) => { e.preventDefault(); void t.run(create) }}>
      <label>New playlist<input value={text} disabled={t.busy} placeholder="A name, or a YouTube playlist link to import" onChange={(e) => setText(e.target.value)} /></label>
      <button className="on" disabled={t.busy || !text.trim()}>{t.busy ? 'One moment…' : whole ? 'Import' : 'Create'}</button>
      {status}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </form>
  )
}

function OneList({ s, list, find }: { s: Shelf; list: Playlist; find: string }) {
  const t = useTask(), [name, setName] = useState<string>(), now = s.now, { pick: picks, queue: queues } = s.may
  // before it was all in the database, the songs always had to be sent
  const save = (p: Partial<Change>) => t.run(() => s.save(list.id, list.version, { name: list.name, ...(s.full ? {} : { songs: list.songs }), ...p }))
  const [looping, setLooping] = useState<string>()
  const setLoop = (x: Song, loop?: Loop) => { const { loop: _, ...rest } = x; void save({ songs: list.songs.map((y) => (y === x ? { ...rest, ...(loop ? { loop } : {}) } : y)) }).then((ok) => { if (ok) setLooping(undefined) }) }
  const sort = useSort(list.songs.map((x) => x.id), (ids) => save({ songs: ids.flatMap((id) => list.songs.find((x) => x.id === id) ?? []) }))
  const remove = async () => {
    if (await ask({ title: `Delete ${list.name}?`, yes: 'Delete playlist', danger: true, body: <p>{list.songs.some((x) => x.kind === 'file') ? "Its uploaded songs are deleted too, unless they're in another playlist here." : "This can't be undone."}</p> })) void t.run(() => s.remove(list.id))
  }
  return (
    <section className="card">
      {name === undefined ? <div className="row wrap mu-head"><h2>{list.name}</h2><span className="spacer" />
        {picks && <button className="on" disabled={t.busy || !list.songs.length} onClick={() => void t.run(() => s.play(list.id))}><Icon name="play" /> Play</button>}
        <button onClick={() => setName(list.name)}>Rename</button><button className="danger" disabled={t.busy} onClick={() => void remove()}>Delete</button></div>
        : <form className="row wrap mu-head" onSubmit={(e) => { e.preventDefault(); void save({ name: name.trim() }).then((ok) => { if (ok) setName(undefined) }) }}>
          <input autoFocus className="grow" aria-label="Playlist name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /><button className="on" disabled={t.busy || !name.trim()}>Save</button><button type="button" onClick={() => setName(undefined)}>Cancel</button></form>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="mu-set">
        {list.fade !== undefined && <label className="mu-fade">Fade between songs<select value={list.fade} disabled={t.busy} onChange={(e) => void save({ fade: +e.target.value })}>{[...new Set([...FADES, list.fade])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n ? `${n} second${n === 1 ? '' : 's'}` : 'None'}</option>)}</select></label>}
        {list.sort && <label className="mu-fade">Order<select value={list.sort} disabled={t.busy} onChange={(e) => void save({ sort: e.target.value as Sort })}>{SORTS.filter(([id]) => id !== 'likes' || s.campaign).map(([id, say]) => <option key={id} value={id}>{say}</option>)}</select></label>}
        {list.mine && <label className="mu-fade">Who sees it<select value={list.hidden ? 'me' : 'all'} disabled={t.busy} onChange={(e) => void save({ hidden: e.target.value === 'me' })}><option value="all">Everyone who runs the music</option><option value="me">Only me</option></select></label>}
        <CopyTo s={s} list={list} />
      </div>
      {list.tags && <Tags key={list.version} tags={list.tags} busy={t.busy} save={(tags) => save({ tags })} />}
      {list.songs.length === 0 && <p className="muted">No songs yet.</p>}
      <ol className="mu-songs" data-sorts>{sort.ids.map((id) => { const x = list.songs.find((y) => y.id === id); return x && (
        <SongRow key={id} s={x} hit={!!find.trim() && matches(x, find)} sort={sort.item(id)} grip={(list.sort ?? 'custom') === 'custom' && sort.grip(id, nameOf(x))} votes={s.votes?.[songKey(x)]} artists={s.full} cur={now?.song?.id === id && now.list === list.id} busy={t.busy} play={picks ? () => void t.run(() => s.play(list.id, id)) : undefined} queue={queues ? () => void t.run(() => s.queue({ add: [{ ...x, id: newSongId() }] })) : undefined}
          edit={(p) => save({ songs: list.songs.map((y) => (y === x ? { ...y, ...p } : y)) })} remove={() => void save({ songs: list.songs.filter((y) => y !== x) })}
          loop={list.fade === undefined ? undefined : () => setLooping(looping === id ? undefined : id)} editor={looping === id && <LoopEditor folder={s.id} song={x} busy={t.busy} save={(l) => setLoop(x, l)} close={() => setLooping(undefined)} />} />
      ) })}</ol>
      <AddSongs s={s} list={list} />
    </section>
  )
}

/** Words to find a playlist by. */
function Tags({ tags, busy, save }: { tags: string[]; busy: boolean; save: (tags: string[]) => Promise<boolean> }) {
  const [text, setText] = useState(''), add = text.split(',').map((x) => x.trim()).filter((x, i, all) => x && ![...tags, ...all.slice(0, i)].some((y) => y.toLowerCase() === x.toLowerCase()))
  return (
    <form className="mu-tags" onSubmit={(e) => { e.preventDefault(); if (add.length) void save([...tags, ...add]) }}>
      {tags.map((x) => <span key={x} className="mu-tag">{x}<button type="button" aria-label={`Remove the tag ${x}`} title="Remove" disabled={busy} onClick={() => void save(tags.filter((y) => y !== x))}>×</button></span>)}
      {tags.length < 10 && <><input aria-label="New tag" placeholder="Add a tag" maxLength={30} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />{text.trim() && <button className="small on" disabled={busy || !add.length || tags.length + add.length > 10}>Add tag</button>}</>}
    </form>
  )
}

/** A copy for another campaign, or for the player's own, which can then go its own way. */
function CopyTo({ s, list }: { s: Shelf; list: Playlist }) {
  const t = useTask(), own = useOwnShelf(), { campaigns } = useCampaigns(), [done, setDone] = useState('')
  const to = [...(own ? [own] : []), ...campaigns.map(campaignShelf).filter((x) => x?.may.edit && x.full).map((x) => x!)].filter((x) => x.id !== s.id)
  if (!s.full || !to.length) return null
  const copy = (x: Shelf) => void t.run(async () => {
    setDone(''); await copySongs(s.id, x.id, list.songs)
    await x.save(crypto.randomUUID(), null, { name: list.name, songs: list.songs, fade: list.fade, tags: list.tags }); setDone(`Copied to ${x.name}.`)
  })
  return <>
    <select className="mu-copy" aria-label="Copy to" value="" disabled={t.busy} onChange={(e) => { const x = to.find((y) => y.id === e.target.value); if (x) copy(x) }}><option value="">{t.busy ? 'Copying…' : 'Copy to…'}</option>{to.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
    {done && <span className="muted small" role="status">{done}</span>}{t.error && <span className="err small" role="alert">{t.error}</span>}</>
}

const SORTS: [Sort, string][] = [['custom', 'Custom'], ['name', 'Name'], ['artist', 'Artist'], ['length', 'Length'], ['likes', 'Likes']]
const FADES = [0, 1, 2, 3, 5, 8, 12]
const FROM = { youtube: 'YouTube', file: 'Upload' }
function SongRow({ s, hit, sort, grip, votes, artists, cur, busy, play, queue, edit, remove, loop, editor }: {
  s: Song; /** a search found it */ hit: boolean; sort: object; grip: ReactNode; votes?: [number, number]; /** those can be kept yet */ artists: boolean; cur: boolean; busy: boolean
  play?: () => void; queue?: () => void; edit: (p: Partial<Song>) => Promise<boolean>; remove: () => void; loop?: () => void; editor?: ReactNode
}) {
  const [text, setText] = useState<{ title: string; artist: string; album: string }>()
  if (text) {
    const box = (k: keyof typeof text, name: string, first = false) => <label>{name}<input autoFocus={first} maxLength={200} value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} /></label>
    return (
      <li><form className="mu-edit" onSubmit={(e) => { e.preventDefault(); void edit({ title: text.title.trim(), ...(artists ? { artist: text.artist.trim(), album: text.album.trim() } : {}) }).then((ok) => { if (ok) setText(undefined) }) }}>
        {box('title', 'Title', true)}{artists && <>{box('artist', 'Artist')}{box('album', 'Album')}</>}<button className="on" disabled={busy || !text.title.trim()}>Save</button><button type="button" onClick={() => setText(undefined)}>Cancel</button></form></li>
    )
  }
  const [up, down] = votes ?? [0, 0]
  return (
    <li className={`${cur ? 'cur' : ''} ${hit ? 'hit' : ''}`} {...sort}>{grip}
      {play && <button className="mu-play" aria-label={`Play ${nameOf(s)}`} title="Play" disabled={busy} onClick={play}><Icon name="play" /></button>}
      <span className="mu-name">{nameOf(s)}{byOf(s) && <small className="muted">{byOf(s)}</small>}</span>
      {(up > 0 || down > 0) && <small className={`mu-votes ${down > up ? 'bad' : ''}`} aria-label={`${up} thumbs up, ${down} thumbs down`}><Icon name="thumbUp" /> {up} <Icon name="thumbDown" /> {down}</small>}
      <small className="muted">{FROM[s.kind]}{s.secs ? ` · ${timeOf(s.secs)}` : ''}{s.loop && <span title={`Goes back to ${exactTime(s.loop.start)} at ${exactTime(s.loop.end)}${s.loop.fade ? `, with a ${s.loop.fade} second fade` : ''}`}> · Loops</span>}</small>
      <span className="mu-acts">
        {queue && <button className="small" aria-label={`Queue ${nameOf(s)}`} title="Add to the queue" disabled={busy} onClick={queue}>Queue</button>}
        {loop && <button className={`small ${editor ? 'on' : ''}`} aria-label={`Loop ${nameOf(s)}`} aria-expanded={!!editor} onClick={loop}>Loop</button>}
        <button className="small" aria-label={`Edit ${nameOf(s)}`} onClick={() => setText({ title: s.title, artist: s.artist ?? '', album: s.album ?? '' })}>Edit</button><button className="small danger" disabled={busy} onClick={remove}>Remove</button></span>
      {editor}
    </li>
  )
}

const lengthOf = (f: File) => new Promise<number | undefined>((done) => {
  const a = new Audio(), url = URL.createObjectURL(f), end = (n?: number) => { URL.revokeObjectURL(url); done(n && Number.isFinite(n) ? Math.round(n) : undefined) }
  a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration); a.onerror = () => end(); a.src = url
})

function AddSongs({ s, list }: { s: Shelf; list: Playlist }) {
  const [text, setText] = useState(''), t = useTask(), { gather, setSay, status } = useGather(s.full), file = useRef<HTMLInputElement>(null)
  const { found, bad } = readLinks(text), both = found.some((f) => f.list && f.song), only = found.length > 0 && found.every((f) => f.list && !f.song)
  // the playlist as it is by then: finding titles and uploading take a while
  const latest = useRef(list)
  useEffect(() => { latest.current = list }, [list])
  const add = (songs: Song[]) => { const l = latest.current; return s.save(l.id, l.version, { name: l.name, songs: [...l.songs, ...songs] }) }
  const links = (whole: boolean) => void t.run(async () => {
    const songs = await gather(found, whole)
    if (songs.length) { await add(songs); setText('') }
  })
  const upload = (files: File[]) => void t.run(async () => {
    try {
      for (const [i, f] of files.entries()) {
        setSay(`Uploading ${f.name}${files.length > 1 ? `, ${i + 1} of ${files.length}` : ''}…`)
        const [secs, { title, artist = '', album }] = await Promise.all([lengthOf(f), readTags(f)]), ref = await uploadSong(s.id, f)
        await add([{ id: newSongId(), kind: 'file', ref, title: title ?? f.name.replace(/\.\w+$/, '').slice(0, 200), ...(secs ? { secs } : {}), ...(s.full ? { artist, ...(album ? { album } : {}) } : {}) }])
      }
    } finally { setSay('') }
  })
  return (
    <form className="mu-add" onSubmit={(e) => { e.preventDefault(); if (found.length) links(false) }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const fs = [...e.dataTransfer.files]; if (fs.length) { e.preventDefault(); if (!t.busy) upload(fs) } }}>
      <label>Add songs<input value={text} disabled={t.busy} placeholder="YouTube links" onChange={(e) => setText(e.target.value)} /></label>
      <button className="on" disabled={t.busy || !found.length}>{only ? 'Import playlist' : 'Add'}</button>
      {both && <button type="button" className="on" disabled={t.busy} onClick={() => links(true)}>Add the whole playlist</button>}
      <button type="button" disabled={t.busy} onClick={() => file.current!.click()}>Upload files</button>
      <input ref={file} type="file" accept={SOUND_FILES} multiple hidden onChange={(e) => { const fs = [...e.target.files ?? []]; e.target.value = ''; if (fs.length) upload(fs) }} />
      {text.trim() && !!bad.length && <p className="warn-text small">Not a YouTube link: {bad.slice(0, 3).join(', ')}</p>}
      {status}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </form>
  )
}
