/** Whether the browser can take a picture of its own tab. Phones and tablets can't. */
export const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia

const LONGEST = 2000
/** Characters in one picture, as set in the database (public.send_report). */
const BIGGEST = 1_500_000
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Drawn no bigger than it needs to be, in whichever small format the browser can write. */
function pack(from: CanvasImageSource, w: number, h: number): string {
  const k = Math.min(1, LONGEST / Math.max(w, h)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(from, 0, 0, c.width, c.height)
  let url = ''
  for (const q of [0.88, 0.7, 0.5, 0.3]) {
    url = c.toDataURL('image/webp', q)
    if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', q)
    if (url.length <= BIGGEST) break
  }
  return url
}

/** A picture from a file, paste or edit, made small enough to send. */
export async function packPicture(src: Blob | string): Promise<string> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return pack(img, img.naturalWidth, img.naturalHeight)
  } catch { throw new Error("That picture couldn't be opened.") } finally { if (url !== src) URL.revokeObjectURL(url) }
}

/** One picture of what's on screen. The browser asks first; null if the player says no. */
export async function capture(): Promise<string | null> {
  let stream: MediaStream
  try {
    // Chrome and Edge offer this tab straight away; others ask which window or screen
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions)
  } catch (e) {
    if ((e as Error).name === 'NotAllowedError' && !/system/i.test((e as Error).message)) return null
    throw new Error("The browser couldn't take a screenshot. You can take one yourself and paste or upload it.")
  }
  try {
    const v = document.createElement('video')
    v.muted = true; v.srcObject = stream
    await v.play()
    await wait(400) // the browser's own question is off the screen by then
    return pack(v, v.videoWidth, v.videoHeight)
  } finally { stream.getTracks().forEach((t) => t.stop()) }
}
