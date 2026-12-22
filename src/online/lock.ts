const NAME = 'dndb-online'
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks)

/** One tab at a time: two saving at once would each see the other's half-finished work. */
export const withLock = async <T>(fn: () => Promise<T>, name = NAME): Promise<T> => (locks() ? await locks()!.request(name, fn) : fn())

/** For clearing unused pictures: skipped while syncing, when a picture can arrive just before the character that uses it. */
export async function ifUnlocked(fn: () => Promise<unknown>) {
  if (!locks()) { await fn(); return }
  await locks()!.request(NAME, { ifAvailable: true }, async (l) => { if (l) await fn() })
}
