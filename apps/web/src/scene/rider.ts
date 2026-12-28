// 自転車に乗った人の形。座標は 右・前・上 (m)、原点は後輪と前輪の接地点の中央。
type V3 = readonly [number, number, number]

/** 動かし方。body は動かない。thigh と shin は足の付け根・ひざ・ペダルの間に渡し、crank と wheel は回す */
export const PART = { body: 0, thigh: 1, shin: 2, crank: 3, wheel: 4, foot: 5 } as const

export interface RiderVertex {
  /** body・crank・wheel では位置。thigh と shin では (横, 太さの向き, 付け根からの割合 0〜1)、foot ではペダルからの位置 */
  at: V3
  part: number
  /** 足とクランクは左 -1・右 1。車輪は後ろ -1・前 1 */
  side: number
  color: V3
}

// 描画のときの計算でも同じ値を使う
export const RIDER = {
  hip: [0, -0.24, 0.98] as V3,
  crankAt: [0, -0.06, 0.29] as V3,
  crankM: 0.17,
  legX: 0.11,
  thighM: 0.43,
  shinM: 0.45,
  wheelR: 0.34,
  wheelY: 0.5,
}

const hex = (c: string): V3 => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16) / 255) as unknown as V3
const SKIN = hex('#d9a47c'), BLACK = hex('#23272b'), GREY = hex('#5c6469'), WHITE = hex('#f2f1ec')
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const SUN = unit([0.45, -0.25, 0.85])

