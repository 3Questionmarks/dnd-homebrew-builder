import { campaigns, onCampaigns, type Campaign } from '../online/campaigns'
import { toAnswer } from '../online/gifts'
import { othersDraws } from '../online/draws'
import { asksToPass } from '../online/timeAsks'
import { alertSound, type Alert } from './index'

// Says so when the party's game is waiting for this player: their turn, a roll the DM asks for, a rest, a gift, or time to pass. And when someone draws from a deck.

const RANKED: Alert[] = ['turn', 'ask', 'notice']
/** Everything that waits for this player, each with a key of its own. `gifts`: the ones to answer. */
export function waitingFor(cs: Campaign[], gifts: string[] = []): Map<string, Alert> {
  const all = new Map<string, Alert>(gifts.map((g) => [`gift ${g}`, 'notice']))
  for (const c of cs) {
    const mine = (character: string | null) => c.members.some((m) => m.mine && m.character === character)
    // before there's an order everyone acts together
    for (const f of c.fights ?? []) if (f.ordered) for (const e of f.entries) if (e.state === 'acting' && mine(e.character)) all.set(`turn ${f.id} ${f.round} ${e.id}`, 'turn')
    for (const k of c.checks ?? []) for (const a of k.answers) if (a.state === 'asked' && mine(a.character)) all.set(`roll ${k.id} ${a.character}`, 'ask')
    for (const r of c.rests ?? []) if (!r.done) for (const a of r.answers) if (a.state === 'asked' && mine(a.character)) all.set(`rest ${r.id} ${a.character}`, 'ask')
    for (const { m, asks } of asksToPass(c)) for (const a of asks) all.set(`time ${m.character} ${a.uid}`, 'notice')
    for (const { d } of othersDraws(c)) all.set(`draw ${d.id}`, 'notice')
  }
  return all
}

const CLAIM = 'dndb.sound.said'
/** With the site open in several tabs, only the first to notice says so. */
function claim(key: string) {
  try {
    const [was, at] = JSON.parse(localStorage.getItem(CLAIM) ?? '["",0]') as [string, number]
    if (was === key && Date.now() - at < 60_000) return false
    localStorage.setItem(CLAIM, JSON.stringify([key, Date.now()]))
  } catch { /* no harm in both */ }
  return true
}

export function startPartySounds() {
  let user: string | null | undefined, seen = new Set<string>()
  const look = () => {
    const s = campaigns(), now = waitingFor(s.campaigns, toAnswer(s.campaigns).map((g) => g.gift.id)), fresh = [...now].filter(([k]) => !seen.has(k))
    // what was already waiting when the page opened, or this player signed in, isn't news
    const first = user !== s.user || !s.campaigns.length
    user = s.user; // time asked for again, for the next fight's arrows, is news again
    seen = new Set([...[...seen].filter((k) => !k.startsWith('time ')), ...now.keys()])
    if (first || !fresh.length) return
    const what = RANKED.find((a) => fresh.some(([, x]) => x === a))!
    if (claim(fresh.map(([k]) => k).toSorted().join())) alertSound(what)
  }
  look()
  onCampaigns(look)
}
