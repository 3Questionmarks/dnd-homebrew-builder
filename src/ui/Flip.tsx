import { useEffect } from 'react'
import { useCampaigns } from '../online/campaigns'
import { go, hrefOf, useRoute, type Route } from '../route'

// where each side was left, until the page is reloaded: the campaign's page, the sheet's tab, and how far down
const left = new Map<string, { parts: string[]; y: number }>()
/** The character last open in each campaign. */
const lastChar = new Map<string, string>()

/** Where the button goes: from a character to its campaign, or from a campaign to the player's character in it. */
export function flipTo({ page, parts }: Route, byChar: Record<string, string>, last?: string): Route | null {
  const id = parts[0]
  if (page === 'characters' && id && byChar[id]) return { page: 'campaigns', parts: [byChar[id]] }
  if (page !== 'campaigns' || !id) return null
  const mine = Object.keys(byChar).filter((c) => byChar[c] === id), to = last && mine.includes(last) ? last : mine[0]
  return to ? { page: 'characters', parts: [to] } : null
}

/** In the top bar: one press between a character's sheet and its campaign, each as it was left. */
export function Flip() {
  const route = useRoute(), { byChar, campaigns } = useCampaigns(), [id] = route.parts
  const inCampaign = route.page === 'characters' && id ? byChar[id] : undefined
  useEffect(() => { if (inCampaign) lastChar.set(inCampaign, id) }, [inCampaign, id])
  const to = flipTo(route, byChar, lastChar.get(id))
  if (!to || (to.page === 'campaigns' && !campaigns.some((c) => c.id === to.parts[0]))) return null
  const was = left.get(to.parts[0]), parts = was?.parts ?? to.parts
  const flip = () => {
    left.set(id, { parts: route.parts, y: window.scrollY })
    go(to.page, ...parts)
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, was?.y ?? 0)))
  }
  return <a className="flip" role="button" href={hrefOf(to.page, ...parts)} onClick={(e) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); flip() }}>⇄ {to.page === 'campaigns' ? 'Campaign' : 'Sheet'}</a>
}
