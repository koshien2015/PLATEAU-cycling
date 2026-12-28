export interface RoutePoint {
  lon: number
  lat: number
  /** 楕円体高 (m) */
  h: number
  /** 始点からの水平距離 (m) */
  s: number
}

export type Range = [from: number, to: number]

/** コースに交わる道。points は交差点から外へ向かう中心線 */
export interface CrossRoad {
  halfM: number
  /** 橋へ続くため、地形に合わせて高さを変えない */
  level?: boolean
  points: LonLat[]
}

export interface Route {
  /** street は実在の道路、sky は架空の空中回廊（周回） */
  kind: 'street' | 'sky'
  id: string
  version: number
  name: string
  lengthM: number
  points: RoutePoint[]
  /** PLATEAU の建物データ。例 "<市区町村コード>-bldg-lod2-texture-2025" */
  buildingTilesets: string[]
  crossRoads: CrossRoad[]
  /** 橋の区間（始点からの距離） */
  bridges: Range[]
  /** 歩道の上に建物がかかる区間。進む向きの左右 */
  blocked: { left: Range[]; right: Range[] }
  /** 空中回廊の真下の地面の高さ。points と同じ並び */
  ground: number[]
}

const RAD = Math.PI / 180
const EARTH_M = 6371008.8

export type LonLat = { lon: number; lat: number }

/** a から見た b の東・北方向の距離 (m)。数 km までの近似。 */
export function offsetM(a: LonLat, b: LonLat): [east: number, north: number] {
  const midLat = ((a.lat + b.lat) / 2) * RAD
  return [(b.lon - a.lon) * RAD * Math.cos(midLat) * EARTH_M, (b.lat - a.lat) * RAD * EARTH_M]
}

function loadCrossRoads(raw: unknown): CrossRoad[] {
  if (raw === undefined) return []
  const valid = (r: { halfM?: unknown; points?: unknown } | null) =>
    r && Number.isFinite(r.halfM) && Array.isArray(r.points) && r.points.length >= 2 &&
    r.points.every((p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite))
  if (!Array.isArray(raw) || !raw.every(valid)) throw new Error('交差する道のデータが正しくありません')
  return (raw as { halfM: number; level?: boolean; points: [number, number][] }[]).map((r) => ({
    halfM: r.halfM,
    level: r.level === true,
    points: r.points.map(([lon, lat]) => ({ lon, lat })),
  }))
}

function loadRanges(raw: unknown): Range[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || !raw.every((r) => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite))) {
    throw new Error('ルートの区間は [始まり, 終わり] の数値で指定してください')
  }
  return raw as Range[]
}

export function loadRoute(geojson: unknown): Route {
  const f = geojson as {
    properties?: Partial<Pick<Route, 'id' | 'version' | 'name' | 'buildingTilesets'>> & {
      kind?: unknown
      ground?: unknown
      crossRoads?: unknown
      bridges?: unknown
      blocked?: { left?: unknown; right?: unknown }
    }
    geometry?: { type?: string; coordinates?: unknown }
  } | null
  const p = f?.properties
  const coords = f?.geometry?.coordinates
  if (!p?.id || !p.name || !Number.isInteger(p.version) || !Array.isArray(p.buildingTilesets)) {
    throw new Error('ルートの id / version / name / buildingTilesets がありません')
  }
  if (f?.geometry?.type !== 'LineString' || !Array.isArray(coords)) {
    throw new Error('ルートが LineString ではありません')
  }
  const sky = p.kind === 'sky'
  const points: RoutePoint[] = []
  const ground: number[] = []
  const rawGround = sky ? p.ground : []
  if (sky && !(Array.isArray(rawGround) && rawGround.length === coords.length && rawGround.every(Number.isFinite))) {
    throw new Error('空中回廊には、各点の地面の高さが必要です')
  }
  for (const [i, c] of (coords as unknown[]).entries()) {
    if (!Array.isArray(c) || c.length < 3 || !c.every(Number.isFinite)) {
      throw new Error('ルートの座標は [経度, 緯度, 高さ] の数値で指定してください')
    }
    const [lon, lat, h] = c as [number, number, number]
    const last = points.at(-1)
    const step = last ? Math.hypot(...offsetM(last, { lon, lat })) : 0
    if (last && step < 0.01) continue
    points.push({ lon, lat, h, s: (last?.s ?? 0) + step })
    if (sky) ground.push((rawGround as number[])[i]!)
  }
  if (points.length < 2) throw new Error('ルートには異なる座標が 2 点以上必要です')
  if (sky && Math.hypot(...offsetM(points[0]!, points.at(-1)!)) > 1) throw new Error('空中回廊の終わりが始まりにつながっていません（閉じていません）')
  return {
    kind: sky ? 'sky' : 'street',
    ground,
    id: p.id,
    version: p.version as number,
    name: p.name,
    lengthM: points.at(-1)!.s,
    points,
    buildingTilesets: p.buildingTilesets,
    crossRoads: loadCrossRoads(p.crossRoads),
    bridges: loadRanges(p.bridges),
    blocked: { left: loadRanges(p.blocked?.left), right: loadRanges(p.blocked?.right) },
  }
}

/** 周回コースでは 1 周ごとに戻る。そうでなければ両端で止める */
const wrap = (route: Route, s: number) =>
  route.kind === 'sky' ? ((s % route.lengthM) + route.lengthM) % route.lengthM : Math.min(Math.max(s, 0), route.lengthM)

export function positionAt(route: Route, s: number): { lon: number; lat: number; h: number } {
  const { points } = route
  const d = wrap(route, s)
  let lo = 0
  let hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid]!.s <= d) lo = mid
    else hi = mid
  }
  const a = points[lo]!
  const b = points[hi]!
  const t = (d - a.s) / (b.s - a.s)
  const mix = (x: number, y: number) => x + (y - x) * t
  return { lon: mix(a.lon, b.lon), lat: mix(a.lat, b.lat), h: mix(a.h, b.h) }
}

/** 少し先の点への方位。北 0、時計回り (rad)。 */
export function headingAt(route: Route, s: number, lookaheadM = 12): number {
  const from = route.kind === 'sky' ? s : Math.min(Math.max(s, 0), route.lengthM - Math.min(1, route.lengthM / 2))
  const [east, north] = offsetM(positionAt(route, from), positionAt(route, from + lookaheadM))
  return Math.atan2(east, north)
}

/** 坂の傾き。0.03 は 3% の上り。道路のコースは高さの誤差が大きいので平地として扱う */
export function gradeAt(route: Route, s: number): number {
  return route.kind === 'sky' ? (positionAt(route, s + 10).h - positionAt(route, s - 10).h) / 20 : 0
}
