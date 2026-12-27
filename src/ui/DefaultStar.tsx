import type { TabProps } from './common'

/** The attack the Attack menu opens on. */
export function DefaultStar({ name, char, update }: Pick<TabProps, 'char' | 'update'> & { name: string }) {
  const on = char.defaultAttack === name
  return <button className={`atk-default ${on ? 'on' : ''}`} aria-pressed={on} title={on ? 'Default for the Attack menu (click to clear)' : 'Make this the default for the Attack menu'}
    onClick={(ev) => { ev.stopPropagation(); update((c) => ({ ...c, defaultAttack: c.defaultAttack === name ? undefined : name })) }}>{on ? '★' : '☆'}</button>
}
