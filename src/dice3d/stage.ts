import { AmbientLight, DirectionalLight, Group, type Mesh, type MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, WebGLRenderer, Mesh as ThreeMesh } from 'three'
import type { DiceLook, TableDie } from '../engine/diceLook'
import { DiceMaker, surroundings } from './mesh'
import { shapeOf } from './shapes'
import { STEP, tumble, type Throw } from './tumble'

// The table the dice roll on: a see-through sheet over the whole page, which clicks go through.

const SPEED = { quick: 2.1, normal: 1.35, slow: 0.85 }
/** Pixels to a unit; a die is about two and a half units across. */
const SIZE = { small: 30, medium: 42, large: 60 }
const HOLD = 1900, FADE = 350, TILT = 0.22, FOV = 22

interface Playing { made: Throw; dice: Mesh[]; faint: MeshStandardMaterial[]; speed: number; at: number; settled: number | null; done: () => void }

export class Stage {
  private canvas = document.createElement('canvas')
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(FOV, 1, 1, 400)
  private table = new Group()
  private maker = new DiceMaker()
  private sun = new DirectionalLight('#ffffff', 1.8)
  private now: Playing | null = null
  private frame = 0
  private turn = 0
  private hurry = false
  broken = false

  constructor() {
    this.canvas.className = 'dice-table'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.popover = 'manual'
    this.renderer = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true })
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap
    this.canvas.addEventListener('webglcontextlost', () => { this.broken = true; this.stop() })
    this.scene.environment = surroundings(this.renderer)
    this.sun.position.set(-9, 11, 26); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5
    const s = this.sun.shadow.camera; s.left = -20; s.right = 20; s.top = 14; s.bottom = -14; s.near = 1; s.far = 70
    const felt = new ThreeMesh(new PlaneGeometry(200, 200), new ShadowMaterial({ opacity: 0.38 })); felt.receiveShadow = true
    this.scene.add(this.sun, new AmbientLight('#ffffff', 0.5), felt, this.table)
    document.body.append(this.canvas)
  }

  /** Get the first throw's slow parts done early. */
  async warm(look: DiceLook, theme: Record<string, string>) {
    if (this.now) return
    const die = await this.maker.make({ sides: 20, kind: '20', labels: shapeOf(20).numbers.map((_, i) => String(i + 1)), values: shapeOf(20).numbers.map((_, i) => i + 1), up: 20 }, look, theme)
    if (this.now) return
    die.castShadow = die.receiveShadow = true
    this.table.add(die); this.renderer.setSize(4, 4, false); this.renderer.render(this.scene, this.camera); this.table.remove(die); die.material.dispose()
  }

  /** Roll these. `settled` is called once they've stopped, or straight away if another throw takes their place. */
  async throw(dice: TableDie[], look: DiceLook, theme: Record<string, string>, still: boolean, settled: () => void) {
    const turn = ++this.turn
    this.hurry = still
    const meshes = await Promise.all(dice.map((d) => this.maker.make(d, look, theme)))
    if (turn !== this.turn || this.broken) { meshes.forEach((m) => m.material.dispose()); settled(); return }
    this.stop()
    const w = window.innerWidth, h = window.innerHeight
    const unit = Math.min(SIZE[look.size], w / 9, h / 7) * Math.min(1, Math.sqrt(14 / dice.length))
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); this.renderer.setSize(w, h, false)
    const far = h / unit / 2 / Math.tan((FOV * Math.PI) / 360)
    this.camera.aspect = w / h; this.camera.far = far * 2
    this.camera.position.set(0, -far * Math.sin(TILT), far * Math.cos(TILT)); this.camera.up.set(0, 1, 0); this.camera.lookAt(0, 0, 0); this.camera.updateProjectionMatrix()
    const wide = Math.max(1, Math.sqrt(dice.length / 14))
    const made = tumble(dice.map((d) => ({ sides: d.sides, spot: shapeOf(d.sides).numbers.indexOf(d.up) })), { x: Math.max(2.8, Math.min(12 * wide, w / unit / 2 - 0.6)), y: Math.max(2.8, Math.min(6.5 * wide, h / unit / 2 - 1)) })
    meshes.forEach((m, i) => { m.castShadow = m.receiveShadow = true; m.material.transparent = !!dice[i].dropped; this.table.add(m) })
    this.now = { made, dice: meshes, faint: meshes.flatMap((m, i) => (dice[i].dropped ? [m.material] : [])), speed: SPEED[look.speed], at: performance.now(), settled: null, done: settled }
    this.canvas.style.opacity = '1'
    // again each time, so that it's over any popup opened since
    if (this.canvas.matches(':popover-open')) this.canvas.hidePopover()
    this.canvas.showPopover?.()
    if (this.hurry) this.finish()
    this.frame = requestAnimationFrame(this.draw)
  }

  /** Skip to where they land, or will when they're ready to throw. */
  finish() { this.hurry = true; if (this.now && this.now.settled === null) this.now.at = -1e9 }
  /** Take away dice that have stopped. */
  clear() { if (this.now?.settled) this.now.settled = Math.min(this.now.settled, performance.now() - HOLD) }

  private draw = (time: number) => {
    const p = this.now
    if (!p) return
    const { steps, dice } = p.made, s = Math.max(0, Math.min(steps, (((time - p.at) / 1000) * p.speed) / STEP)), a = Math.floor(s), b = Math.min(steps, a + 1), k = s - a
    p.dice.forEach((m, i) => {
      const path = dice[i].path, o = a * 7, n = b * 7, at = (j: number) => path[o + j] + (path[n + j] - path[o + j]) * k
      m.position.set(at(0), at(1), at(2))
      const flip = path[o + 3] * path[n + 3] + path[o + 4] * path[n + 4] + path[o + 5] * path[n + 5] + path[o + 6] * path[n + 6] < 0 ? -1 : 1
      const turn = (j: number) => path[o + j] * (1 - k) + flip * path[n + j] * k
      m.quaternion.set(turn(3), turn(4), turn(5), turn(6)).normalize()
    })
    if (s >= steps && p.settled === null) { p.settled = time; p.done() }
    const since = p.settled === null ? 0 : time - p.settled
    for (const m of p.faint) { m.opacity = 1 - 0.65 * Math.min(1, since / 250) }
    if (since > HOLD + FADE) { this.stop(); return }
    this.canvas.style.opacity = String(1 - Math.max(0, since - HOLD) / FADE)
    this.renderer.render(this.scene, this.camera)
    this.frame = requestAnimationFrame(this.draw)
  }

  private stop() {
    cancelAnimationFrame(this.frame)
    const p = this.now
    this.now = null
    if (!p) return
    if (p.settled === null) p.done()
    p.dice.forEach((m) => { this.table.remove(m); (m.material as MeshStandardMaterial).dispose() })
    if (this.canvas.matches(':popover-open')) this.canvas.hidePopover()
  }
}
