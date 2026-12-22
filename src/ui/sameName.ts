const plain = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase()

/** What has to be typed to confirm deleting something: its name, or "delete" when it has none. */
export const wordFor = (name: string) => name.replace(/\s+/g, ' ').trim() || 'delete'

/** Whether what was typed is the name asked for. Capitals, extra spaces and curly quotes (which phones add) don't matter. */
export const sameName = (typed: string, name: string) => plain(typed) === plain(wordFor(name))
