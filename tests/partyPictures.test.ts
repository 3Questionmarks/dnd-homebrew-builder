// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'

// The campaign is remembered between visits, so its portraits are asked for before the sign-in has been checked.
const PIC = 'data:image/png;base64,AAAA', PATH = 'ann/vex/img1-abc'
const online = vi.hoisted(() => ({ download: vi.fn(), rpc: vi.fn(), session: null as null | ((u: { id: string; name: string }) => void) }))
vi.mock('../src/online/cloud', () => ({
  Offline: class extends Error {}, SignedOut: class extends Error {},
  cloud: { rpc: online.rpc, download: online.download, files: async () => [], listen: () => () => {} },
  onSession: (f: NonNullable<typeof online.session>) => { online.session = f },
}))
vi.mock('../src/online/bases', () => ({ getBase: async () => undefined, putBase: async () => {} })) // no IndexedDB here

async function open() {
  vi.resetModules()
  localStorage.setItem('dndb.auth', '{}')
  const session = await import('../src/online/session'), { showPicture } = await import('../src/online/pictures'), { getImage } = await import('../src/engine/images')
  session.startOnline()
  const signIn = async () => {
    await vi.waitFor(() => expect(online.session).not.toBeNull())
    online.session!({ id: 'bob', name: 'Bob' })
    await vi.waitFor(() => expect(session.onlineState().phase).toBe('in'))
  }
  return { session, showPicture, getImage, signIn }
}
beforeEach(() => {
  localStorage.clear()
  online.session = null
  online.download.mockReset().mockResolvedValue(PIC)
  online.rpc.mockReset().mockResolvedValue({ characters: [], account: null, version: 1 })
})

it('shows a portrait asked for before the page has signed in', async () => {
  const { showPicture, getImage, signIn } = await open()
  showPicture('img1', PATH)
  await new Promise((r) => setTimeout(r, 20))
  expect(online.download).not.toHaveBeenCalled()
  await signIn()
  await vi.waitFor(async () => expect(await getImage('img1')).toBe(PIC))
  expect(online.download).toHaveBeenCalledExactlyOnceWith(PATH)
})

it('tries again after the connection drops', async () => {
  const { session, showPicture, getImage, signIn } = await open()
  await signIn()
  await session.syncNow()
  online.download.mockRejectedValueOnce(new Error('offline'))
  showPicture('img1', PATH)
  await vi.waitFor(() => expect(online.download).toHaveBeenCalledTimes(1))
  expect(await getImage('img1')).toBeUndefined()
  await session.syncNow()
  expect(session.onlineState().error).toBe('')
  await vi.waitFor(async () => expect(await getImage('img1')).toBe(PIC))
})

it("doesn't keep asking for a picture that's gone", async () => {
  const { session, showPicture, signIn } = await open()
  await signIn()
  online.download.mockResolvedValue(undefined)
  showPicture('img1', PATH)
  await vi.waitFor(() => expect(online.download).toHaveBeenCalledTimes(1))
  await session.syncNow()
  await session.syncNow()
  expect(online.download).toHaveBeenCalledTimes(1)
})
