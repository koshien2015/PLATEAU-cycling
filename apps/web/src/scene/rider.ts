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
  /** 影のふちだけ 1 より小さい */
  alpha: number
}

export interface Look {
  /** ジャージの差し色。名前の色と組み合わせる */
  trim: string
  /** ジャージの柄 */
  pattern: 'chest' | 'checks' | 'halves' | 'hoops' | 'sash' | 'sides'
  /** 胴と足の太さ */
  build: number
  /** 背番号 */
  number: number
}
type Pattern = Look['pattern']

// 体重の軽い選手は細く、重い選手はがっしり
const LOOKS: Record<string, Look> = {
  me: { trim: '#16202e', pattern: 'chest', build: 1, number: 1 },
  cpu1: { trim: '#f4f1ea', pattern: 'checks', build: 0.92, number: 14 },
  cpu2: { trim: '#f2c230', pattern: 'halves', build: 1.1, number: 77 },
  cpu3: { trim: '#f4f1ea', pattern: 'hoops', build: 1, number: 23 },
  cpu4: { trim: '#1d2a3a', pattern: 'sash', build: 0.96, number: 8 },
  cpu5: { trim: '#e9e36a', pattern: 'sides', build: 1.04, number: 52 },
}
// ゴーストは自分なので、同じ姿で色だけを変える
export const lookOf = (id: string): Look => LOOKS[id] ?? LOOKS.me!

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
const SKIN = hex('#c98f68'), HAIR = hex('#33251d'), BLACK = hex('#1d2024'), CARBON = hex('#2b2f35')
const GREY = hex('#7c858c'), WHITE = hex('#f2f1ec'), GLASS = hex('#26445c')
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a: V3, b: V3): V3 => add(a, b, -1)
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const SUN = unit([0.45, -0.25, 0.85])
/** 光は焼き込む。上と日なたを明るくする */
const lightOn = (n: V3) => 0.56 + 0.16 * n[2] + 0.42 * Math.max(0, dot(n, SUN))

/** 筒の節。中心と、横と厚みの半径 */
interface Knot {
  at: V3
  w: number
  h: number
}
const k = (y: number, z: number, w: number, h: number, x = 0): Knot => ({ at: [x, y, z], w, h })

/** 節の間をなめらかにつないで n 個に増やす */
function smooth(knots: Knot[], n: number): Knot[] {
  const flat = knots.map((q) => [...q.at, q.w, q.h])
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (flat.length - 1)
    const j = Math.min(flat.length - 2, Math.floor(t)), f = t - j
    const [a, b, c, d] = [flat[Math.max(0, j - 1)]!, flat[j]!, flat[j + 1]!, flat[Math.min(flat.length - 1, j + 2)]!]
    const v = b.map((_, m) => {
      const [p, q, r, s] = [a[m]!, b[m]!, c[m]!, d[m]!]
      return q + 0.5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p)))
    })
    return { at: [v[0]!, v[1]!, v[2]!], w: Math.max(0.002, v[3]!), h: Math.max(0.002, v[4]!) }
  })
}

/** 面の色。around は断面の角度（0 が右、1/4 が背中側）、along は筒の始めから終わりまでを 0〜1 で表す */
type Paint = V3 | ((around: number, along: number) => V3)

// 背番号の数字。上・右上・右下・下・左下・左上・中央の棒の組み合わせ
const DIGITS = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011']

function jersey(pattern: Pattern, main: V3, trim: V3): Paint {
  return (around, along) => {
    const side = Math.cos(around * 2 * Math.PI) // 右 1、左 -1
    const on = {
      chest: along > 0.6 && along < 0.76,
      checks: (Math.floor(around * 16) + Math.floor(along * 14)) % 2 === 0 && Math.floor(along * 14) % 2 === 0,
      halves: side > 0,
      hoops: Math.floor(along * 9) % 2 === 1,
      sash: Math.abs(along - 0.5 - side * 0.32) < 0.13,
      sides: Math.abs(side) > 0.72,
    }[pattern]
    return along < 0.06 || on ? trim : main
  }
}

