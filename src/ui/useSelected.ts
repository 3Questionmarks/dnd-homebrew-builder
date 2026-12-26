import { useEffect, useState, type RefObject } from 'react'

/** What's selected in a text box, as [from, to]. React's onSelect misses a drag that's let go outside the box. */
export function useSelected(area: RefObject<HTMLTextAreaElement | null>, open = true) {
  const [picked, setPicked] = useState<[number, number]>([0, 0])
  useEffect(() => {
    const a = area.current
    if (!a) return
    // not 'input': setting state there puts the old text back before React has read the new
    const look = () => setPicked([a.selectionStart, a.selectionEnd]), all = ['select', 'keyup', 'mouseup']
    for (const t of all) a.addEventListener(t, look)
    return () => { for (const t of all) a.removeEventListener(t, look) }
  }, [area, open])
  return picked
}
