import { offsetM, positionAt, type LonLat, type Route } from '../route/route'
import { nearCourse } from './crossRoad'
import { KERB_M, isOverRoad, moveM } from './road'

// 歩道の車道寄りに並べる木と街灯。位置も形も演出で、実物とは違う
const TREE = { x: 4.5, everyM: 10, startM: 5 }
const LAMP = { x: 4.1, everyM: 36, startM: 10 }
const LAMP_GAP_M = 4
const CROSSING_GAP_M = 3.5

export interface SceneryItem extends LonLat {
  kind: 'tree' | 'lamp'
  h: number
  /** 0〜1。木ごとの形と色の違い */
  seed: number
  /** 車道の中心へ向かう向き（東, 北）の単位ベクトル */
  toRoad: [number, number]
}

const random = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

export function placeScenery(route: Route): SceneryItem[] {
  const within = (ranges: [number, number][], s: number, marginM: number) =>
    ranges.some(([from, to]) => s > from - marginM && s < to + marginM)
  const items: SceneryItem[] = []
  for (const side of [-1, 1] as const) {
    const blocked = side < 0 ? route.blocked.left : route.blocked.right
    const put = (kind: SceneryItem['kind'], s: number, x: number, seed: number) => {
      if (s < 0 || s > route.lengthM || within(blocked, s, 1)) return
      const p = positionAt(route, s)
      const [e, n] = offsetM(positionAt(route, s - 1), positionAt(route, s + 1))
      const m = Math.hypot(e, n)
      const out: [number, number] = [(n / m) * side, (-e / m) * side]
      const at = moveM(p, out[0] * x, out[1] * x)
      if (isOverRoad(at, route.crossRoads, CROSSING_GAP_M)) return
      // 曲がり角の内側では、同じ道の別の部分に近づきすぎる
      if (nearCourse(route, at).m < x - 0.2) return
      items.push({ ...at, kind, h: p.h + KERB_M, seed, toRoad: [-out[0], -out[1]] })
    }
    const lampStart = LAMP.startM + (side > 0 ? LAMP.everyM / 2 : 0)
    for (let s = lampStart; s < route.lengthM; s += LAMP.everyM) put('lamp', s, LAMP.x, 0)
    for (let i = 0, s = TREE.startM; s < route.lengthM; i++, s += TREE.everyM) {
      const seed = random(i * 2 + (side > 0 ? 1 : 0))
      const at = s + (seed - 0.5) * 3
      const fromLamp = Math.abs(((at - lampStart + LAMP.everyM * 1.5) % LAMP.everyM) - LAMP.everyM / 2)
      if (fromLamp > LAMP_GAP_M && !within(route.bridges, at, 2)) put('tree', at, TREE.x, seed)
    }
  }
  return items
}

type Vec3 = [number, number, number]
/** 三角形を並べた形。x は車道の側、z は上 (m)。colors は頂点ごとの地の色 */
export interface Mesh {
  positions: Vec3[]
  colors: Vec3[]
}

function add(mesh: Mesh, color: Vec3, ...triangles: Vec3[][]) {
  for (const t of triangles) for (const p of t) mesh.positions.push(p), mesh.colors.push(color)
}

/** 下から上へ細くなる柱 */
function addPost(mesh: Mesh, color: Vec3, sides: number, top: number, r0: number, r1: number) {
  const ring = (r: number, z: number) =>
    Array.from({ length: sides }, (_, i): Vec3 => [r * Math.cos((i * 2 * Math.PI) / sides), r * Math.sin((i * 2 * Math.PI) / sides), z])
  const [a, b] = [ring(r0, -0.2), ring(r1, top)]
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    add(mesh, color, [a[i]!, a[j]!, b[j]!], [a[i]!, b[j]!, b[i]!])
  }
}

function addBox(mesh: Mesh, color: Vec3, [x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3) {
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => add(mesh, color, [a, b, c], [a, c, d])
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
  quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1])
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])
  quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1])
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
  quad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0])
}

const G = (1 + Math.sqrt(5)) / 2
const unit = (p: Vec3): Vec3 => {
  const m = Math.hypot(...p)
  return [p[0] / m, p[1] / m, p[2] / m]
}
const CORNERS = (
  [[-1, G, 0], [1, G, 0], [-1, -G, 0], [1, -G, 0], [0, -1, G], [0, 1, G], [0, -1, -G], [0, 1, -G], [G, 0, -1], [G, 0, 1], [-G, 0, -1], [-G, 0, 1]] as Vec3[]
).map(unit)
/** 正二十面体（20 面）と、各面を 4 つに分けた玉（80 面） */
const COARSE = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
].map((f) => f.map((i) => CORNERS[i]!))
const FINE = COARSE.flatMap(([a, b, c]) => {
  const mid = (p: Vec3, q: Vec3) => unit([p[0] + q[0], p[1] + q[1], p[2] + q[2]])
  const [ab, bc, ca] = [mid(a!, b!), mid(b!, c!), mid(c!, a!)]
  return [[a!, ab, ca], [ab, b!, bc], [ca, bc, c!], [ab, bc, ca]]
})

const LEAVES: Vec3[] = [[0.36, 0.55, 0.27], [0.42, 0.6, 0.28], [0.32, 0.5, 0.29], [0.47, 0.6, 0.3]]

export function treeMesh(seed: number): Mesh {
  const mesh: Mesh = { positions: [], colors: [] }
  const vary = (k: number) => random(seed * 997 + k)
  const leaf = LEAVES[Math.floor(vary(1) * LEAVES.length)]!
  addPost(mesh, [0.42, 0.34, 0.27], 6, 3.4, 0.13, 0.08)
  const blob = (faces: Vec3[][], center: Vec3, r: number, tone: number) =>
    add(
      mesh,
      leaf.map((c) => c * tone) as Vec3,
      ...faces.map((face) =>
        face.map((p): Vec3 => {
          // 同じ頂点は同じだけ動かし、面のすき間を作らない
          const k = r * (0.9 + 0.2 * random(seed * 31 + p[0] * 5.3 + p[1] * 9.1 + p[2] * 3.7))
          return [center[0] + p[0] * k, center[1] + p[1] * k, center[2] + p[2] * k]
        }),
      ),
    )
  const z = 4.2 + vary(2) * 0.7
  const turn = vary(3) * 2 * Math.PI
  blob(FINE, [0, 0, z], 1.35 + vary(4) * 0.25, 1)
  blob(COARSE, [0.75 * Math.cos(turn), 0.75 * Math.sin(turn), z - 0.55], 0.95, 0.93)
  blob(COARSE, [-0.6 * Math.cos(turn), -0.6 * Math.sin(turn), z + 0.75], 0.9, 1.07)
  return mesh
}

export function lampMesh(): Mesh {
  const mesh: Mesh = { positions: [], colors: [] }
  const metal: Vec3 = [0.45, 0.48, 0.5]
  addPost(mesh, metal, 6, 6.2, 0.09, 0.06)
  addBox(mesh, metal, [-0.05, -0.04, 6.1], [1.5, 0.04, 6.18])
  addBox(mesh, [0.93, 0.92, 0.86], [0.95, -0.13, 6.0], [1.65, 0.13, 6.11])
  return mesh
}
