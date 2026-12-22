import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { itemOf } from '../engine/compute'
import type { Character, Registry } from '../engine/types'
import { rarityClass } from './EquipmentTab'

/** Item names that have a rarity (magic items), with their rarity; longest first so "+1 Longsword" beats "Longsword". */
type Names = { re: RegExp | null; rarity: Map<string, string>; color?: Map<string, string>; effRe?: RegExp | null }
export const ItemNamesCtx = createContext<Names>({ re: null, rarity: new Map() })

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function useItemNames(reg: Registry, char?: Character): Names {
  return useMemo(() => {
    const rarity = new Map<string, string>()
    for (const it of Object.values(reg.items)) if (it.rarity) rarity.set(it.name, it.rarity)
    // the character's own items: configured versions ("+2 Longsword", "Feather Token (Tree)") and custom ones
    const color = new Map<string, string>()
    for (const e of char?.inventory ?? []) {
      const it = itemOf(reg, e)
      if (it?.rarity) rarity.set(it.name, it.rarity)
      if (it?.color) { color.set(it.name, it.color); if (!rarity.has(it.name)) rarity.set(it.name, '') }
    }
    const names = [...rarity.keys()].sort((a, b) => b.length - a.length)
    const re = names.length ? new RegExp(`(?<![\\w+])(${names.map(esc).join('|')})(?!\\w)`, 'g') : null
    // effect names (Blessed, Hasted…) get one shared colour in roll names
    const effs = (reg.rules.effects ?? []).map((e) => e.name).sort((a, b) => b.length - a.length)
    const effRe = effs.length ? new RegExp(`(?<!\\w)(${effs.map(esc).join('|')})(?!\\w)`, 'g') : null
    return { re, rarity, color, effRe }
  }, [reg, char?.inventory])
}

/** Text with magic item names in their rarity colour, and "(Crit)", Advantage and Disadvantage highlighted. */
export function ItemText({ text }: { text: string }) {
  const { re, rarity, color, effRe } = useContext(ItemNamesCtx)
  const out: ReactNode[] = []
  const crit = /\(Crit\)|\bDisadvantage\b|\bAdvantage\b/g
  const push = (s0: string, k0: string) => {
    if (!effRe) return pushPlain(s0, k0)
    let l = 0
    for (const m of s0.matchAll(effRe)) {
      if (m.index! > l) pushPlain(s0.slice(l, m.index), `${k0}e${l}`)
      out.push(<span key={`${k0}f${m.index}`} className="effect-text">{m[1]}</span>)
      l = m.index! + m[0].length
    }
    if (l < s0.length) pushPlain(s0.slice(l), `${k0}e${l}`)
  }
  const pushPlain = (s: string, k: string) => {
    let last = 0
    for (const m of s.matchAll(crit)) {
      if (m.index! > last) out.push(s.slice(last, m.index))
      out.push(<span key={`${k}c${m.index}`} className={m[0] === 'Advantage' ? 'edge-up' : m[0] === 'Disadvantage' ? 'edge-down' : 'crit-text'}>{m[0]}</span>)
      last = m.index! + m[0].length
    }
    if (last < s.length) out.push(s.slice(last))
  }
  if (!re) { push(text, 't'); return <>{out}</> }
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) push(text.slice(last, m.index), `t${last}`)
    out.push(<span key={`i${m.index}`} className={`item-name ${rarityClass(rarity.get(m[1]) || undefined)}`} style={color?.get(m[1]) ? { color: color.get(m[1]) } : undefined}>{m[1]}</span>)
    last = m.index! + m[0].length
  }
  if (last < text.length) push(text.slice(last), `t${last}`)
  return <>{out}</>
}
