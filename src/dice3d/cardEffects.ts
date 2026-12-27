import { Color, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import type { DiceEffect } from '../engine/diceLook'
import { EFFECT_TIME, setOff } from './effects'

// What goes off around a card when it's revealed: the same as around a die (effects.ts), on a sheet over the whole table.

const FOV = 22, /** a card is this many units across; an effect reaches about four from its middle */ ACROSS = 3.9

export class CardEffects {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(FOV, 1, 1, 400)
  private now: { effect: ReturnType<typeof setOff>; at: number } | null = null
  private frame = 0
  private broken = false

  private canvas = document.createElement('canvas')

  constructor(table: HTMLElement) {
    this.canvas.className = 'dk-fx'; this.canvas.setAttribute('aria-hidden', 'true'); table.append(this.canvas)
    this.renderer = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, stencil: true })
    this.canvas.addEventListener('webglcontextlost', () => { this.broken = true; this.stop() })
  }

  /** Around a card that's here on the screen. */
  go(kinds: DiceEffect[], colour: string, card: DOMRect) {
    this.stop()
    if (this.broken || !kinds.length) return
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, unit = card.width / ACROSS, far = h / unit / 2 / Math.tan((FOV * Math.PI) / 360), at = this.canvas.getBoundingClientRect()
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h; this.camera.far = far * 2; this.camera.position.set(0, 0, far); this.camera.updateProjectionMatrix()
    // light shows better than the card's own colour when that's dark
    const c = new Color(colour), { l } = c.getHSL({ h: 0, s: 0, l: 0 })
    if (l < 0.5) c.offsetHSL(0, 0, 0.5 - l)
    const effect = setOff(kinds, [(card.left + card.width / 2 - at.left - w / 2) / unit, -(card.top + card.height / 2 - at.top - h / 2) / unit, 0.1], () => `#${c.getHexString()}`, FOV)
    this.scene.add(effect.add)
    this.now = { effect, at: performance.now() }
    this.frame = requestAnimationFrame(this.draw)
  }
  private draw = (time: number) => {
    if (!this.now) return
    const t = Math.max(0, time - this.now.at) / 1000
    if (t > EFFECT_TIME) { this.stop(); return }
    this.now.effect.at(t)
    this.renderer.render(this.scene, this.camera)
    this.frame = requestAnimationFrame(this.draw)
  }
  stop() {
    cancelAnimationFrame(this.frame)
    if (!this.now) return
    this.scene.remove(this.now.effect.add); this.now.effect.close(); this.now = null
    if (!this.broken) this.renderer.clear()
  }
  close() { this.stop(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove() }
}
