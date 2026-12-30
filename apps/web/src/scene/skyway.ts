import { gradeAt, offsetM, positionAt, type LonLat, type Route } from '../route/route'
import { moveM } from './road'

// 空中回廊の形。すべて架空の設計で、実在の構造物ではない
export const DECK_HALF_M = 4
const ROW_M = 2.5
const KERB_H = 0.25
const DECK_THICK_M = 0.9
const RAIL_H = 1.15
const POST_EVERY_M = 5
// 街が遠く、流れて見える物が少ないので、速さの目安になる柱を両脇に立てる
const POLE_EVERY_M = 10
const POLE_H = 2.6
const PIER_EVERY_M = 80

type Rgb = readonly [number, number, number]
const FLOOR: Rgb = [0.79, 0.73, 0.62]
const CONCRETE: Rgb = [0.86, 0.86, 0.83]
const UNDER: Rgb = [0.55, 0.57, 0.58]
const RAIL: Rgb = [0.95, 0.94, 0.9]
const GATE: Rgb = [0.08, 0.4, 0.36]
const FLAT: Rgb = [0.1, 0.5, 0.45]
const UP: Rgb = [0.88, 0.38, 0.16]
const DOWN: Rgb = [0.18, 0.42, 0.78]

export interface SkyVertex extends LonLat {
  h: number
  color: Rgb
  /** 路面の模様を描く面 */
  deck: boolean
  /** 中心線からの距離。左が負 (m) */
  x: number
  /** 始点からの距離 (m) */
  s: number
}
export interface SkyMesh {
  vertices: SkyVertex[]
  indices: number[]
}

interface Section {
  p: LonLat & { h: number }
  right: [number, number]
  s: number
}

export function sectionAt(route: Route, s: number): Section {
  const [e, n] = offsetM(positionAt(route, s - ROW_M), positionAt(route, s + ROW_M))
  const length = Math.hypot(e, n)
  return { p: positionAt(route, s), right: [n / length, -e / length], s }
}

/** 路肩の線の色で坂を知らせる。上りは橙、下りは青 */
function gradeColor(grade: number): Rgb {
  const to = grade > 0 ? UP : DOWN
  const k = Math.min(1, Math.max(0, (Math.abs(grade) - 0.01) / 0.025))
  return [0, 1, 2].map((i) => FLAT[i]! + (to[i]! - FLAT[i]!) * k) as unknown as Rgb
}

const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]

