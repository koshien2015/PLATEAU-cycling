// コースに交わる道を OpenStreetMap の道路から取り出す
const RAD = Math.PI / 180
const EARTH_M = 6371008.8
const LENGTH_M = 45
const CLASS_WIDTH_M = {
  motorway: 14, trunk: 14, primary: 14, secondary: 10, tertiary: 7,
  unclassified: 5, residential: 5, living_street: 4, service: 4,
}
/** 立体交差は同じ高さで交わらない。私道や駐車場の通路は路面を描かない */
const drivable = ({ tags: t }) =>
  t.highway?.replace(/_link$/, '') in CLASS_WIDTH_M && !t.service && !t.area && [t.tunnel, t.covered].every((v) => !v || v === 'no')
const isBridge = (t) => (t.bridge && t.bridge !== 'no') || (t.layer ?? '0') !== '0'

function halfWidthM(t) {
  const width = Number.parseFloat(t.width) || Number(t.lanes) * 3 || CLASS_WIDTH_M[t.highway.replace(/_link$/, '')]
  return Math.min(7, Math.max(1.5, Math.round(width) / 2))
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const length = (v) => Math.hypot(v[0], v[1])
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

function distanceToLine(p, line) {
  let best = Infinity
  for (let i = 1; i < line.length; i++) {
    const d = sub(line[i], line[i - 1])
    const v = sub(p, line[i - 1])
    const t = Math.min(1, Math.max(0, (v[0] * d[0] + v[1] * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)))
    best = Math.min(best, length(sub(p, lerp(line[i - 1], line[i], t))))
  }
  return best
}

/** 線分どうしの交点の割合 [a 側, b 側]。端が触れる場合も含める。平行なら null */
function meet(a0, a1, b0, b1) {
  const [u, v, w] = [sub(a1, a0), sub(b1, b0), sub(b0, a0)]
  const det = u[0] * v[1] - u[1] * v[0]
  if (Math.abs(det) < 1e-3 * length(u) * length(v)) return null
  const t = (w[0] * v[1] - w[1] * v[0]) / det
  const k = (w[0] * u[1] - w[1] * u[0]) / det
  const [et, ek] = [0.05 / length(u), 0.05 / length(v)]
  return t >= -et && t <= 1 + et && k >= -ek && k <= 1 + ek ? [t, k] : null
}

/** 始点から limit m までに切り詰める */
function cut(line, limit) {
  const out = [line[0]]
  let total = 0
  for (let i = 1; i < line.length; i++) {
    const m = length(sub(line[i], line[i - 1]))
    if (m < 0.01) continue
    if (total + m >= limit) return { line: [...out, lerp(line[i - 1], line[i], (limit - total) / m)], total: limit }
    out.push(line[i])
    total += m
  }
  return { line: out, total }
}

/**
 * course は [経度, 緯度] の列、bridges はコースが橋になる区間 [m, m]。
 * 交差点から外へ向かう道を { halfM, points } で返す。横切る道は両側の 2 本になる。
 * 橋につながる道には level を付ける（地形に合わせて下げない）。
 */
export function crossRoads(course, ways, bridges) {
  const [lon0, lat0] = course[0]
  const kx = RAD * EARTH_M * Math.cos(lat0 * RAD)
  const ky = RAD * EARTH_M
  const flat = ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky]
  const line = course.map(flat)
  const roads = ways.filter(drivable).map((w) => ({ bridge: isBridge(w.tags), halfM: halfWidthM(w.tags), pts: w.geometry.map((g) => flat([g.lon, g.lat])) }))

  /** 道の終わりでは、いちばんまっすぐ続く道へつなぐ */
  const extend = (path, from) => {
    let current = from
    let bridge = from.bridge
    for (let hop = 0; hop < 20 && cut(path, LENGTH_M).total < LENGTH_M; hop++) {
      const end = path.at(-1)
      const heading = sub(end, path.at(-2))
      let best = null
      for (const road of roads) {
        if (road === current) continue
        const i = road.pts.findIndex((p) => length(sub(p, end)) < 0.05)
        if (i < 0) continue
        for (const next of [road.pts.slice(i + 1), road.pts.slice(0, i).reverse()]) {
          if (!next.length) continue
          const d = sub(next[0], end)
          const cos = (d[0] * heading[0] + d[1] * heading[1]) / (length(d) * length(heading))
          if (cos > Math.SQRT1_2 && cos > (best?.cos ?? 0)) best = { cos, next, road }
        }
      }
      if (!best) break
      path.push(...best.next)
      current = best.road
      bridge ||= current.bridge
    }
    return bridge
  }

  const found = []
  const addArms = (road, p, i) => {
    for (const rest of [road.pts.slice(i), road.pts.slice(0, i).reverse()]) {
      const path = [p, ...rest.filter((q, k) => k > 0 || length(sub(q, p)) > 0.05)]
      if (path.length < 2) continue
      const level = extend(path, road)
      const arm = cut(path, LENGTH_M)
      // コース自身と、コースにほぼ沿う道は除く
      if (arm.total < 12 || distanceToLine(cut(path, 15).line.at(-1), line) < 8) continue
      found.push({ halfM: road.halfM, level, line: arm.line })
    }
  }
  for (const road of roads) {
    let s = 0
    // 橋は、交わって見えても高さが違う
    for (let c = 1; c < line.length && !road.bridge; c++) {
      const span = length(sub(line[c], line[c - 1]))
      for (let i = 1; i < road.pts.length; i++) {
        const hit = meet(line[c - 1], line[c], road.pts[i - 1], road.pts[i])
        if (!hit) continue
        const at = s + hit[0] * span
        if (bridges.some(([from, to]) => at > from && at < to)) continue
        const p = lerp(line[c - 1], line[c], hit[0])
        addArms(road, p, i)
      }
      s += span
    }
    // 終点からまっすぐ続く道は、コースと平行なので交点として見つからない
    const goal = line.at(-1)
    const i = road.pts.findIndex((q, k) => k > 0 && distanceToLine(goal, [road.pts[k - 1], q]) < 0.5)
    if (i > 0) addArms(road, goal, i)
  }
  const kept = []
  for (const arm of found.sort((a, b) => b.halfM - a.halfM)) {
    const probe = cut(arm.line, 12).line.at(-1)
    if (!kept.some((k) => length(sub(k.line[0], arm.line[0])) < 8 && distanceToLine(probe, k.line) < k.halfM + 1)) kept.push(arm)
  }
  return kept.map((k) => ({
    halfM: k.halfM,
    ...(k.level && { level: true }),
    points: k.line.map(([x, y]) => [+(lon0 + x / kx).toFixed(7), +(lat0 + y / ky).toFixed(7)]),
  }))
}
