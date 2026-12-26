/** Passes on the latest of many quick changes a few times a second: less often the longer each takes, and always the last one. */
export function follow<T>(apply: (v: T) => void, caughtUp: () => void) {
  let next: { v: T } | null = null, busy = false
  const send = () => {
    if (!next) { busy = false; caughtUp(); return }
    const { v } = next, from = performance.now()
    next = null; busy = true
    apply(v)
    // the first timer comes round once the page has been drawn again
    setTimeout(() => setTimeout(send, Math.max(60, performance.now() - from)))
  }
  return {
    set(v: T) { next = { v }; if (!busy) send() },
    /** Pass on what's waiting, now. */
    flush() { if (next) { const { v } = next; next = null; apply(v) } },
  }
}
