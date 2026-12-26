import { AmbientLight, DirectionalLight, Group, type Mesh, type MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from 'three'
import type { DiceLook, TableDie } from '../engine/diceLook'
import { DiceMaker, surroundings } from './mesh'
import { qAxis, qBetween, qMul, qTurn, readUp, shapeOf, times, type Q4 } from './shapes'

/** Dice to look at in the settings: they turn together as they're dragged. */
export class Preview {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(20, 1, 1, 200)
  private maker = new DiceMaker()
  private dice: Group[] = []
  private turned = new Quaternion()
  private seq = 0

  private canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
    this.scene.environment = surroundings(this.renderer)
    const sun = new DirectionalLight('#ffffff', 1.8); sun.position.set(-6, 9, 12)
    this.scene.add(sun, new AmbientLight('#ffffff', 0.5))
  }

  private next: (() => Promise<void>) | null = null
  private busy = false
  /** `reset`: turn them back to face you. Asked again before they're ready, it goes on to the latest when they are, so they keep changing while a colour does. */
  async show(dice: TableDie[], look: DiceLook, theme: Record<string, string>, reset: boolean) {
    const again = reset || this.resets
    this.resets = again
    this.next = () => { this.resets = false; return this.make(dice, look, theme, again) }
    if (this.busy) return
    this.busy = true
    try { while (this.next) { const go = this.next; this.next = null; await go() } } finally { this.busy = false }
  }
  /** a turn back that's still to be done */
  private resets = false

  private async make(dice: TableDie[], look: DiceLook, theme: Record<string, string>, reset: boolean) {
    const seq = this.seq, made: Awaited<ReturnType<DiceMaker['make']>>[] = []
    for (const d of dice) {
      made.push(await this.maker.make(d, look, theme))
      await new Promise((go) => setTimeout(go))
    }
    if (seq !== this.seq) { made.forEach((m) => m.material.dispose()); return }
    this.empty()
    if (reset) this.turned.identity()
    this.dice = made.map((m, i) => {
      // the number that's up faces the viewer, tipped back a little to show the sides
      const shape = shapeOf(dice[i].sides), spot = shape.numbers.indexOf(dice[i].up)
      const towards = shape.sides === 4 ? times(readUp(shape, spot), -1) : shape.spots[spot], q = qBetween(towards, [0, 0, 1])
      const up = qTurn(q, shape.sides === 4 ? shape.spots[spot] : readUp(shape, spot)), straight: Q4 = qMul(qAxis([0, 0, 1], Math.atan2(up[0], up[1])), q)
      m.quaternion.set(...qMul(qAxis([1, 0, 0], 0.2), qMul(qAxis([0, 1, 0], -0.24), straight)))
      const g = new Group(); g.add(m); this.scene.add(g)
      return g
    })
    this.draw()
  }

  /** Turn them by a drag of this many pixels. */
  drag(dx: number, dy: number) {
    const by = new Vector3(dy, dx, 0), n = by.length()
    if (!n) return
    this.turned.premultiply(new Quaternion().setFromAxisAngle(by.normalize(), n / 90))
    this.draw()
  }

  draw() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, n = this.dice.length
    if (!w || !h || !n) return
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); this.renderer.setSize(w, h, false)
    // as many in a row as makes them biggest
    let across = 1, unit = 0
    for (let a = 1; a <= n; a++) { const u = Math.min(w / a, h / Math.ceil(n / a)); if (u > unit) { unit = u; across = a } }
    const down = Math.ceil(n / across), step = 2.75, tall = (h / unit) * step
    this.dice.forEach((g, i) => {
      const row = Math.floor(i / across), inRow = row === down - 1 ? n - row * across : across
      g.position.set((i % across - (inRow - 1) / 2) * step, ((down - 1) / 2 - row) * step, 0)
      g.quaternion.copy(this.turned)
    })
    this.camera.aspect = w / h; this.camera.position.z = tall / 2 / Math.tan((20 * Math.PI) / 360) + 1; this.camera.updateProjectionMatrix()
    this.renderer.render(this.scene, this.camera)
  }

  private empty() {
    for (const g of this.dice) { this.scene.remove(g); ((g.children[0] as Mesh).material as MeshStandardMaterial).dispose() }
    this.dice = []
  }
  close() { this.seq++; this.next = null; this.empty(); this.maker.clear(); this.renderer.dispose(); this.renderer.forceContextLoss() }
}