export function riderMesh(jersey: string): { vertices: RiderVertex[] } {
  const vertices: RiderVertex[] = []
  const suit = hex(jersey)
  const tri = (a: V3, b: V3, c: V3, color: V3, part: number, side: number, light?: number) => {
    const n = unit(cross(sub(b, a), sub(c, a)))
    // 光は焼き込む。裏表どちらの向きの面でも、上と日なたを明るくする
    const k = light ?? 0.66 + 0.14 * n[2] + 0.3 * Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2])
    for (const at of [a, b, c]) vertices.push({ at, part, side, color: [color[0] * k, color[1] * k, color[2] * k] })
  }

  /** 2 点を結ぶ、断面が楕円の筒。両端で太さを変えられる */
  const tube = (a: V3, b: V3, ra: [number, number], rb: [number, number], color: V3, sides = 6, part: number = PART.body, side = 0) => {
    const d = unit(sub(b, a))
    const u = unit(Math.abs(d[0]) > 0.9 ? cross([0, 0, 1], d) : cross(d, [1, 0, 0]))
    const w = unit(cross(u, d)) // ほぼ左右の向き
    const ring = (c: V3, [side_, thick]: [number, number]) =>
      Array.from({ length: sides }, (_, i): V3 => {
        const t = (i / sides) * 2 * Math.PI
        return [0, 1, 2].map((k) => c[k]! + w[k]! * Math.cos(t) * side_ + u[k]! * Math.sin(t) * thick) as unknown as V3
      })
    const [p, q] = [ring(a, ra), ring(b, rb)]
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      tri(p[i]!, q[j]!, p[j]!, color, part, side)
      tri(p[i]!, q[i]!, q[j]!, color, part, side)
      if (i > 0 && i < sides - 1) {
        tri(p[0]!, p[i]!, p[i + 1]!, color, part, side)
        tri(q[0]!, q[i + 1]!, q[i]!, color, part, side)
      }
    }
  }
  const pipe = (a: V3, b: V3, r: number, color: V3) => tube(a, b, [r, r], [r, r], color, 5)

  // 車輪（回るので、スポークを足して動きが分かるようにする）
  const { wheelR: R, wheelY, hip, crankAt, crankM } = RIDER
  for (const side of [-1, 1]) {
    const c: V3 = [0, side * wheelY, R]
    const N = 20
    const rim = (i: number, r: number, x: number): V3 => {
      const t = (i / N) * 2 * Math.PI
      return [x, c[1] + Math.cos(t) * r, c[2] + Math.sin(t) * r]
    }
    for (let i = 0; i < N; i++) {
      for (const [r1, x1, r2, x2, shade] of [[R, -0.014, R, 0.014, 0.9], [R, 0.014, R - 0.045, 0.014, 0.75], [R - 0.045, -0.014, R, -0.014, 0.75]] as const) {
        const [a, b, d, e] = [rim(i, r1, x1), rim(i + 1, r1, x1), rim(i + 1, r2, x2), rim(i, r2, x2)]
        tri(a, b, d, BLACK, PART.wheel, side, shade)
        tri(a, d, e, BLACK, PART.wheel, side, shade)
      }
      if (i % 4 === 0) tri(c, rim(i, R - 0.04, 0), rim(i + 0.35, R - 0.04, 0), GREY, PART.wheel, side, 1)
    }
  }

  // 車体
  const rear: V3 = [0, -wheelY, R], front: V3 = [0, wheelY, R], seat: V3 = [0, -0.23, 0.9], head: V3 = [0, 0.36, 0.86], bar: V3 = [0, 0.44, 0.95]
  pipe(crankAt, seat, 0.02, suit)
  pipe(crankAt, head, 0.024, suit)
  pipe([0, -0.19, 0.78], head, 0.02, suit)
  for (const x of [-0.045, 0.045]) {
    pipe([x, rear[1], rear[2]], crankAt, 0.011, suit)
    pipe([x, rear[1], rear[2]], [0, -0.19, 0.78], 0.01, suit)
    pipe([x, front[1], front[2]], head, 0.013, BLACK)
  }
  pipe(head, bar, 0.018, BLACK)
  pipe([-0.21, bar[1], bar[2]], [0.21, bar[1], bar[2]], 0.014, BLACK)
  tube([0, -0.36, 0.93], [0, -0.1, 0.93], [0.07, 0.025], [0.025, 0.02], BLACK)

  // 人。前かがみで、手はハンドルに
  const neck: V3 = [0, 0.2, 1.37]
  tube([0, hip[1] - 0.05, hip[2]], [0, hip[1] + 0.06, hip[2] + 0.1], [0.15, 0.12], [0.15, 0.115], BLACK, 8)
  tube([0, hip[1] + 0.05, hip[2] + 0.09], [0, neck[1] - 0.06, neck[2] - 0.05], [0.145, 0.11], [0.185, 0.105], suit, 8)
  tube([0, neck[1] - 0.06, neck[2] - 0.05], neck, [0.185, 0.105], [0.06, 0.055], suit, 8)
  tube([0, 0.2, 1.37], [0, 0.27, 1.47], [0.05, 0.05], [0.05, 0.05], SKIN)
  for (const x of [-1, 1]) {
    const shoulder: V3 = [x * 0.17, 0.13, 1.33], elbow: V3 = [x * 0.215, 0.27, 1.12], hand: V3 = [x * 0.2, 0.46, 0.98]
    tube(shoulder, elbow, [0.05, 0.05], [0.04, 0.04], suit)
    tube(elbow, hand, [0.036, 0.036], [0.027, 0.027], SKIN)
  }
  tube([0, 0.24, 1.46], [0, 0.37, 1.5], [0.075, 0.09], [0.06, 0.07], SKIN, 8)
  // ヘルメット
  tube([0, 0.13, 1.545], [0, 0.26, 1.575], [0.05, 0.03], [0.095, 0.075], WHITE, 8)
  tube([0, 0.26, 1.575], [0, 0.4, 1.545], [0.095, 0.075], [0.055, 0.03], suit, 8)

  for (const side of [-1, 1]) {
    // 横は左右、太さは進む向き、割合は付け根から先。長さは描画のときに合わせる
    const limb = (part: number, w0: number, w1: number, color: V3) => {
      const N = 6
      const ring = (t: number, r: number) =>
        Array.from({ length: N }, (_, i): V3 => [Math.cos((i / N) * 2 * Math.PI) * r, Math.sin((i / N) * 2 * Math.PI) * r, t])
      const [p, q] = [ring(0, w0), ring(1, w1)]
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N
        const k = 0.72 + 0.22 * Math.max(0, Math.cos((i / N) * 2 * Math.PI) * SUN[0] + 0.5)
        tri(p[i]!, p[j]!, q[j]!, color, part, side, k)
        tri(p[i]!, q[j]!, q[i]!, color, part, side, k)
      }
    }
    limb(PART.thigh, 0.082, 0.055, BLACK)
    limb(PART.shin, 0.054, 0.034, SKIN)
    // クランクとくつ。ペダルが真上にある形で作り、描画のときに回す
    const x = side * 0.075
    tube([x, crankAt[1], crankAt[2]], [x, crankAt[1], crankAt[2] + crankM], [0.012, 0.014], [0.012, 0.014], GREY, 4, PART.crank, side)
    tube([0, -0.09, 0.035], [0, 0.15, 0.02], [0.042, 0.04], [0.035, 0.022], WHITE, 6, PART.foot, side)
  }
  // 足もとの影（路面のすぐ上に置く暗い面）
  const N = 14
  const shadow = (i: number): V3 => [Math.cos((i / N) * 2 * Math.PI) * 0.3, Math.sin((i / N) * 2 * Math.PI) * 0.85, 0.02]
  for (let i = 0; i < N; i++) tri([0, 0, 0.02], shadow(i), shadow(i + 1), hex('#7d725e'), PART.body, 0, 1)
  return { vertices }
}
