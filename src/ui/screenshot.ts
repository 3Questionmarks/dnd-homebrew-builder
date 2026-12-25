/** Whether the browser can take a picture of its own tab. Phones and tablets can't. */
export const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia

const LONGEST = 2000
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Drawn no bigger than it needs to be, in whichever small format the browser can write. */
function pack(from: CanvasImageSource, w: number, h: number): string {
  const k = Math.min(1, LONGEST / Math.max(w, h)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(from, 0, 0, c.width, c.height)
  const webp = c.toDataURL('image/webp', 0.88)
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.88)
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
