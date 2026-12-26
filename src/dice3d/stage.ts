import { AmbientLight, DirectionalLight, Group, type Mesh, type MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, ReplaceStencilOp, Scene, ShadowMaterial, Vector3, WebGLRenderer, Mesh as ThreeMesh } from 'three'
import { effectColour, layersOf, pickPhysics, SPEED, type DiceLook, type TableDie } from '../engine/diceLook'
import { CALM, DIE_MARK, EFFECT_TIME, setOff } from './effects'
import { effectSound, throwSound, type ThrowSound } from '../sound/dice'
import type { Playing as Sounding } from '../sound'
import { DiceMaker, surroundings } from './mesh'
import { shapeOf, type V3 } from './shapes'
import { skinOf } from './skin'
import { STEP, tumble, type Throw } from './tumble'

// The table the dice roll on: a see-through sheet over the whole page, which clicks go through.

/** Pixels to a unit; a die is about two and a half units across. */
const SIZE = { small: 30, medium: 42, large: 60 }
const HOLD = 1900, FADE = 350, TILT = 0.22, FOV = 22, EDGE_AT = 2

interface Playing { made: Throw; dice: Mesh[]; faint: { m: MeshStandardMaterial; from: number }[]; speed: number; at: number; settled: number | null; hold: number; done: () => void; effect?: ReturnType<typeof setOff>; name: V3; sound: ThrowSound; /** the effects', which start once the dice have stopped */ boom: () => Sounding; booming?: Sounding }

export interface ThrowOptions {
  look: DiceLook; theme: Record<string, string>
  /** show them already landed */
  still: boolean
  /** whose dice they are, when they aren't this player's */
  who?: string
  /** called once they've stopped, or straight away if another throw takes their place */
  settled: () => void
}

