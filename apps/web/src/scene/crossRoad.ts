import { offsetM, positionAt, type CrossRoad, type LonLat, type Route } from '../route/route'
import { CARRIAGEWAY_HALF_M, ROAD_HALF_M, isOverRoad, moveM, type EdgeHeights, type RoadVertex } from './road'

// コースに交わる道の路面。コースの車道の端に少し重ね、交差点から外へ延ばす
const START_M = CARRIAGEWAY_HALF_M - 0.5
const LIFT_M = 0.03
const STEP_M = 0.25
const OVERLAP_M = 0.5
/** 横断歩道と停止線は、車道の端からここまでに描く (m) */
export const MARKINGS_END_M = 4.4
const ROW_M = 2
const MAX_GRADE = 0.08
/** 交差点の幅のうちはコースの勾配に合わせ、この距離で道なりの高さに移る */
const BLEND_M = 15
/** 路面の模様は道幅で変わるため、横位置に道幅を足して渡す */
export const X_STRIDE = 40

export interface CrossVertex extends RoadVertex {
  /** コースの歩道の外側からの距離 (m) */
  away: number
}

const encodeX = (halfM: number, x: number) => x + X_STRIDE * Math.round(halfM * 2)
export function decodeX(encoded: number) {
  const id = Math.floor(encoded / X_STRIDE + 0.5)
  return { halfM: id / 2, x: encoded - id * X_STRIDE }
}

/** コースの中心線からの距離と、いちばん近い地点。beyond は始点の手前か終点の先 */
export function nearCourse(route: Route, p: LonLat) {
  let best = { m: Infinity, s: 0, beyond: false }
  const last = route.points.length - 1
  for (let i = 1; i <= last; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!
    const [dx, dy] = offsetM(a, b), [x, y] = offsetM(a, p)
    const t = (x * dx + y * dy) / (dx * dx + dy * dy)
    const k = Math.min(1, Math.max(0, t))
    const m = Math.hypot(x - dx * k, y - dy * k)
    if (m < best.m) best = { m, s: a.s + (b.s - a.s) * k, beyond: (i === 1 && t < 0) || (i === last && t > 1) }
  }
  return best
}

/** 交差点から t m 進み、右へ x m ずれた地点 */
function walker(road: CrossRoad) {
  const start = road.points[0]!
  const points = road.points.map((p) => offsetM(start, p))
  const at = [0]
  for (let i = 1; i < points.length; i++) at.push(at[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]))
  const lengthM = at.at(-1)!
  const center = (t: number): [number, number] => {
    const i = Math.max(1, at.findIndex((v) => v >= t))
    const [a, b] = [points[i - 1]!, points[i]!]
    const k = (t - at[i - 1]!) / (at[i]! - at[i - 1]!)
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
  }
  return {
    lengthM,
    point(t: number, x: number): LonLat {
      const [a, b] = [center(Math.max(0, t - ROW_M)), center(Math.min(lengthM, t + ROW_M))]
      const [e, n] = [b[0] - a[0], b[1] - a[1]]
      const m = Math.hypot(e, n)
      const [px, py] = center(t)
      return moveM(start, px + (n / m) * x, py - (e / m) * x)
    },
  }
}

/** 横断面 [左, 中央, 右] の列。h はコースの路面の高さ。道として描けないときは null */
export function layoutCross(route: Route, road: CrossRoad): CrossVertex[][] | null {
  const { lengthM, point } = walker(road)
  const columns = [-road.halfM, 0, road.halfM]
  const limit = Math.min(30, lengthM)
  const starts = columns.map((x) => {
    let start = 0
    for (let t = 0; t <= limit; t += STEP_M) {
      const near = nearCourse(route, point(t, x))
      if (near.m < START_M && !near.beyond) start = t + STEP_M
    }
    return start
  })
  // コースの終点からまっすぐ続く道。コースに少し重ねて、すき間を防ぐ
  const onward = starts[1]! <= STEP_M
  if (onward) starts.fill(-OVERLAP_M)
  const first = Math.max(...starts)
  let end = lengthM
  for (let t = first + 8; t < end; t++) {
    // 別の場所でまたコースに出会う手前で止める
    const near = nearCourse(route, point(t, 0))
    if (near.m < ROAD_HALF_M + road.halfM && !near.beyond) end = t
  }
  if (first >= limit || end - first < 4) return null
  const count = Math.ceil((end - first) / ROW_M)
  return Array.from({ length: count + 1 }, (_, i) =>
    columns.map((x, j) => {
      const t = starts[j]! + ((end - starts[j]!) * i) / count
      const p = point(t, x)
      const near = nearCourse(route, p)
      return {
        ...p,
        h: positionAt(route, near.s).h + LIFT_M,
        x: encodeX(road.halfM, x),
        s: onward ? t + MARKINGS_END_M + 1 : Math.max(0, near.m - START_M),
        away: Math.max(0, near.m - ROAD_HALF_M),
      }
    }),
  )
}

/** コースの高さから、地形に沿う高さへなだらかに移す。ground は各行の中央の地形の高さ */
export function levelCross(rows: CrossVertex[][], ground: EdgeHeights): CrossVertex[][] {
  const from = rows[0]![1]!.h
  return rows.map((row, i) => {
    const around = ground.slice(Math.max(0, i - 3), i + 4).filter((h) => h !== undefined)
    const target = around.length ? around.reduce((a, b) => a + b, 0) / around.length : from
    const reach = row[1]!.away * MAX_GRADE
    const rise = Math.min(reach, Math.max(-reach, target - from))
    return row.map((v) => ({ ...v, h: v.h + (from - v.h) * Math.min(1, v.away / BLEND_M) + rise }))
  })
}

/** 両側と突き当たりの、地形との段差をふさぐ壁。コースやほかの道と重なる所には立てない */
export function crossWalls(
  road: CrossRoad,
  roads: CrossRoad[],
  rows: CrossVertex[][],
  ground: { left: EdgeHeights; right: EdgeHeights },
): RoadVertex[][][] {
  const others = roads.filter((r) => r !== road)
  const wall = (v: CrossVertex, height: number | undefined): RoadVertex[] => {
    const x = ROAD_HALF_M + 1
    if (v.away === 0 || isOverRoad(v, others)) return [{ ...v, h: v.h - 2, x }, { ...v, h: v.h - 0.5, x }]
    const g = height ?? v.h
    return [{ ...v, h: Math.min(v.h, g) - 2, x }, { ...v, h: Math.max(v.h, g), x }]
  }
  const end = rows.at(-1)!
  return [
    rows.map((row, i) => wall(row[0]!, ground.left[i])),
    rows.map((row, i) => wall(row[2]!, ground.right[i])),
    [wall(end[0]!, ground.left[rows.length - 1]), wall(end[2]!, ground.right[rows.length - 1])],
  ]
}

/** 地形を切り抜く多角形。路面より少し狭くする */
export function crossOutline(rows: CrossVertex[][]): LonLat[] {
  const inset = (edge: LonLat, center: LonLat, halfM: number) => {
    const t = 0.15 / halfM
    return { lon: edge.lon + (center.lon - edge.lon) * t, lat: edge.lat + (center.lat - edge.lat) * t }
  }
  const { halfM } = decodeX(rows[0]![0]!.x)
  // 突き当たりは 1 行手前までにして、すき間を防ぐ
  const inner = rows.slice(0, -1)
  return [...inner.map((r) => inset(r[0]!, r[1]!, halfM)), ...inner.map((r) => inset(r[2]!, r[1]!, halfM)).reverse()]
}
