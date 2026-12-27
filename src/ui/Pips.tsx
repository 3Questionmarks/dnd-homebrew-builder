import type { TabProps } from './common'

/** A limited use as boxes: click one to use it or get it back. */
export function Pips({ r, char, update }: Pick<TabProps, 'char' | 'update'> & { r: TabProps['comp']['resources'][number] }) {
  const used = char.resourcesUsed[r.name] ?? 0
  return (
    <span className="pips">
      {Array.from({ length: Math.max(0, r.max) }, (_, i) => (
        <button key={i} className={`pip ${i < r.max - used ? 'on' : ''}`} aria-label={`Use ${i + 1}`}
          onClick={() => update((c) => ({ ...c, resourcesUsed: { ...c.resourcesUsed, [r.name]: i < r.max - used ? r.max - i : r.max - i - 1 } }))} />
      ))}
    </span>
  )
}
