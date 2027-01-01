import { SpellMark } from '../spells/SpellMark'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../../App'
import { signed, type RollResult } from '../../engine/dice'
import type { Popped } from '../../popout'
import { tell } from '../Ask'
import { BodyCtx, inBody } from '../InBody'
import { PinButton } from '../PinButton'
import { RollTotal } from '../DiceDetail'
import { useTask } from '../useTask'
import { popHotbar, usePopped } from './window'
import { addDivider, allPlaced, cellAt, drop, findEntry, firstBar, hidden, isFolder, itemAt, MOST, moveDivider, removeDivider, resize, setCell, setKey, setLook, spotOf, keyName, take, width, withKeys, type Cell, type Folder, type HotbarSlots, type Placed, type Spot } from '../../engine/hotbar'
import { KIND_NAME } from '../../engine/actions'
import { settingsOf } from '../../engine/settings'
import type { Campaign } from '../../online/campaigns'
import { useActs } from '../acts'
import { AttackMenu } from '../AttackMenu'
import type { TabProps } from '../common'
import { EconEdit, EconPips, ObjectPip, TurnControl } from '../Economy'
import { rollTip, statTip } from '../calcTip'
import { Icon, iconPath, type IconName } from '../Icon'
import { shownColour } from '../iconTint'
import { d20Test, RollTags } from '../rolls'
import { ItemPowers } from '../ItemPowers'
import { ItemSidePanel } from '../SheetInventory'
import { ItemText } from '../ItemText'
import { PartsText } from '../RichText'
import { useRichTip } from '../RichTip'
import type { SheetHistory } from '../useDamage'
import { useGrip } from '../useGrip'
import { useHurt } from '../useHurt'
import { Ongoing, OngoingButton } from '../spells/Ongoing'
import { kindText } from '../spells/show'
import { FormButton, FormMenu } from '../shape/Form'
import { Float } from './Float'
import { ExtrasButton, ExtrasMenu } from '../extras/ExtrasTab'
import { useReadied } from '../useReadied'
import { FeaturePanel, type FeatureTarget } from '../FeaturePanel'
import { Pips } from '../Pips'
import { HandToggles } from '../HandToggles'
import { DefaultStar } from '../DefaultStar'
import { DamageOnly, Hands } from './AttackBits'
import { Book } from './Book'
import { bookOf, type Entry } from './book'
import { EntryTip } from './EntryTip'
import { EditCard } from './EditCard'
import { AddSpell } from '../spells/AddSpell'
import { CastCard } from '../spells/CastCard'
import { Line } from '../Line'
import { castStats, SpellMenu, SpellNumbers } from '../spells/SpellsTab'
import { SpellPanel } from '../spells/SpellPanel'
import { SpellSlots } from '../spells/SpellSlots'
import { MoveRing } from './MoveRing'
import { hotbarPrefs, setHotbarPrefs, SIZES, useHotbarPrefs, type PanelAt } from './prefs'
import { pull, useDrag } from './useDrag'

const GAP = 4, EDGE = 8, ROLLS = 424

type Props = TabProps & {
  roller: Roller; history: SheetHistory; /** open where the attunement slots are set */ onSlots: () => void; /** open how a number of your spells is worked out */ onStat: (id: string) => void
  onAct: (event: string, what: string) => void; onRoll: (keys: string[], what: string) => void; say: (text: string, quiet?: boolean) => void; campaign?: Campaign
}
type Open = { kind: 'card'; id: string; x: number; spot: Spot } | { kind: 'edit'; spot: Spot; x: number } | { kind: 'res'; name: string; x: number } | { kind: 'folder'; spot: Spot; x: number; card?: string } | { kind: 'set'; x: number } | { kind: 'turn'; x: number }

/** The hotbar: whatever the character does most, on a grid over the sheet. */
export function Hotbar(props: Props) {
  const prefs = useHotbarPrefs(), pop = usePopped()
  if (pop) return createPortal(<BodyCtx.Provider value={pop.root.ownerDocument.body}><Bar key={String(pop.pinned)} {...props} pop={pop} /></BodyCtx.Provider>, pop.root)
  if (prefs.folded) return <button className="hot-tab" onClick={() => setHotbarPrefs({ folded: false })}><Icon name="attack" /> Hotbar</button>
  return <Bar {...props} />
}

