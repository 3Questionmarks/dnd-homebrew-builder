import { Icon } from './Icon'

/** Something you're about to do needs Concentration, and you're already concentrating on `on`. */
export function ConcWarning({ on }: { on: string }) {
  return <p className="conc-warn" role="alert"><Icon name="concentrating" /><span><b>Already concentrating</b>This will end {on}</span></p>
}
