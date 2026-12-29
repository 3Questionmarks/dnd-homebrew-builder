/** Beside something a character still has though its source is switched off. */
export const OffTag = ({ by }: { /** the names of the homebrew that replaces it */ by?: string[] }) => by?.length
  ? <span className="off-tag" title={`Replaced by ${by.join(' or ')}. It still works here, but it can't be chosen again.`}>Replaced</span>
  : <span className="off-tag" title="This is switched off in the rules, under Sources or Homebrew. It still works here, but it can't be chosen again.">Switched off</span>