/** color は選手の色。名前や順位表の印と同じ色を、ジャージと車体の大部分に使う */
export function riderMesh(color: string, look: Look): { vertices: RiderVertex[] } {
  const vertices: RiderVertex[] = []
  const main = hex(color), trim = hex(look.trim)
  const { build } = look
  const put = (at: V3, c: V3, light: number, part: number, side: number, alpha = 1) =>
    vertices.push({ at, part, side, alpha, color: [c[0] * light, c[1] * light, c[2] * light] })
  const quad = (p: readonly [V3, V3, V3, V3], c: V3, light: number | readonly number[], part: number, side: number) => {
    for (const i of [0, 1, 2, 0, 2, 3]) put(p[i]!, c, typeof light === 'number' ? light : light[i]!, part, side)
  }

  /** 輪を並べた面。角ごとの向きで明るさを決め、丸く見せる */
  const skin = (rings: V3[][], paint: Paint, part: number, side: number, light: (n: V3) => number = lightOn) => {
    const [J, N] = [rings.length, rings[0]!.length]
    const mid = rings.map((r) => r.reduce((a, b) => add(a, b, 1 / N), [0, 0, 0] as V3))
    const at = (j: number, i: number) => rings[j]![(i + N) % N]!
    const bright = rings.map((_, j) => Array.from({ length: N }, (_, i) => {
      const [j0, j1] = [Math.max(0, j - 1), Math.min(J - 1, j + 1)]
      const n = unit(cross(sub(at(j, i + 1), at(j, i - 1)), sub(at(j1, i), at(j0, i))))
      const out = sub(at(j, i), mid[j]!)
      return light(dot(n, out) < 0 ? [-n[0], -n[1], -n[2]] : n)
    }))
    for (let j = 0; j < J - 1; j++) {
      for (let i = 0; i < N; i++) {
        const c = typeof paint === 'function' ? paint((i + 0.5) / N, (j + 0.5) / (J - 1)) : paint
        const i1 = (i + 1) % N
        quad([at(j, i), at(j, i1), at(j + 1, i1), at(j + 1, i)], c, [bright[j]![i]!, bright[j]![i1]!, bright[j + 1]![i1]!, bright[j + 1]![i]!], part, side)
      }
    }
  }
  /** 節をつないだ筒の表面の点。turn は断面の角度 */
  const around = (knots: Knot[], j: number) => {
    const d = unit(sub(knots[Math.min(knots.length - 1, j + 1)]!.at, knots[Math.max(0, j - 1)]!.at))
    const w = unit(Math.abs(d[0]) > 0.9 ? cross(d, [0, 0, 1]) : sub([1, 0, 0], [d[0] * d[0], d[1] * d[0], d[2] * d[0]]))
    const u = cross(w, d)
    const { at, w: rw, h: rh } = knots[j]!
    return (turn: number, lift = 0): V3 => add(add(at, w, Math.cos(turn) * (rw + lift)), u, Math.sin(turn) * (rh + lift))
  }
  const tube = (knots: Knot[], paint: Paint, N = 8, part: number = PART.body, side = 0) => {
    const [first, last] = [knots[0]!, knots.at(-1)!]
    const closed = [{ ...first, w: 0.001, h: 0.001 }, ...knots, { ...last, w: 0.001, h: 0.001 }]
    const rings = closed.map((q, j) => {
      const inner = Math.min(knots.length - 1, Math.max(0, j - 1))
      const point = around(knots, inner)
      return Array.from({ length: N }, (_, i) => {
        const p = point((i / N) * 2 * Math.PI)
        return j === 0 || j === closed.length - 1 ? add(q.at, sub(p, q.at), 0.02) : p
      })
    })
    // ふたの分をのぞいて 0〜1 にそろえる
    const fit = (t: number) => Math.min(1, Math.max(0, (t * (closed.length - 1) - 1) / (closed.length - 3 || 1)))
    skin(rings, typeof paint === 'function' ? (a, t) => paint(a, fit(t)) : paint, part, side)
  }
  const pipe = (a: V3, b: V3, r: number, c: V3, r2 = r, N = 6) => tube([{ at: a, w: r, h: r }, { at: b, w: r2, h: r2 }], c, N)
  /** 前後に長い玉。底を平らにできる */
  const ball = (c: V3, r: V3, paint: Paint, N = 12, J = 8, floor = -Infinity, part: number = PART.body, side = 0) => {
    skin(Array.from({ length: J + 1 }, (_, j) => {
      const t = Math.PI * (0.02 + (0.96 * j) / J)
      return Array.from({ length: N }, (_, i): V3 => {
        const a = (i / N) * 2 * Math.PI
        return [c[0] + r[0] * Math.sin(t) * Math.cos(a), c[1] - r[1] * Math.cos(t), Math.max(floor, c[2] + r[2] * Math.sin(t) * Math.sin(a))]
      })
    }), paint, part, side)
  }

  // 車輪。太いリムに色の帯を入れて、回っているのが分かるようにする
  const { wheelR: R, wheelY, crankAt, crankM } = RIDER
  for (const side of [-1, 1]) {
    const c: V3 = [0, side * wheelY, R]
    const N = 28
    const rim = (i: number, r: number, x: number): V3 => {
      const t = (i / N) * 2 * Math.PI
      return [x, c[1] + Math.cos(t) * r, c[2] + Math.sin(t) * r]
    }
    const strip = (i: number, r1: number, x1: number, r2: number, x2: number, col: V3, light: number) =>
      quad([rim(i, r1, x1), rim(i + 1, r1, x1), rim(i + 1, r2, x2), rim(i, r2, x2)], col, light, PART.wheel, side)
    pipe([-0.03, c[1], c[2]], [0.03, c[1], c[2]], 0.022, CARBON)
    for (let i = 0; i < N; i++) {
      const decal = i % 14 < 5 ? main : CARBON
      strip(i, R, -0.011, R, 0.011, BLACK, 1)
      for (const x of [-1, 1]) {
        strip(i, R, x * 0.011, R - 0.026, x * 0.014, BLACK, 0.85)
        strip(i, R - 0.026, x * 0.014, R - 0.078, x * 0.008, decal, x > 0 ? 1 : 0.8)
      }
      if (i % 3 === 0) quad([rim(i, 0.02, 0.012), rim(i + 0.6, 0.02, -0.012), rim(i + 0.32, R - 0.07, -0.002), rim(i + 0.2, R - 0.07, 0.002)], GREY, 0.95, PART.wheel, side)
      if (side < 0 && i % 2 === 0) strip(i, 0.02, 0.032, 0.05, 0.026, GREY, i % 4 ? 0.8 : 0.6)
    }
  }

  // 車体
  const rear: V3 = [0, -wheelY, R], front: V3 = [0, wheelY, R], seat: V3 = [0, -0.2, 0.8], head: V3 = [0, 0.37, 0.87], low: V3 = [0, 0.4, 0.74]
  const two: Paint = (_, t) => (t > 0.3 && t < 0.62 ? trim : main)
  tube([k(crankAt[1], crankAt[2], 0.026, 0.032), k(0.17, 0.53, 0.024, 0.03), k(low[1], low[2], 0.021, 0.027)], two)
  tube(smooth([k(seat[1], seat[2], 0.017, 0.02), k(0.09, 0.84, 0.017, 0.019), k(head[1], head[2] - 0.015, 0.02, 0.024)], 4), main)
  pipe(crankAt, seat, 0.021, main, 0.017)
  pipe(seat, [0, -0.225, 0.915], 0.014, CARBON)
  pipe(head, low, 0.024, main)
  for (const x of [-1, 1]) {
    pipe([x * 0.055, rear[1], rear[2]], [x * 0.035, crankAt[1], crankAt[2]], 0.011, main, 0.014)
    pipe([x * 0.055, rear[1], rear[2]], [x * 0.012, seat[1], seat[2] - 0.05], 0.009, trim, 0.009)
    tube(smooth([k(front[1], front[2], 0.009, 0.014, x * 0.05), k(0.45, 0.56, 0.012, 0.018, x * 0.045), k(low[1], low[2], 0.016, 0.022, x * 0.02)], 4), trim)
  }
  // 変速機と、前後の歯車をつなぐ鎖
  pipe([0.055, -wheelY + 0.01, R - 0.06], [0.05, -wheelY + 0.05, R - 0.14], 0.014, BLACK)
  for (const [from, to] of [[0.045, 0.088], [-0.13, -0.088]] as const) {
    pipe([0.045, -wheelY + 0.02, R + from], [0.052, crankAt[1], crankAt[2] + to], 0.005, GREY, 0.005, 4)
  }
  tube(smooth([k(0.1, 0.46, 0.02, 0.02), k(0.12, 0.49, 0.036, 0.036), k(0.19, 0.6, 0.036, 0.036), k(0.21, 0.63, 0.018, 0.018)], 5), (_, t) => (t > 0.75 ? BLACK : WHITE))
  // ハンドル
  const bar: V3 = [0, 0.45, 0.95]
  pipe(head, bar, 0.017, CARBON)
  pipe([-0.2, bar[1], bar[2]], [0.2, bar[1], bar[2]], 0.014, CARBON)
  for (const x of [-0.205, 0.205]) {
    tube(smooth([k(0.45, 0.95, 0.014, 0.014, x), k(0.53, 0.945, 0.015, 0.015, x), k(0.57, 0.88, 0.015, 0.015, x), k(0.53, 0.83, 0.015, 0.015, x), k(0.45, 0.825, 0.015, 0.015, x)], 8), BLACK, 6)
    tube([k(0.5, 0.962, 0.016, 0.018, x), k(0.57, 0.99, 0.015, 0.02, x), k(0.59, 1.02, 0.01, 0.012, x)], BLACK, 6)
    pipe([x, 0.58, 0.98], [x, 0.6, 0.88], 0.008, GREY, 0.005, 4)
  }
  tube(smooth([k(-0.37, 0.94, 0.066, 0.012), k(-0.3, 0.935, 0.07, 0.018), k(-0.19, 0.928, 0.03, 0.018), k(-0.09, 0.925, 0.016, 0.012)], 6), BLACK)

  // 人。前かがみで、手はブレーキのところに置く
  const b = build
  tube(smooth([k(-0.33, 0.985, 0.07, 0.05), k(-0.305, 0.985, 0.135 * b, 0.09), k(-0.24, 1.0, 0.16 * b, 0.118), k(-0.15, 1.085, 0.13 * b, 0.095)], 7), BLACK, 14)
  const back = smooth([
    k(-0.2, 1.035, 0.164 * b, 0.126), k(-0.1, 1.135, 0.152 * b, 0.117), k(0, 1.215, 0.158 * b, 0.114), k(0.1, 1.275, 0.18 * b, 0.112),
    k(0.18, 1.31, 0.186 * b, 0.1), k(0.24, 1.34, 0.13 * b, 0.078), k(0.275, 1.365, 0.06, 0.056),
  ], 15)
  tube(back, jersey(look.pattern, main, trim), 16)

  // 背番号。背中の丸みに沿わせる
  const onBack = (x: number, v: number, lift: number): V3 => {
    const t = 2.6 + v * 5.4
    const j = Math.floor(t)
    const turn = Math.PI / 2 - x
    const [p, q] = [around(back, j)(turn, lift), around(back, j + 1)(turn, lift)]
    return add(p, sub(q, p), t - j)
  }
  const patch = (x0: number, x1: number, v0: number, v1: number, lift: number, c: V3, cuts: number) => {
    for (let i = 0; i < cuts; i++) {
      const [a, d] = [x0 + ((x1 - x0) * i) / cuts, x0 + ((x1 - x0) * (i + 1)) / cuts]
      for (const [e, f] of [[v0, (v0 + v1) / 2], [(v0 + v1) / 2, v1]] as const) {
        quad([onBack(a, e, lift), onBack(d, e, lift), onBack(d, f, lift), onBack(a, f, lift)], c, 1, PART.body, 0)
      }
    }
  }
  patch(-0.62, 0.62, 0, 1, 0.005, WHITE, 6)
  const digits = String(look.number)
  const wide = 0.42, gap = 0.12, thick = 0.12
  ;[...digits].forEach((digit, i) => {
    // 1 は棒が右に寄るので、中央へずらす
    const x0 = (digits === '1' ? (thick - wide) / 2 : 0) - (digits.length * wide + (digits.length - 1) * gap) / 2 + i * (wide + gap)
    const x1 = x0 + wide
    const bars = [
      [x0, x1, 0.76, 0.88], [x1 - thick, x1, 0.5, 0.88], [x1 - thick, x1, 0.12, 0.5], [x0, x1, 0.12, 0.24],
      [x0, x0 + thick, 0.12, 0.5], [x0, x0 + thick, 0.5, 0.88], [x0, x1, 0.44, 0.56],
    ] as const
    bars.forEach(([a, d, e, f], n) => DIGITS[Number(digit)]![n] === '1' && patch(a, d, e, f, 0.013, BLACK, 1))
  })

  for (const x of [-1, 1]) {
    const sleeve: Paint = (_, t) => (t < 0.62 ? main : t < 0.76 ? trim : SKIN)
    tube(smooth([
      k(0.15, 1.31, 0.058 * b, 0.066 * b, x * 0.15 * b), k(0.2, 1.26, 0.056 * b, 0.06 * b, x * 0.195 * b), k(0.27, 1.16, 0.047 * b, 0.05 * b, x * 0.22),
      k(0.315, 1.075, 0.038, 0.04, x * 0.232),
    ], 8), sleeve, 10)
    tube(smooth([k(0.305, 1.085, 0.038, 0.038, x * 0.232), k(0.37, 1.055, 0.041, 0.038, x * 0.228), k(0.46, 1.02, 0.029, 0.026, x * 0.214), k(0.5, 1.008, 0.024, 0.022, x * 0.21)], 6), SKIN, 8)
    tube(smooth([k(0.485, 1.01, 0.028, 0.026, x * 0.21), k(0.53, 0.998, 0.036, 0.027, x * 0.207), k(0.575, 0.985, 0.03, 0.026, x * 0.205), k(0.59, 0.97, 0.014, 0.014, x * 0.205)], 5), BLACK, 8)
  }

  // 頭。うしろが細いヘルメットに、風を通す溝を入れる
  tube([k(0.25, 1.345, 0.054, 0.054), k(0.34, 1.44, 0.05, 0.052)], SKIN)
  ball([0, 0.385, 1.475], [0.074, 0.095, 0.105], (a, t) => (t < 0.45 && a < 0.5 ? HAIR : SKIN), 12, 7)
  ball([0, 0.425, 1.487], [0.077, 0.06, 0.026], GLASS, 10, 5)
  const shell: Paint = (a, t) => (a > 0.5 ? BLACK : t > 0.2 && t < 0.84 && Math.floor(a * 18) % 2 === 1 ? BLACK : t < 0.28 ? trim : main)
  ball([0, 0.355, 1.508], [0.097, 0.158, 0.092], shell, 18, 10, 1.49)

  for (const side of [-1, 1]) {
    // 横は左右、太さは進む向き、割合は付け根から先。長さは描画のときに合わせる
    const limb = (part: number, knots: { t: number; w: number; h: number; y?: number }[], paint: Paint) => {
      const fine = smooth(knots.map((q) => k(q.y ?? 0, q.t, q.w * b, q.h * b)), 10)
      skin(fine.map(({ at, w, h }) => Array.from({ length: 10 }, (_, i): V3 => {
        const a = (i / 10) * 2 * Math.PI
        return [Math.cos(a) * w, at[1] + Math.sin(a) * h, at[2]]
      })), paint, part, side, (n) => 0.7 + 0.2 * n[0] - 0.12 * n[1])
    }
    limb(PART.thigh, [{ t: -0.08, w: 0.078, h: 0.09 }, { t: 0.15, w: 0.086, h: 0.1 }, { t: 0.6, w: 0.068, h: 0.076 }, { t: 1.06, w: 0.05, h: 0.052 }],
      (_, t) => (t < 0.62 ? BLACK : t < 0.74 ? main : SKIN))
    limb(PART.shin, [{ t: -0.06, w: 0.049, h: 0.05 }, { t: 0.26, w: 0.053, h: 0.058, y: -0.014 }, { t: 0.6, w: 0.037, h: 0.04, y: -0.006 }, { t: 1, w: 0.03, h: 0.034 }],
      (_, t) => (t < 0.6 ? SKIN : t < 0.68 ? main : WHITE))
    // クランクとくつ。ペダルが真上にある形で作り、描画のときに回す
    const x = side * 0.075
    tube([k(crankAt[1], crankAt[2], 0.012, 0.016, x), k(crankAt[1], crankAt[2] + crankM, 0.01, 0.013, x)], CARBON, 6, PART.crank, side)
    if (side > 0) {
      const N = 20
      const gear = (i: number, r: number): V3 => [0.052, crankAt[1] + Math.cos((i / N) * 2 * Math.PI) * r, crankAt[2] + Math.sin((i / N) * 2 * Math.PI) * r]
      for (let i = 0; i < N; i++) {
        quad([gear(i, 0.092), gear(i + 1, 0.092), gear(i + 1, 0.074), gear(i, 0.074)], GREY, 0.9, PART.crank, side)
        if (i % 5 === 0) quad([gear(i, 0.076), gear(i + 1.4, 0.076), gear(i + 1.2, 0.01), gear(i, 0.01)], CARBON, 1, PART.crank, side)
      }
    }
    const shoe: Paint = (a) => (a > 0.56 && a < 0.94 ? BLACK : a > 0.2 && a < 0.3 ? main : WHITE)
    tube(smooth([k(-0.125, 0.04, 0.022, 0.03), k(-0.08, 0.045, 0.034, 0.045), k(0, 0.034, 0.04, 0.036), k(0.08, 0.024, 0.043, 0.026), k(0.135, 0.02, 0.028, 0.016)], 7), shoe, 10, PART.foot, side)
  }

  // 足もとの影。ふちに向かって薄くする
  const N = 20
  const ring = (i: number, r: number): V3 => [Math.cos((i / N) * 2 * Math.PI) * 0.3 * r - 0.05, Math.sin((i / N) * 2 * Math.PI) * 0.92 * r, 0.02]
  const dark = hex('#3a342b')
  for (let i = 0; i < N; i++) {
    const [p0, p1, q0, q1] = [ring(i, 0.4), ring(i + 1, 0.4), ring(i, 1), ring(i + 1, 1)]
    for (const [p, a] of [[ring(0, 0), 0.62], [p0, 0.55], [p1, 0.55], [p0, 0.55], [q0, 0], [q1, 0], [p0, 0.55], [q1, 0], [p1, 0.55]] as const) put(p, dark, 1, PART.body, 0, a)
  }
  return { vertices }
}