export function skywayMesh(route: Route): SkyMesh {
  const vertices: SkyVertex[] = []
  const indices: number[] = []
  const count = Math.ceil(route.lengthM / ROW_M)
  // 最後の行は最初と同じ場所。s だけ 1 周分進める
  const sections = Array.from({ length: count + 1 }, (_, i) => sectionAt(route, (route.lengthM * i) / count))
  const at = ({ p, right, s }: Section, x: number, up: number, color: Rgb, deck = false): SkyVertex => ({
    ...moveM(p, right[0] * x, right[1] * x), h: p.h + up, color, deck, x, s,
  })

  /** 横断面の 2 点を結ぶ帯を、コースに沿って 1 周つなげる */
  const strip = (a: [number, number], b: [number, number], color: Rgb | ((s: Section) => Rgb), deck = false) => {
    const first = vertices.length
    for (const section of sections) {
      const c = typeof color === 'function' ? color(section) : color
      vertices.push(at(section, ...a, c, deck), at(section, ...b, c, deck))
    }
    for (let i = 0; i < count; i++) {
      const k = first + i * 2
      indices.push(k, k + 1, k + 3, k, k + 3, k + 2)
    }
  }

  strip([-DECK_HALF_M, 0], [DECK_HALF_M, 0], FLOOR, true)
  strip([DECK_HALF_M + 0.4, -DECK_THICK_M], [-DECK_HALF_M - 0.4, -DECK_THICK_M], UNDER)
  for (const side of [-1, 1]) {
    const [inner, outer] = [side * DECK_HALF_M, side * (DECK_HALF_M + 0.4)]
    strip([inner, 0], [inner, KERB_H], (s) => gradeColor(gradeAt(route, s.s)))
    strip([inner, KERB_H], [outer, KERB_H], (s) => gradeColor(gradeAt(route, s.s)))
    strip([outer, KERB_H], [outer, -DECK_THICK_M], shade(CONCRETE, side > 0 ? 0.92 : 0.78))
    const rail = side * (DECK_HALF_M + 0.2)
    for (const [top, thick] of [[RAIL_H, 0.09], [0.72, 0.05]] as const) {
      strip([rail - 0.05, top], [rail + 0.05, top], RAIL)
      strip([rail - 0.05, top - thick], [rail - 0.05, top], shade(RAIL, 0.8))
      strip([rail + 0.05, top], [rail + 0.05, top - thick], shade(RAIL, 0.72))
    }
  }

  /** コースに沿って向きをそろえた箱。x は横、along は進む向き、up は高さの範囲 */
  const box = (section: Section, x: [number, number], along: number, up: [number, number], color: Rgb) => {
    const [rx, ry] = section.right
    const corner = (cx: number, cy: number, h: number, c: Rgb): SkyVertex => ({
      ...moveM(section.p, rx * cx - ry * cy, ry * cx + rx * cy), h: section.p.h + h, color: c, deck: false, x: cx, s: section.s,
    })
    const ring: [number, number][] = [[x[0], -along], [x[1], -along], [x[1], along], [x[0], along]]
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % 4]!
      const c = shade(color, [0.78, 0.95, 0.9, 0.7][i]!)
      const k = vertices.length
      vertices.push(corner(...a, up[0], c), corner(...b, up[0], c), corner(...b, up[1], c), corner(...a, up[1], c))
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
    })
    const k = vertices.length
    vertices.push(...ring.map((a) => corner(...a, up[1], color)))
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }

  const every = (stepM: number, place: (section: Section) => void) => {
    const n = Math.round(route.lengthM / stepM)
    for (let i = 0; i < n; i++) place(sectionAt(route, (route.lengthM * i) / n))
  }
  every(POST_EVERY_M, (section) => {
    for (const side of [-1, 1]) {
      const x = side * (DECK_HALF_M + 0.2)
      box(section, [x - 0.05, x + 0.05], 0.05, [KERB_H, RAIL_H - 0.09], RAIL)
    }
  })
  every(POLE_EVERY_M, (section) => {
    const color = gradeColor(gradeAt(route, section.s))
    for (const side of [-1, 1]) {
      const x = side * (DECK_HALF_M + 0.3)
      box(section, [x - 0.06, x + 0.06], 0.06, [KERB_H, POLE_H - 0.5], RAIL)
      box(section, [x - 0.08, x + 0.08], 0.08, [POLE_H - 0.5, POLE_H], color)
    }
  })
  every(PIER_EVERY_M, (section) => {
    const ground = groundAt(route, section.s) - section.p.h
    box(section, [-3.4, 3.4], 0.9, [-DECK_THICK_M - 1.1, -DECK_THICK_M], CONCRETE)
    box(section, [-1.1, 1.1], 0.9, [ground, -DECK_THICK_M - 1.1], CONCRETE)
  })
  // スタートとゴールの門
  const start = sectionAt(route, 0)
  for (const side of [-1, 1]) box(start, side < 0 ? [-DECK_HALF_M - 0.9, -DECK_HALF_M - 0.4] : [DECK_HALF_M + 0.4, DECK_HALF_M + 0.9], 0.3, [-DECK_THICK_M, 5.6], GATE)
  box(start, [-DECK_HALF_M - 0.9, DECK_HALF_M + 0.9], 0.35, [4.6, 5.8], GATE)
  return { vertices, indices }
}

function groundAt(route: Route, s: number): number {
  const i = route.points.findIndex((p) => p.s >= s)
  return route.ground[Math.max(0, i)]!
}
