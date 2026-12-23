import { useEffect } from 'react'
import { lendImage } from '../engine/images'
import type { Member } from '../online/campaigns'
import { getPartyPicture } from '../online/party'
import { usePicture } from './usePicture'

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('')

/** Another player's portrait, fetched the first time it's needed. */
export function useMemberPicture(m: Member) {
  const img = m.portrait?.img, file = m.portrait?.file, path = `${m.folder}/${m.character}/${file}`
  useEffect(() => { if (img && file) void lendImage(img, file, () => getPartyPicture(path)).catch(() => {}) }, [img, file, path])
  return usePicture(img)
}

/** Someone in the party: their portrait, or their initials. */
export function Face({ m }: { m: Member }) {
  const pic = useMemberPicture(m)
  return <span className={pic ? 'has-pic' : undefined} title={`${m.name} (${m.mine ? 'you' : m.player})`}>{pic ? <img src={pic} alt="" /> : initials(m.name)}</span>
}