export class Stage {
  private canvas = document.createElement('canvas')
  private label = document.createElement('div')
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
    this.renderer = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, stencil: true })
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap
    this.canvas.addEventListener('webglcontextlost', () => { this.broken = true; this.stop() })
    this.scene.environment = surroundings(this.renderer)
    this.sun.position.set(-9, 11, 26); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5
    const s = this.sun.shadow.camera; s.near = 1
    const felt = new ThreeMesh(new PlaneGeometry(200, 200), new ShadowMaterial({ opacity: 0.38 })); felt.receiveShadow = true
    this.scene.add(this.sun, new AmbientLight('#ffffff', 0.5), felt, this.table)
    this.label.className = 'dice-who'; this.label.setAttribute('aria-hidden', 'true'); this.label.popover = 'manual'
    document.body.append(this.canvas, this.label)
  }

  /** Get the first throw's slow parts done early. */
  async warm(look: DiceLook, theme: Record<string, string>) {
    if (this.now) return
    const die = await this.maker.make({ sides: 20, kind: '20', labels: shapeOf(20).numbers.map((_, i) => String(i + 1)), values: shapeOf(20).numbers.map((_, i) => i + 1), up: 20 }, look, theme)
    if (this.now) return
    die.castShadow = die.receiveShadow = true
    this.table.add(die); this.renderer.setSize(4, 4, false); this.renderer.render(this.scene, this.camera); this.table.remove(die); die.material.dispose()
  }

  /** Roll these. */
  async throw(dice: TableDie[], { look, theme, still, who, settled }: ThrowOptions) {
    const turn = ++this.turn
    this.hurry = still
    const meshes = await Promise.all(dice.map((d) => this.maker.make(d, look, theme)))
    if (turn !== this.turn || this.broken) { meshes.forEach((m) => m.material.dispose()); settled(); return }
    this.stop()
    const w = window.innerWidth, h = window.innerHeight
    const unit = Math.min(SIZE[look.size] * (who ? 0.8 : 1), w / 9, h / 7) * Math.min(1, Math.sqrt(14 / dice.length))
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); this.renderer.setSize(w, h, false)
    const far = h / unit / 2 / Math.tan((FOV * Math.PI) / 360)
    this.camera.aspect = w / h; this.camera.far = far * 2
    this.camera.position.set(0, -far * Math.sin(TILT), far * Math.cos(TILT)); this.camera.up.set(0, 1, 0); this.camera.lookAt(0, 0, 0); this.camera.updateProjectionMatrix()
    // the table ends where the screen does, at about a die's height. It's seen at an angle, so its middle isn't the screen's
    this.camera.updateMatrixWorld()
    const seen = (x: number, y: number) => { const v = new Vector3(x, y, 0.5).unproject(this.camera).sub(this.camera.position); return v.multiplyScalar((EDGE_AT - this.camera.position.z) / v.z).add(this.camera.position) }
    const near = seen(1, -1), top = seen(0, 1).y, half = { x: Math.max(2.8, near.x), y: Math.max(2.8, (top - near.y) / 2) }, middle = (top + near.y) / 2
    this.table.position.y = middle
    const s = this.sun.shadow.camera, across = Math.max(half.x, half.y) + 6; s.left = -across; s.right = across; s.top = across; s.bottom = -across; s.far = 40 + across * 2; s.updateProjectionMatrix()
    const made = tumble(dice.map((d) => ({ sides: d.sides, spot: shapeOf(d.sides).numbers.indexOf(d.up) })), half, dice.map(() => pickPhysics(look.physics)), look.natural)
    meshes.forEach((m) => { m.castShadow = m.receiveShadow = true; m.material.stencilWrite = true; m.material.stencilRef = DIE_MARK; m.material.stencilZPass = ReplaceStencilOp; this.table.add(m) })
    const place = (i: number): V3 => { const o = made.steps * 7, p = made.dice[i].path; return [p[o], p[o + 1], p[o + 2]] }
    // the effect waits for the dice to stop
    const at = dice.findIndex((d) => d.special), special = at < 0 ? undefined : dice[at].special, layers = special ? layersOf(look[special]).filter((e) => e === 'die' || !still || CALM.includes(e)) : [], wanted = layers.filter((e) => e !== 'die')
    const effect = special && wanted.length ? setOff(layers, place(at), (e) => effectColour(look[special], special, e), this.camera.fov) : undefined
    // the name goes under the lowest of them
    const lowest = dice.map((_, i) => place(i)).reduce((a, b) => (b[1] < a[1] ? b : a))
    const sound = throwSound(dice.map((d) => skinOf(look, d.kind, theme).finish), made.hits, STEP / SPEED[look.speed], !!who)
    this.now = { sound, boom: () => effectSound(wanted, !!who), effect, hold: effect ? Math.max(HOLD, EFFECT_TIME * 1000) : HOLD, name: [lowest[0], lowest[1] - 1.5 + middle, 0], made, dice: meshes, faint: meshes.flatMap((m, i) => (dice[i].dropped ? [{ m: m.material, from: m.material.opacity }] : [])), speed: SPEED[look.speed], at: performance.now(), settled: null, done: settled }
    this.canvas.style.opacity = '1'
    // again each time, so that it's over any popup opened since
    if (this.canvas.matches(':popover-open')) this.canvas.hidePopover()
    this.canvas.showPopover?.()
    this.label.textContent = who ?? ''
    if (who) {
      const v = new Vector3(...this.now.name).project(this.camera)
      this.label.style.left = `${Math.max(70, Math.min(w - 70, ((v.x + 1) / 2) * w))}px`; this.label.style.top = `${Math.min(h - 34, ((1 - v.y) / 2) * h)}px`
    }
    if (this.hurry) this.finish()
    this.frame = requestAnimationFrame(this.draw)
  }

  /** Skip to where they land, or will when they're ready to throw. */
  finish() { this.hurry = true; if (this.now && this.now.settled === null && this.now.at > 0) { this.now.at = -1e9; this.now.sound.land() } }
  /** Take away dice that have stopped. */
  clear() { if (this.now?.settled) this.now.settled = Math.min(this.now.settled, performance.now() - this.now.hold) }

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
    if (s >= steps && p.settled === null) {
      p.settled = time; p.done()
      if (p.effect) { this.table.add(p.effect.add); p.booming = p.boom() }
      if (this.label.textContent) this.label.showPopover?.()
    }
    const since = p.settled === null ? 0 : time - p.settled
    for (const { m, from } of p.faint) m.opacity = from * (1 - 0.65 * Math.min(1, since / 250))
    p.effect?.at(since / 1000)
    if (since > p.hold + FADE) { this.stop(); return }
    this.canvas.style.opacity = this.label.style.opacity = String(1 - Math.max(0, since - p.hold) / FADE)
    this.renderer.render(this.scene, this.camera)
    this.frame = requestAnimationFrame(this.draw)
  }

  private stop() {
    cancelAnimationFrame(this.frame)
    const p = this.now
    this.now = null
    if (!p) return
    if (p.settled === null) p.done()
    p.sound.stop(); p.booming?.stop(0.25)
    p.dice.forEach((m) => { this.table.remove(m); (m.material as MeshStandardMaterial).dispose() })
    if (p.effect) { this.table.remove(p.effect.add); p.effect.close() }
    for (const el of [this.canvas, this.label]) if (el.matches(':popover-open')) el.hidePopover()
  }
}