function Bar({ pop, ...props }: Props & { pop?: Popped }) {
  const { char, comp, reg, update, roller, campaign, say, onAct, onRoll } = props
  const prefs = useHotbarPrefs(), st = settingsOf(char, reg), { gripOf, setTwoH } = useGrip(props), acts = useActs(props), harm = useHurt(props), { now: readied, dialogs: readiedDialogs } = useReadied(props)
  const book = bookOf({ char, comp, reg }, acts, gripOf)
  const saved = st.hotbarSlots, [preview, setPreview] = useState<HotbarSlots | null>(null)
  const put = (b: HotbarSlots) => update((c) => ({ ...c, settings: { ...c.settings, hotbarSlots: b } }))
  const asPlaced = (e: Entry): Placed => ({ id: e.id, name: e.name, ...(e.item ? { item: e.item } : {}) })
  // the first time, it's filled with what the character has; after that it's the player's
  const first = useMemo(() => {
    if (saved) return saved
    const of = (...g: string[]) => book.filter((e) => g.includes(e.group) && e.id !== 'std:action:Attack' && !e.id.startsWith('item:used:')).map(asPlaced)
    return { ...firstBar([{ name: 'Attacks', list: of('Attacks') }, ...(book.some((e) => e.spell) ? [{ name: 'Spells', list: of('Spells') }] : []), { name: 'Common', list: of('Common actions') }, { name: 'Features', list: of('Features') }, { name: 'Items', list: of('Items', 'Potions and supplies') }]), known: book.map((e) => e.id) }
  }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!saved) put(first) }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps
  const mine = useMemo(() => withKeys(first), [first]), bar = preview ?? mine, cols = width(bar)

  const [open, setOpen] = useState<Open | null>(null), [bookOn, setBookOn] = useState(false), [picked, setPicked] = useState<Entry | null>(null), [panel, setPanel] = useState<string | null>(null), [spellsOpen, setSpellsOpen] = useState<'add' | 'slots' | null>(null), [about, setAbout] = useState<{ spell: string } | { attack: string } | { feature: string } | { rule: string } | { resource: string } | null>(null)
  const glow = open?.kind === 'res' ? open.name : null
  const root = useRef<HTMLDivElement>(null)
  const placed = new Set(allPlaced(bar).map((x) => findEntry(book, x)?.id)), isNew = (e: Entry) => !e.test && !e.id.startsWith('item:used:') && !!bar.known && !bar.known.includes(e.id) && !placed.has(e.id)
  const shut = () => { setBookOn(false); setPicked(null); if (book.some((e) => !bar.known?.includes(e.id))) put({ ...bar, known: [...new Set([...(bar.known ?? []), ...book.map((e) => e.id)])] }) }

  const { drag, start, dragged } = useDrag((d, out) => {
    if (d.over) put(drop(bar, d.over, d.cell, d.from, d.join))
    else if (d.from && out) put(take(bar, d.from))
    setPicked(null)
  })
  const grab = (cell: Cell, from?: Spot) => (prefs.locked && from ? undefined : start(cell, from))

  // clicking elsewhere, or Escape, closes what's open
  useEffect(() => {
    const doc = root.current!.ownerDocument
    const off = (e: Event) => { const t = e.target as Element | null; if (t && !t.closest('[data-hotbar], dialog, .sd-backdrop, .notices, .ttip, .dicelog, .quick-dice, .dice-stage, .hot-over')) setOpen(null) }
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setOpen(null); setPicked(null) } }
    doc.addEventListener('pointerdown', off); doc.addEventListener('keydown', key)
    return () => { doc.removeEventListener('pointerdown', off); doc.removeEventListener('keydown', key) }
  }, [])

  const xOf = (el: Element) => el.getBoundingClientRect().left - root.current!.getBoundingClientRect().left
  /** Click something on the bar: do it, or open what has to be answered first. */
  const rollTest = ({ mod, keys, label }: NonNullable<Entry['test']>, mode = roller.mode) => { const t = d20Test(comp, mode, mod, keys); roller.rollNow(t.expr, label + t.suffix); onRoll(keys, `your ${label} roll`) }
  const press = (e: Entry, el: Element, spot: Spot, shut = false) => {
    const at = open?.kind === 'folder' && !shut ? open : null
    if (e.act && !e.why && (st.hotbarAsk === 'never' || (st.hotbarAsk === 'uses' && e.act.left === Infinity))) { e.act.use(); setOpen(null); return }
    if (e.test && st.hotbarAsk !== 'always') { rollTest(e.test); setOpen(null); return }
    if (at && spot.at !== undefined) { setOpen({ ...at, card: at.card === e.id ? undefined : e.id }); return }
    if (spot.at !== undefined) { setOpen({ kind: 'folder', spot: { part: spot.part, r: spot.r, c: spot.c }, x: xOf(el), card: e.id }); return }
    setOpen(open?.kind === 'card' && open.id === e.id ? null : { kind: 'card', id: e.id, x: xOf(el), spot })
  }
  /** Its own panel, as a click on its name in the sheet opens. */
  const details = (e: Entry) => { const a = e.about; return a && (() => ('item' in a ? setPanel(a.item) : setAbout(a))) }
  const type = useRef<(k: globalThis.KeyboardEvent) => void>(() => {})
  useEffect(() => { type.current = (k) => {
    const t = k.target as Element, key = prefs.keys && !k.repeat ? keyName(k) : undefined, s = key && spotOf(bar, key)
    if (!s || t.closest?.('input, textarea, select, [contenteditable], [data-keycap]') || (t.ownerDocument ?? document).querySelector('dialog[open], .sd-backdrop, .trig-back')) return
    k.preventDefault()
    const sel = (x: Spot) => root.current!.querySelector<HTMLElement>(`[data-spot="${x.part},${x.r},${x.c}${x.at === undefined ? '' : `,${x.at}`}"]`), box = { part: s.part, r: s.r, c: s.c }, x = itemAt(bar, s), e = x && !isFolder(x) ? findEntry(book, x) : undefined
    const el = sel(s) ?? sel(box) ?? root.current!
    if (s.at !== undefined && e) press(e, el, s, true)
    else if (x && isFolder(x)) setOpen(open?.kind === 'folder' && open.spot.part === s.part && open.spot.r === s.r && open.spot.c === s.c ? null : { kind: 'folder', spot: s, x: xOf(el) })
    else if (e) press(e, el, s)
    // Enter then goes ahead
    root.current!.ownerDocument.defaultView!.setTimeout(() => root.current?.querySelector<HTMLElement>('.hot-go:not(:disabled), .atk-go, .hot-card .act-entry button')?.focus(), 30)
  } })
  useEffect(() => {
    const own = root.current!.ownerDocument.defaultView!, on = (k: globalThis.KeyboardEvent) => type.current(k), all = own === window ? [own] : [own, window]
    all.forEach((w) => w.addEventListener('keydown', on))
    return () => all.forEach((w) => w.removeEventListener('keydown', on))
  }, [])

  // ---------- where it is and how big ----------
  const size = useWindow(root), [extra, setExtra] = useState(420), sq = Math.max(18, Math.min(prefs.size, Math.floor((size.w - 2 * EDGE - extra) / cols) - GAP)), step = sq + GAP
  const [box, setBox] = useState({ w: 0, h: 0 }), [drift, setDrift] = useState<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => { const el = root.current!; if (el.offsetWidth !== box.w || el.offsetHeight !== box.h) setBox({ w: el.offsetWidth, h: el.offsetHeight }) })
  // what's in the row besides the squares
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const n = row.current!.offsetWidth - cols * step; if (Math.abs(n - extra) > 1) setExtra(n) })
  useFit(pop, root, extra + cols * (prefs.size + GAP), `${cols} ${prefs.size} ${bar.parts.length}`)
  const keep = (n: number, most: number) => Math.max(EDGE, Math.min(Math.max(EDGE, most), n))
  // it starts in the middle, or as near to it as leaves the rolls in the corner uncovered, and above them if it's too wide for that
  const left = keep((prefs.x === undefined ? Math.min((size.w - box.w) / 2, size.w - ROLLS - box.w) : prefs.x * size.w) + (drift?.x ?? 0), size.w - box.w - EDGE), rolls = !pop && prefs.y === undefined && left + box.w > size.w - ROLLS ? 40 : 0, bottom = keep((prefs.y ?? 0) * size.h + rolls - (drift?.y ?? 0), size.h - box.h - EDGE)
  const above = size.h - bottom - box.h, under = above < 260 && bottom > above
  const carry = pull((x, y, last) => { if (last) { setHotbarPrefs({ x: keep(left + x, size.w - box.w - EDGE) / size.w, y: keep(bottom - y, size.h - box.h - EDGE) / size.h }); setDrift(null) } else setDrift({ x, y }) })
  const stretch = pull((x, y, last) => { const b = resize(mine, cols + x / step, bar.rows - y / step); if (last) { setPreview(null); put(b) } else { if (prefs.x === undefined) setHotbarPrefs({ x: left / size.w }); setPreview(b) } })
  const slide = (i: number) => pull((x, _y, last) => { const b = moveDivider(mine, i, x / step); if (last) { setPreview(null); put(b) } else setPreview(b) })

  // ---------- squares ----------
  const tips = useRichTip((id) => { const e = book.find((x) => x.id === id); return e && <EntryTip e={e} /> })
  const square = (cell: Cell | undefined, spot: Spot) => {
    const key = `${spot.part},${spot.r},${spot.c}${spot.at === undefined ? '' : `,${spot.at}`}`, here = drag?.over && `${drag.over.part},${drag.over.r},${drag.over.c}${drag.over.at === undefined ? '' : `,${drag.over.at}`}` === key
    const cls = here ? (drag.join && cell ? 'join' : 'over') : ''
    const place = () => { if (picked) { put(drop(bar, spot, asPlaced(picked))); setPicked(null); return true } return false }
    const wipe = (ev: KeyboardEvent) => { if (!prefs.locked && (ev.key === 'Delete' || ev.key === 'Backspace')) { ev.preventDefault(); put(take(bar, spot)) } }
    const num = prefs.keys && cell?.key && <s>{cell.key.replace('Shift+', '⇧').replace('Alt+', '⌥')}</s>, menu = prefs.locked ? undefined : (ev: ReactMouseEvent<HTMLElement>) => { ev.preventDefault(); setOpen({ kind: 'edit', spot, x: xOf(ev.currentTarget) }) }
    if (!cell) return <button key={key} data-spot={key} className={`hot-sq empty ${cls} ${picked ? 'ready' : ''}`} tabIndex={picked ? 0 : -1} aria-label="Empty square" onClick={place} />
    if (isFolder(cell)) {
      const isOpen = open?.kind === 'folder' && open.spot.part === spot.part && open.spot.r === spot.r && open.spot.c === spot.c, own = cell.holds.map((x) => findEntry(book, x))
      return <button key={key} data-spot={key} className={`hot-sq folder ${cls} ${isOpen ? 'open' : ''} ${glow && own.some((e) => e?.res === glow) ? 'glow' : ''}`} title={`${cell.folder || 'Folder'}\n${cell.holds.length ? cell.holds.map((x) => x.name).join(', ') : 'Empty'}`} aria-expanded={isOpen} onPointerDown={grab(cell, spot)} onKeyDown={wipe} onContextMenu={menu}
        onClick={(ev) => { if (dragged() || place()) return; setOpen(isOpen ? null : { kind: 'folder', spot, x: xOf(ev.currentTarget) }) }}>
        {iconPath(cell.icon ?? '') ? <Icon name={cell.icon as IconName} color={cell.color} /> : <span className="hot-mini">{own.slice(0, 4).map((e, i) => <Icon key={i} name={iconOf(cell.holds[i], e)} tint={e?.tint} color={cell.color ?? cell.holds[i].color} />)}</span>}{num}</button>
    }
    const e = findEntry(book, cell)
    if (!e) return <button key={key} data-spot={key} className={`hot-sq gone ${cls}`} title={`${cell.name}\nYou don't have this now`} onPointerDown={grab(cell, spot)} onKeyDown={wipe} onContextMenu={menu} onClick={() => { if (!dragged()) place() }}><Icon name={iconOf(cell)} color={cell.color} /><b>0</b></button>
    const isOpen = (open?.kind === 'card' && open.id === e.id) || (open?.kind === 'folder' && open.card === e.id && spot.at !== undefined)
    return <button key={key} data-spot={key} className={`hot-sq ${e.kind ?? 'free'} ${e.why ? 'cant' : ''} ${e.lit ? 'lit' : ''} ${isOpen ? 'open' : ''} ${glow && e.res === glow ? 'glow' : ''} ${cls}`} {...tips.tip(e.id)} aria-label={e.name} onPointerDown={grab(cell, spot)} onKeyDown={wipe} onContextMenu={menu}
      onClick={(ev) => { if (!dragged() && !place()) press(e, ev.currentTarget, spot) }}>
      {e.spell && !cell.icon ? <SpellMark def={e.spell.def} tint={cell.color ?? e.tint} /> : <Icon name={iconOf(cell, e)} tint={e.tint} color={cell.color} />}{e.mark && <i>{e.mark}</i>}{(e.times ?? 0) > 1 ? <b>×{e.times}</b> : e.count !== undefined && e.count !== Infinity && <b>{e.count}</b>}{e.test && <b className="mod">{signed(e.test.mod)}</b>}{num}</button>
  }

  /** What has to be answered before it's done. */
  // where its menus go and their size, once moved or made another size; kept in this browser with its panels'
  const [menuNow, setMenuNow] = useState<PanelAt | null>(null), menuAt = menuNow ?? prefs.panels?.menu ?? {}, [justMoved] = useState(() => ({ current: false })), [clear, setClear] = useState(0)
  const saveMenu = (p?: PanelAt) => { const all = { ...hotbarPrefs().panels }; if (p) all.menu = p; else delete all.menu; setHotbarPrefs({ panels: all }) }
  const menuDrag = (ev: ReactPointerEvent<HTMLElement>, how: { x?: -1 | 1; y?: -1 | 1; move?: boolean }) => {
    const box = (ev.currentTarget.closest('.hot-card') as HTMLElement).getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight
    ev.stopPropagation()
    pull((dx, dy, last) => {
      let { left: x, top: y, width: w, height: h } = box
      if (how.move) { x += dx; y += dy } else {
        if (how.x === 1) w += dx; if (how.x === -1) { w -= dx; x += dx }
        if (how.y === 1) h += dy; if (how.y === -1) { h -= dy; y += dy }
      }
      w = Math.max(280, Math.min(w, vw)); h = Math.max(160, Math.min(h, vh))
      const p: PanelAt = { x: Math.round(Math.max(0, Math.min(x, vw - 80))), y: Math.round(Math.max(0, Math.min(y, vh - 40))), ...(how.move && !menuAt.w ? {} : { w: Math.round(w), h: Math.round(h) }) }
      setMenuNow(last ? null : p)
      if (last) { saveMenu(p); if (Math.hypot(dx, dy) > 3) { justMoved.current = true; setTimeout(() => { justMoved.current = false }, 0) } }
    })(ev)
  }
  // how much of the screen the bar takes at the bottom, the boxes above its squares too, for a menu to end above it
  useLayoutEffect(() => {
    if (!open || open.kind !== 'card' && !('card' in open && open.card)) return
    const el = root.current, tops = el ? [el, ...el.querySelectorAll('.hot-up > *')].map((x) => x.getBoundingClientRect().top).filter((t) => t > 0) : []
    setClear(tops.length ? Math.max(0, window.innerHeight - Math.min(...tops)) + 8 : 0)
  }, [open])
  const card = (id: string, spot: Spot): ReactNode => {
    const e = book.find((x) => x.id === id)
    if (!e) return null
    const close = () => setOpen(null)
    // over the page like the Spells tab's menus, with the bar still in reach; in a popped-out bar, beside it
    // it ends above the bar, and moves by its heading
    const over = (el: ReactNode) => (pop ? el : inBody(<div className="trig-back hot-over" style={{ "--above": `${clear}px` } as CSSProperties} onClick={() => { if (!justMoved.current) close() }}>{el}</div>))
    const placed = !pop && menuAt.x !== undefined, sized = !pop && !!menuAt.w
    const grip = !pop && <><div className="hot-grip" title="Drag to move" onPointerDown={(ev) => { if (!(ev.target as Element).closest('button')) menuDrag(ev, { move: true }) }}>
      <Line d="move" />{(placed || sized) && <button type="button" className="linkish" title="Put it back" aria-label="Put the menu back" onClick={() => saveMenu()}>⟲</button>}</div>
      {([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([x, y]) => <span key={`${x}${y}`} className={`hot-menu-corner ${y < 0 ? 'n' : 's'}${x < 0 ? 'w' : 'e'}`} title="Drag to change its size" aria-hidden="true" onPointerDown={(ev) => menuDrag(ev, { x, y })} />)}</>
    return over(
      <div onClick={(ev) => ev.stopPropagation()} style={pop ? undefined : { ...(placed ? { position: 'fixed', left: menuAt.x, top: menuAt.y, maxHeight: `calc(100vh - ${menuAt.y}px - 8px)` } : {}), ...(sized ? { width: menuAt.w, height: menuAt.h, maxHeight: 'none', maxWidth: 'none' } : {}) }}
        className={`${placed ? 'placed' : ''} ${sized ? 'sized' : ''} hot-card ${pop ? '' : 'trig-card cast-card'} ${(e.attack && !e.attack.damage) || e.spell?.def.onHit || e.spell?.def.onWeapon?.strike ? 'hot-atk' : ''}`} role="dialog" aria-label={e.name}>
        {grip}
        <header><span className="hot-card-pic">{e.spell ? <SpellMark def={e.spell.def} tint={e.tint} /> : <Icon name={e.icon} tint={e.tint} />}</span><strong>{details(e) ? <button className="linkish" title="Details" onClick={details(e)}><ItemText text={e.name} /></button> : <ItemText text={e.name} />}</strong>{e.kind && <small className="muted">{e.spell && !e.spell.bare ? kindText(e.spell.def) : KIND_NAME[e.kind]}{e.attack && e.kind === 'action' && comp.attacksPerAction > 1 ? ` · ${comp.attacksPerAction} attacks${(char.turnUsed?.attacksLeft ?? 0) > 0 ? `, ${char.turnUsed!.attacksLeft} left` : ''}` : ''}</small>}{e.attack?.name && !e.attack.damage && <DefaultStar name={e.attack.name} {...{ char, update }} />}{!prefs.locked && <button className="linkish" aria-label="Change its icon or key" title="Change its icon or key" onClick={() => setOpen({ kind: 'edit', spot, x: open!.x })}>✎</button>}<button className="linkish" aria-label="Close" onClick={close}>✕</button></header><div className="hot-menu-body">
        {e.why && !e.spell && <small className="hot-why">Can't: {e.why}</small>}
        {e.attack?.name && <div className="hot-hit">{e.sub}</div>}
        {e.attack?.damage ? <DamageOnly a={comp.attacks.find((x) => x.name === e.attack!.name)!} {...{ char, update, comp, reg, roller, close }} /> : e.attack ? <><AttackMenu key={e.id} {...{ char, update, comp, reg, roller, onAct, gripOf }} foes={foes} setFoes={setFoes} only={e.attack.name ? { name: e.attack.name, two: e.attack.two } : undefined} inline initialUses={e.attack.reaction ? 'reaction' : 'action'} onClose={close}
          onAttacked={() => { const { uid, two } = e.attack!; if (uid && two !== undefined && gripOf(uid).two !== two) setTwoH(uid, two) }} />
          <Hands {...{ char, comp, reg, update }} onSlots={props.onSlots} onItem={setPanel} a={comp.attacks.find((x) => x.name === e.attack!.name && x.itemUid === e.attack!.uid)} two={e.attack.two} /></>
          : e.powers ? <ItemPowers {...{ char, comp, reg, update, roller, say, onRoll, campaign }} hurt={harm.hurt} onItem={setPanel} list={e.powers} />
          : e.spell?.def.onHit || e.spell?.def.onWeapon?.strike ? <AttackMenu key={e.id} {...{ char, update, comp, reg, roller, onAct, gripOf }} foes={foes} setFoes={setFoes} inline initialSpell={e.spell.key} onClose={close} />
          : e.spell ? <CastCard key={e.id} {...{ char, comp, reg, update, roller, say, onAct, onRoll, campaign }} s={e.spell} onDone={close} onCancel={close} />
          : e.test ? <>
            <RollTags comp={comp} keys={e.test.keys} />
            {e.text && <div className="hot-text"><PartsText parts={e.text} /></div>}
            <div className="row">
              <button className="hot-go" autoFocus onClick={() => { rollTest(e.test!); close() }}>Roll {signed(e.test.mod)}</button>
              <button onClick={() => { rollTest(e.test!, 'advantage'); close() }}>Advantage</button>
              <button onClick={() => { rollTest(e.test!, 'disadvantage'); close() }}>Disadvantage</button>
            </div>
          </>
          : e.act && <>
            {e.act.res && <div className="act-uses"><Pips r={e.act.res} char={char} update={update} /><small className="muted">/ {e.act.res.reset}</small></div>}
            {e.text && <div className="hot-text"><PartsText parts={e.text} /></div>}
            <div className="row">
              <button className="hot-go" autoFocus disabled={!!e.why} onClick={() => { close(); e.act!.use() }}>{e.lit ? (e.act.end ? `${e.name} again` : 'End it') : e.act.others ? 'Use on…' : e.name}</button>
              {e.act.end && <button onClick={e.act.end}>Undo one</button>}
              <button onClick={close}>Cancel</button>
            </div>
          </>}
      </div></div>
    )
  }
  const task = useTask(), leave = () => { popHotbar(Math.min(extra + cols * (prefs.size + GAP), window.screen.availWidth - 40) + 2 * EDGE, box.h + 2 * EDGE).then(undefined, (e: Error) => void tell('Pop out', <p>{e.message}</p>)) }
  const [foes, setFoes] = useState<Set<string>>(new Set())

  const resources = comp.resources.filter((r) => r.max > 0), slots = resources.filter((r) => r.slot).sort((a, b) => +!!a.pact - +!!b.pact || a.slot! - b.slot!), limited = resources.filter((r) => !r.slot), casters = comp.casters.filter((x) => x.ability || slots.length)
  const shown = bar.resources ? bar.resources.flatMap((n) => limited.find((r) => r.name === n) ?? []) : limited.filter((r) => !r.spell)
  const resIcon = (name: string): IconName => book.find((e) => e.res === name)?.icon ?? 'effect'
  const about2: FeatureTarget | undefined = !about || 'spell' in about ? undefined : 'attack' in about ? (() => { const a = comp.attacks.find((x) => x.name === about.attack); return a && { kind: 'attack' as const, attack: a } })()
    : 'resource' in about ? (() => { const x = comp.resources.find((y) => y.name === about.resource); return x && { kind: 'resource' as const, resource: x } })()
    : 'rule' in about ? { kind: 'feature', name: about.rule } : (() => { const x = comp.actions.find((y) => y.feature.key === about.feature); return x && { kind: 'feature' as const, name: x.feature.feature.name, feature: x.feature, resource: x.resource } })()
  const folder = open?.kind === 'folder' ? cellAt(bar, open.spot) as Folder | undefined : undefined
  // an open folder has a square for one more only while something's about to go in
  const inFolder = (x?: Spot) => open?.kind === 'folder' && x?.at !== undefined && x.part === open.spot.part && x.r === open.spot.r && x.c === open.spot.c
  const adding = !prefs.locked && (!!picked || (inFolder(drag?.over) && !inFolder(drag?.from)))
  const tool = (label: string, icon: ReactNode, onClick: (x: number) => void, on?: boolean, dot?: boolean) => <button className={on ? 'on' : ''} title={label} aria-label={label} aria-pressed={on} onClick={(e) => onClick(xOf(e.currentTarget))}>{icon}{dot && <span className="hot-dot" />}</button>

  return (
    <div ref={root} data-hotbar className={`hot ${prefs.locked ? 'locked' : ''} ${drag ? 'dragging' : ''} ${under ? 'under' : ''} ${pop ? 'out' : ''}`} style={{ ...(pop ? {} : { left, bottom }), '--sq': `${sq}px`, '--room': pop ? `${Math.max(200, (pop.pinned ? Math.min(544, Math.max(size.h, mostHigh(root.current?.ownerDocument.defaultView ?? window))) : 544) - (row.current?.offsetHeight ?? 130) - 3 * EDGE)}px` : `${(under ? bottom : above) - 2 * EDGE}px` } as CSSProperties}>
      {(bookOn || open) && <div className="hot-up">
        {bookOn && <Book {...{ reg, book, picked, isNew, placed, details }} grab={(e) => start(asPlaced(e))} pick={(e) => { if (!dragged()) setPicked(picked?.id === e.id ? null : e) }} close={shut} spells={<><SpellNumbers {...{ char, comp, reg, update, roller, say, onAct, onRoll, campaign }} onStat={props.onStat} /><SpellMenu small onAdd={() => setSpellsOpen('add')} onSlots={() => setSpellsOpen('slots')} /></>} />}
        {open && <div className="hot-pop" style={bookOn ? undefined : { left: Math.max(0, Math.min(open.x, box.w - 360)) }}>
          {open.kind === 'folder' && folder && isFolder(folder) && <>
            {open.card && card(open.card, { ...open.spot, at: Math.max(0, folder.holds.findIndex((x) => findEntry(book, x)?.id === open.card)) })}
            <div className="hot-folder" data-spot={prefs.locked ? undefined : `${open.spot.part},${open.spot.r},${open.spot.c},${folder.holds.length}`}>
              {prefs.locked ? <strong>{folder.folder || 'Folder'}</strong> : <input value={folder.folder} placeholder="Folder name" aria-label="Folder name" onChange={(e) => put(setCell(bar, open.spot, { ...folder, folder: e.target.value.slice(0, 40) }))} />}
              <div className="hot-grid" style={{ '--w': Math.max(1, Math.min(8, folder.holds.length + +adding, Math.ceil(Math.sqrt((folder.holds.length + +adding) * 2)))) } as CSSProperties}>
                {folder.holds.map((x, i) => square(x, { ...open.spot, at: i }))}
                {adding && square(undefined, { ...open.spot, at: folder.holds.length })}
              </div>
            </div>
          </>}
          {open.kind === 'card' && card(open.id, open.spot)}
          {open.kind === 'edit' && (() => { const x = itemAt(bar, open.spot), s = open.spot; return x && <EditCard cell={x} name={isFolder(x) ? x.folder || 'Folder' : x.name} setKey={(k) => put(setKey(bar, s, k))} pick={(icon) => put(setLook(bar, s, 'icon', icon))} colour={(c) => put(setLook(bar, s, 'color', c))} own={shownColour(isFolder(x) ? undefined : findEntry(book, x)?.tint)} remove={() => { put(take(bar, s)); setOpen(null) }} close={() => setOpen(null)} /> })()}
          {open.kind === 'turn' && <div className="hot-card hot-econ" role="dialog" aria-label="Each turn you get"><EconEdit {...{ char, comp, update }} /></div>}
          {open.kind === 'res' && (() => { const x = resources.find((y) => y.name === open.name); return x && <div className={`hot-card ${x.slot ? 'hot-slot-card' : ''} ${x.pact ? 'pact' : ''}`} role="dialog" aria-label={x.name}>
            <header><strong><button className="linkish" title="Details" onClick={() => (x.slot ? setSpellsOpen('slots') : x.spell ? setAbout({ spell: `own:${x.spell}` }) : setAbout({ resource: x.name }))}>{x.name}</button></strong><small className="muted">{x.reset}</small><button className="linkish" aria-label="Close" onClick={() => setOpen(null)}>✕</button></header>
            <Pips r={x} char={char} update={update} /></div> })()}
          {open.kind === 'set' && <div className="hot-card hot-set">
            <header><strong>Hotbar</strong></header>
            <label className="hot-line"><span>Square size</span><input type="range" min={SIZES.least} max={SIZES.most} value={prefs.size} onChange={(e) => setHotbarPrefs({ size: +e.target.value })} /></label>
            <label className="hot-line"><span>Squares across</span><input type="number" min={bar.parts.length} max={MOST.cols} value={cols} onChange={(e) => { if (e.target.value) put(resize(bar, +e.target.value, bar.rows)) }} /></label>
            <label className="hot-line"><span>Squares down</span><input type="number" min={1} max={MOST.rows} value={bar.rows} onChange={(e) => { if (e.target.value) put(resize(bar, cols, +e.target.value)) }} /></label>
            <label className="hot-line"><span>Hotkeys</span><button className={`small ${prefs.keys ? 'on' : ''}`} role="switch" aria-checked={prefs.keys} onClick={() => setHotbarPrefs({ keys: !prefs.keys })}>{prefs.keys ? 'On' : 'Off'}</button></label>
            <div className="row wrap"><button className="small" disabled={cols <= bar.parts.length} onClick={() => put(addDivider(bar))}>Add a divider</button><button className="small" onClick={() => setHotbarPrefs({ x: undefined, y: undefined, size: 42 })}>Back to the middle</button></div>
            {casters.length > 0 && <label className="hot-line"><span>Spell save DC and to hit</span><button className={`small ${bar.noCast ? '' : 'on'}`} role="switch" aria-checked={!bar.noCast} onClick={() => put({ ...bar, noCast: bar.noCast ? undefined : true })}>{bar.noCast ? 'Off' : 'On'}</button></label>}
            {slots.length > 0 && <label className="hot-line"><span>Spell slots</span><button className={`small ${bar.noSlots ? '' : 'on'}`} role="switch" aria-checked={!bar.noSlots} onClick={() => put({ ...bar, noSlots: bar.noSlots ? undefined : true })}>{bar.noSlots ? 'Off' : 'On'}</button></label>}
            {limited.length > 0 && <><strong className="small">Limited uses shown</strong><Order all={limited.map((r) => r.name)} shown={shown.map((r) => r.name)} put={(l) => put({ ...bar, resources: l })} /></>}
          </div>}
        </div>}
      </div>}

      <div className="hot-row" ref={row}>
        <div className="hot-mid">
          <Float id="going" title="Active spells"><Ongoing {...{ char, comp, reg, update, roller, say, onAct, onRoll, campaign }} at="going" className="hot-side" /></Float>
          <Float id="extras" title="Extras"><ExtrasMenu {...{ char, comp, reg, update, roller }} /></Float>
          <Float id="form" title="Form"><FormMenu {...{ char, comp, reg, update, roller, onAct }} at="form" className="hot-side ex-menu" /></Float>
          <div className="hot-top">
            <div className="hot-side hot-pips"><div className={char.turnBased ? '' : 'off'} inert={!char.turnBased || undefined}><EconPips {...{ char, comp, update }} /><ObjectPip {...{ char, comp, reg, update }} /></div>
              <HandToggles {...{ char, comp, reg, update }} say={say} />
              <button className={`linkish ${Object.keys(char.economyBase ?? {}).length ? 'ovr' : ''}`} title="Set how many you get each turn" aria-label="Set how many you get each turn" onClick={(ev) => setOpen(open?.kind === 'turn' ? null : { kind: 'turn', x: xOf(ev.currentTarget) })}>✎</button></div>
            <OngoingButton {...{ char, comp, reg }} at="going" className="hot-side" />
            <ExtrasButton char={char} reg={reg} />
            <FormButton comp={comp} at="form" className="hot-side" />
            {readied && <div className="hot-side hot-readied" role="status">
              <button className="hot-use on" disabled={!!readied.why} title={[`Readied: ${readied.name}`, readied.when && `When ${readied.when}`, readied.why ? `Can't: ${readied.why}` : 'Uses your Reaction'].filter(Boolean).join('\n')} onClick={readied.use}><Icon name={readied.icon} tint={readied.tint} /><span>Readied: <ItemText text={readied.name} /></span></button>
              <button className="linkish" aria-label="Let it go" title="Let it go" onClick={readied.end}>✕</button></div>}
            <div className="hot-have">
              {casters.length > 0 && !bar.noCast && <div className="hot-side hot-res hot-slots hot-cast" role="group" aria-label="Spell save DC and to hit">{casters.map((x) => { const { dc, hit, keys, roll } = castStats(x, { comp, roller, onAct, onRoll }); return <Fragment key={x.id}>
                {casters.length > 1 && <small className="hot-who">{x.name}</small>}
                <button className="hot-use" onClick={() => props.onStat(dc)} {...statTip(comp, dc, `${x.name ? `${x.name} spell` : 'Spell'} save DC`)}><b>{comp.stat(dc)}</b><small>Save DC</small></button>
                <button className="hot-use" data-d20 onClick={roll} {...rollTip(comp, `${x.name ? `${x.name} spell` : 'Spell'} attack`, comp.stat(hit), comp.explain(hit), keys, { mode: roller.mode })}><b>{signed(comp.stat(hit))}</b><small>To hit</small></button></Fragment> })}</div>}
              {[bar.noSlots ? [] : slots, shown].map((list, k) => list.length > 0 && <div key={k} className={`hot-side hot-res ${k ? '' : 'hot-slots'}`} role="group" aria-label={k ? 'Limited uses' : 'Spell slots'}>
              {list.map((r) => { const n = Math.max(0, r.max - (char.resourcesUsed[r.name] ?? 0)); return (
                <button key={r.name} className={`hot-use ${r.pact ? 'pact' : ''} ${glow === r.name ? 'on' : ''} ${n ? '' : 'spent'}`} aria-pressed={glow === r.name} title={`${r.name} · ${n} of ${r.max} left\nBack on a ${r.reset}`} onClick={(ev) => setOpen(glow === r.name ? null : { kind: 'res', name: r.name, x: xOf(ev.currentTarget) })}>
                  {r.slot ? <b className="hot-slot">{r.slot}</b> : <Icon name={resIcon(r.name)} tint={book.find((e) => e.res === r.name)?.tint} />}{r.max <= 6 ? <span className="hot-boxes">{Array.from({ length: r.max }, (_, i) => <u key={i} className={i < n ? 'has' : ''} />)}</span> : <small>{n}/{r.max}</small>}</button>) })}
            </div>)}</div>
          </div>
          <div className="hot-bar">
            {bar.parts.map((p, i) => {
              const gone = hidden(bar, i), covered = i ? hidden(bar, i - 1).right + gone.left : 0
              return <Fragment key={i}>
                {i > 0 && <div className="hot-div" role="separator" aria-orientation="vertical" title={covered ? `${covered} hidden under this` : undefined} onPointerDown={prefs.locked ? undefined : slide(i - 1)}><span />{covered > 0 && <em>{covered}</em>}
                  {!prefs.locked && <button aria-label="Remove this divider" title="Remove this divider" onPointerDown={(e) => e.stopPropagation()} onClick={() => put(removeDivider(bar, i - 1))}>×</button>}</div>}
                <section style={{ width: p.w * step - GAP }}>
                  {prefs.locked ? <small className="hot-name">{p.name || '\u00a0'}</small> : <input className="hot-name" value={p.name ?? ''} placeholder="Header" aria-label="Header" onChange={(e) => put({ ...bar, parts: bar.parts.map((x, k) => (k === i ? { ...x, name: e.target.value.slice(0, 40) || undefined } : x)) })} />}
                  <div className="hot-grid" style={{ '--w': p.w } as CSSProperties}>{Array.from({ length: bar.rows * p.w }, (_, k) => { const spot = { part: i, r: Math.floor(k / p.w), c: p.start + (k % p.w) }; return square(itemAt(bar, spot), spot) })}</div>
                </section>
              </Fragment>
            })}
            {(() => { const n = bar.parts.reduce((s, _, i) => s + hidden(bar, i).below, 0) + hidden(bar, bar.parts.length - 1).right; return n > 0 && <em className="hot-more" title="Make the bar bigger to see them">{n} hidden</em> })()}
            {!prefs.locked && <span className="hot-corner" title="Drag to resize" onPointerDown={stretch} />}
            {!pop && <button className="hot-fold" title="Fold away" aria-label="Fold away" onClick={() => { if (bookOn) shut(); setHotbarPrefs({ folded: true }) }}><Line d="fold" /></button>}
            <div className="hot-tools" style={{ '--tr': Math.max(1, Math.min(5, Math.floor((bar.rows * (prefs.size + GAP) + 4) / 30))) } as CSSProperties}>
              {tool('Book of actions', <Icon name="roleBook" />, () => (bookOn ? shut() : setBookOn(true)), bookOn, !bookOn && book.some(isNew))}
              {tool('Hotbar settings', <Line d="set" />, (x) => setOpen(open?.kind === 'set' ? null : { kind: 'set', x }), open?.kind === 'set')}
              {tool(prefs.locked ? 'Unlock' : 'Lock in place', <Line d={prefs.locked ? 'lock' : 'unlock'} />, () => setHotbarPrefs({ locked: !prefs.locked }), prefs.locked)}
              {!prefs.locked && !pop && <button className="hot-carry" title="Drag to move the hotbar" aria-label="Drag to move the hotbar" onPointerDown={carry}><Line d="move" /></button>}
              {pop ? <>{tool('Put it back on the sheet', <Line d="back" />, () => { setHotbarPrefs({ folded: false }); pop.close() })}<PinButton pop={pop} t={task} /></>
                : <>{tool('Pop out into its own window', <Line d="out" />, leave)}</>}
            </div>
          </div>
        </div>
        <div className="hot-side hot-turn"><TurnControl {...{ char, comp, reg, update }} /><MoveRing {...{ char, comp, update }} /></div>
      </div>
      {pop && <LastRoll />}
      {drag && <div className={`hot-ghost ${drag.join ? 'join' : ''}`} style={{ left: drag.x, top: drag.y }}><Icon name={iconOf(drag.cell, isFolder(drag.cell) ? undefined : findEntry(book, drag.cell))} tint={isFolder(drag.cell) ? undefined : findEntry(book, drag.cell)?.tint} color={drag.cell.color} /></div>}
      {acts.dialog}{harm.dialogs}{readiedDialogs}{tips.layer}
      {about2 && <FeaturePanel {...{ char, update, comp, reg }} target={about2} onClose={() => setAbout(null)} />}
      {about && 'spell' in about && <SpellPanel {...{ char, update, comp, reg }} id={about.spell} onClose={() => setAbout(null)} />}
      {spellsOpen === 'add' && <AddSpell {...{ char, update, comp, reg }} onClose={() => setSpellsOpen(null)} />}
      {spellsOpen === 'slots' && <SpellSlots {...{ char, update, comp, reg }} onStat={(id) => { setSpellsOpen(null); props.onStat(id) }} onClose={() => setSpellsOpen(null)} />}
      {panel && <ItemSidePanel {...props} u={panel} onClose={() => setPanel(null)} />}
    </div>
  )
}

const iconOf = (x: Cell | undefined, e?: Entry): IconName => (x?.icon && iconPath(x.icon) ? x.icon as IconName : e?.icon ?? 'bag')
/** In its own window: the latest roll, which the page shows in its corner. */
function LastRoll() {
  const [roll, setRoll] = useState<RollResult | null>(null)
  useEffect(() => {
    let t = 0
    const on = (e: Event) => { setRoll((e as CustomEvent<RollResult>).detail); clearTimeout(t); t = window.setTimeout(() => setRoll(null), 8000) }
    window.addEventListener('dnd-roll', on)
    return () => { window.removeEventListener('dnd-roll', on); clearTimeout(t) }
  }, [])
  return roll && <div className="hot-roll" role="status"><ItemText text={roll.label} /> <RollTotal expr={roll.expr} total={roll.total} label={roll.label} /></div>
}

/** How high the site may make the window in front at the width it has: a browser stops it at a quarter of the screen. */
const mostHigh = (view: Window) => 0.245 * view.screen.width * view.screen.height / view.outerWidth - (view.outerHeight - view.innerHeight)

/** Keep the window it's popped out to as big as what's in it. A browser allows that once for each click or key press, so
    it's put off until everything has its size, and tried again on the next click. A window the player made higher stays so. */
function useFit(pop: Popped | undefined, root: React.RefObject<HTMLElement | null>, wide: number, when: string) {
  const want = useRef(wide), was = useRef(when), due = useRef(false), wait = useRef(0)
  useEffect(() => { want.current = wide; if (was.current !== when) { was.current = when; due.current = true } })
  useEffect(() => {
    if (!pop) return
    const el = root.current!, view = el.ownerDocument.defaultView!
    let ours = 0, least = 0
    const fit = () => {
      const dw = due.current ? Math.max(240, Math.min(want.current + 2 * EDGE, view.screen.availWidth - 40)) - view.innerWidth : 0
      const need = Math.max(least, el.offsetHeight + 2 * EDGE), dh = (pop.pinned ? Math.min(need, mostHigh(view)) : need) - view.innerHeight
      if (Math.abs(dw) < 2 && Math.abs(dh) < 2) { due.current = false; return }
      try { ours = Date.now(); view.resizeBy(Math.round(dw), Math.round(dh)); due.current = false } catch { /* not from a click */ }
    }
    const soon = () => { clearTimeout(wait.current); wait.current = view.setTimeout(fit, 30) }
    const byHand = () => { if (Date.now() - ours > 600) least = view.innerHeight }
    // the window's own observer: the page's one rests while the page is behind something
    const see = new (view as Window & typeof globalThis).ResizeObserver(soon)
    see.observe(el)
    view.addEventListener('click', soon); view.addEventListener('resize', byHand)
    return () => { see.disconnect(); view.clearTimeout(wait.current); view.removeEventListener('click', soon); view.removeEventListener('resize', byHand) }
  }, [pop, root])
}

/** The size of the window it's in. */
function useWindow(at: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const view = at.current!.ownerDocument.defaultView!, look = () => setSize({ w: view.document.documentElement.clientWidth, h: view.innerHeight })
    look(); view.addEventListener('resize', look)
    return () => view.removeEventListener('resize', look)
  }, [at])
  return size
}

/** Which limited uses show, and in what order. */
function Order({ all, shown, put }: { all: string[]; shown: string[]; put: (list: string[]) => void }) {
  const swap = (i: number) => put(shown.map((x, k) => (k === i - 1 ? shown[i] : k === i ? shown[i - 1] : x)))
  return <ul className="hot-order">{[...shown, ...all.filter((n) => !shown.includes(n))].map((n) => { const i = shown.indexOf(n); return (
    <li key={n}><button className={`small ${i >= 0 ? 'on' : ''}`} aria-pressed={i >= 0} onClick={() => put(i >= 0 ? shown.filter((x) => x !== n) : [...shown, n])}>{n}</button>{i > 0 && <button className="small" aria-label={`Move ${n} earlier`} title="Move earlier" onClick={() => swap(i)}>↑</button>}</li>) })}</ul>
}
