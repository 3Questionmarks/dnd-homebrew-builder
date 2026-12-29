// Bringing homebrew in from files, and taking it out as one.
import { homebrewEntries, withNeeds, type HomebrewEntry } from './homebrew'
import { buildRegistry, type LocalFile } from './loader'

/** Bigger than this, a file is left out: homebrew is text, so it's not one. */
export const MAX_IMPORT = 2 * 1024 * 1024

export interface IncomingFile {
  file: LocalFile
  entries: { key: string; name: string; kind: string; /** not here yet, in place of one of yours, or in place of one of the app's */ is: 'new' | 'yours' | 'app'; /** the file of yours it's in now */ in?: string }[]
  /** a file of yours with this name, which it replaces */
  replaces?: string
  /** just the same as the one of yours with its name */
  same: boolean
  errors: string[]
  tooBig: boolean
}

/** What each file would add or change, before anything is. */
export function importPlan(incoming: LocalFile[], files: LocalFile[], isCore: (e: { kind: string; key: string }) => boolean): IncomingFile[] {
  const mine = homebrewEntries(files)
  return incoming.map((file) => {
    const tooBig = file.text.length > MAX_IMPORT, had = files.find((f) => f.name === file.name)
    const entries = tooBig ? [] : homebrewEntries([file]).map((e) => { const was = mine.find((m) => m.key === e.key && m.file !== file.name)
      return { key: e.key, name: e.name, kind: e.kind, is: (was ? 'yours' : isCore(e) ? 'app' : 'new') as 'new' | 'yours' | 'app', ...(was ? { in: was.file } : {}) } })
    const errors = tooBig ? [] : buildRegistry([file]).errors.filter((x) => x.file.endsWith(file.name)).map((x) => x.message)
    return { file, entries, ...(had ? { replaces: had.name } : {}), same: had?.text === file.text, errors, tooBig }
  })
}

/** The files with these added; one with the name of one already there takes its place, and a file of yours with nothing left that isn't brought in again goes. */
export function applyImport(files: LocalFile[], incoming: LocalFile[]): LocalFile[] {
  const brought = new Set(homebrewEntries(incoming).map((e) => e.key))
  const kept = files.filter((f) => incoming.some((x) => x.name === f.name) || !(() => { const has = homebrewEntries([f]); return has.length > 0 && has.every((e) => brought.has(e.key)) })())
  return [...kept.map((f) => incoming.find((x) => x.name === f.name) ?? f), ...incoming.filter((x) => !files.some((f) => f.name === x.name))]
}

/** These, with what they need, as one file of YAML documents */
export function exportText(chosen: HomebrewEntry[], all: HomebrewEntry[]): string {
  const list = withNeeds(chosen, all)
  return `# Homebrew from 3Qs House Rules: ${list.length} thing${list.length === 1 ? '' : 's'}. Import it on the Homebrew page.\n${list.map((e) => e.text.trimEnd()).join('\n---\n')}\n`
}
