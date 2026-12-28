import { offsetM, positionAt, type CrossRoad, type LonLat, type Route } from '../route/route'

// 道幅はデータがないため仮定値（片側 1 車線の道と、両側の歩道）
export const CARRIAGEWAY_HALF_M = 3.5
export const ROAD_HALF_M = 5.9
export const KERB_M = 0.15
const ROW_M = 2
/** 地形の切り抜きを路面より狭くして、すき間を防ぐ */
const CLIP_INSET_M = 0.15
const CLIP_ROWS = 30
const BEND_M = 0.6

export interface RoadVertex extends LonLat {
  h: number
  /** 中心線からの距離。左が負 (m) */
  x: number
  /** 始点からの距離 (m) */
  s: number
}

const RAD = Math.PI / 180
const EARTH_M = 6371008.8
export const moveM = (p: LonLat, east: number, north: number): LonLat => ({
  lon: p.lon + east / (RAD * Math.cos(p.lat * RAD) * EARTH_M),
  lat: p.lat + north / (RAD * EARTH_M),
})

/** 交差する道の幅（と余白）の中か。交差点をはさんだ反対側は含めない */
export function isOverRoad(p: LonLat, roads: CrossRoad[], marginM = 0): boolean {
  return roads.some(({ halfM, points }) =>
    points.some((b, i) => {
      const a = points[i - 1]
      if (!a) return false
      const [dx, dy] = offsetM(a, b), [x, y] = offsetM(a, p)
      const t = (x * dx + y * dy) / (dx * dx + dy * dy)
      if (t < 0 && i === 1) return false
      const k = Math.min(1, Math.max(0, t))
      return Math.hypot(x - dx * k, y - dy * k) < halfM + marginM
    }),
  )
}

/** 横断面を並べた路面。各行は左の端から右の端へ、歩道・縁石・車道・縁石・歩道の順。交差点では歩道を下げる。 */
export function roadRows(route: Route, roads: CrossRoad[] = []): RoadVertex[][] {
  const columns = [-ROAD_HALF_M, -CARRIAGEWAY_HALF_M, -CARRIAGEWAY_HALF_M, 0, CARRIAGEWAY_HALF_M, CARRIAGEWAY_HALF_M, ROAD_HALF_M]
  const raised = [0, 1, 5, 6]
  return crossSections(route, (p, s, right) => {
    const room = { left: roomBeside(route, s, right, -1), right: roomBeside(route, s, right, 1) }
    const open = [-1, 1].map((side) => {
      const x = side * (CARRIAGEWAY_HALF_M + ROAD_HALF_M) / 2
      return isOverRoad(moveM(p, right[0] * x, right[1] * x), roads, ROW_M)
    })
    return columns.map((column, j) => {
      const x = Math.max(-room.left, Math.min(room.right, column))
      // 角の内側では歩道を車道の高さまで下げ、縁石が途切れて見えないようにする
      const kerb = raised.includes(j) && !open[j < 3 ? 0 : 1] && (j < 3 ? room.left : room.right) === ROAD_HALF_M ? KERB_M : 0
      return { ...moveM(p, right[0] * x, right[1] * x), h: p.h + kerb, x, s }
    })
  })
}

/** 曲がり角の継ぎ目のすき間から下が見えないよう、路面のすぐ下に敷く無地の舗装 */
export function roadBase(route: Route): RoadVertex[][] {
  return crossSections(route, (p, s, right) =>
    [-ROAD_HALF_M, ROAD_HALF_M].map((x) => ({ ...moveM(p, right[0] * x, right[1] * x), h: p.h - 0.05, x: 1, s })),
  )
}

function crossSections(
  route: Route,
  section: (p: LonLat & { h: number }, s: number, right: [number, number]) => RoadVertex[],
): RoadVertex[][] {
  const count = Math.max(1, Math.ceil(route.lengthM / ROW_M))
  return Array.from({ length: count + 1 }, (_, i) => {
    const s = (route.lengthM * i) / count
    const [east, north] = offsetM(positionAt(route, s - ROW_M), positionAt(route, s + ROW_M))
    const length = Math.hypot(east, north)
    return section(positionAt(route, s), s, [north / length, -east / length])
  })
}

/** 曲がり角の内側では、同じ道のほかの部分に重ならない幅までに抑える */
function roomBeside(route: Route, s: number, right: [number, number], side: -1 | 1): number {
  const here = positionAt(route, s)
  const nearby: [number, number][] = []
  for (let d = -20; d <= 20; d += 0.5) {
    if (s + d < 0 || s + d > route.lengthM) continue
    const p = offsetM(here, positionAt(route, s + d))
    // 道がこちら側へ曲がっているときだけ詰める。角のすぐそばでは、外側にもわずかにずれる
    if ((p[0] * right[0] + p[1] * right[1]) * side > BEND_M) nearby.push(p)
  }
  const fits = (w: number) =>
    nearby.every(([e, n]) => Math.hypot(e - right[0] * w * side, n - right[1] * w * side) >= w - 0.02)
  if (fits(ROAD_HALF_M)) return ROAD_HALF_M
  let [low, high] = [0, ROAD_HALF_M]
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2
    if (fits(mid)) low = mid
    else high = mid
  }
  return low
}

/** 曲がり角の内側で幅を詰めた縁。道の外との境ではなく、同じ道どうしの継ぎ目 */
const isSeam = (edge: RoadVertex) => Math.abs(edge.x) < ROAD_HALF_M - 0.01

export type EdgeHeights = (number | undefined)[]

/** 路面の縁と地形の段差をふさぐ壁。[左, 右]、各行は [下, 上]。地形の高さが不明なら浅い壁にする。 */
export function roadWalls(
  rows: RoadVertex[][],
  terrain: { left: EdgeHeights; right: EdgeHeights },
  roads: CrossRoad[] = [],
): [RoadVertex[][], RoadVertex[][]] {
  const wall = (edge: (row: RoadVertex[]) => RoadVertex, heights: EdgeHeights, x: number) =>
    rows.map((row, i) => {
      const v = edge(row)
      if (isSeam(v) || isOverRoad(v, roads)) return [{ ...v, h: v.h - 2, x }, { ...v, h: v.h - 0.5, x }]
      const ground = heights[i] ?? v.h
      return [
        { ...v, h: Math.min(v.h, ground) - 2, x },
        { ...v, h: Math.max(v.h, ground), x },
      ]
    })
  return [
    wall((row) => row[0]!, terrain.left, -ROAD_HALF_M - 1),
    wall((row) => row.at(-1)!, terrain.right, ROAD_HALF_M + 1),
  ]
}

/** 地形を切り抜く多角形。長い 1 つの形にせず、少しずつ重ねて区切る。 */
export function clipOutlines(rows: RoadVertex[][]): LonLat[][] {
  const inset = (edge: RoadVertex, center: RoadVertex): LonLat => {
    if (isSeam(edge)) return { lon: edge.lon, lat: edge.lat }
    const t = CLIP_INSET_M / ROAD_HALF_M
    return { lon: edge.lon + (center.lon - edge.lon) * t, lat: edge.lat + (center.lat - edge.lat) * t }
  }
  const outlines: LonLat[][] = []
  for (let i = 0; i < rows.length - 1; i += CLIP_ROWS) {
    const part = rows.slice(i, i + CLIP_ROWS + 2)
    const left = part.map((row) => inset(row[0]!, row[3]!))
    const right = part.map((row) => inset(row.at(-1)!, row[3]!))
    outlines.push([...left, ...right.reverse()])
  }
  return outlines
}
