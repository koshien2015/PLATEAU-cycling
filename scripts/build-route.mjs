// OpenStreetMap の道路中心線から走行ルートを作る。
// 使い方: node scripts/build-route.mjs data/routes/local/<id>.config.json
// 続けて sample-heights.mjs を実行すると高さが入り、<id>.geojson が完成する。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { crossRoads } from './cross-roads.mjs'
import { distanceM } from './route-lib.mjs'

const configPath = process.argv[2]
if (!configPath?.endsWith('.config.json')) {
  console.error('使い方: node scripts/build-route.mjs data/routes/local/<id>.config.json')
  process.exit(1)
}
const base = configPath.replace(/\.config\.json$/, '')
const config = JSON.parse(readFileSync(configPath, 'utf8'))

async function loadOsm(path, query) {
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')).elements
  const data = `[out:json][timeout:25];${query}out tags geom;`
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'User-Agent': 'route-builder/0.1' },
    body: new URLSearchParams({ data }),
    signal: AbortSignal.timeout(40_000),
  })
  if (!res.ok) throw new Error(`Overpass API: HTTP ${res.status}`)
  const text = await res.text()
  const { elements, remark } = JSON.parse(text)
  if (remark) throw new Error(`Overpass API: ${remark}`)
  writeFileSync(path, text)
  return elements
}
const ways = await loadOsm(`${base}.osm.json`, `way(id:${config.wayIds.join(',')});`)
const missing = config.wayIds.filter((id) => !ways.some((w) => w.id === id))
if (missing.length) throw new Error(`OSM に見つからない way があります: ${missing.length} 件`)

const nodes = new Map() // key → { p, edges: [{ to, m, bridge }] }
const nodeOf = (g) => {
  const key = `${g.lat},${g.lon}`
  if (!nodes.has(key)) nodes.set(key, { p: [g.lon, g.lat], edges: [] })
  return nodes.get(key)
}
for (const way of ways) {
  const oneway = way.tags.oneway ?? 'no'
  const bridge = config.bridgeWayIds.includes(way.id)
  for (let i = 1; i < way.geometry.length; i++) {
    const a = nodeOf(way.geometry[i - 1])
    const b = nodeOf(way.geometry[i])
    const m = distanceM(a.p, b.p)
    if (oneway !== '-1') a.edges.push({ to: b, m, bridge })
    if (oneway === 'no' || oneway === '-1') b.edges.push({ to: a, m, bridge })
  }
}
const nearest = (p) => {
  const best = [...nodes.values()].reduce((x, y) => (distanceM(x.p, p) <= distanceM(y.p, p) ? x : y))
  if (distanceM(best.p, p) > 20) throw new Error('始点/終点が道路から 20m 以上離れています')
  return best
}
const start = nearest(config.start)
const end = nearest(config.end)

const dist = new Map([[start, 0]])
const prev = new Map()
const open = new Set([start])
while (open.size) {
  const u = [...open].reduce((x, y) => (dist.get(x) <= dist.get(y) ? x : y))
  open.delete(u)
  if (u === end) break
  for (const e of u.edges) {
    const d = dist.get(u) + e.m
    if (d < (dist.get(e.to) ?? Infinity)) {
      dist.set(e.to, d)
      prev.set(e.to, { from: u, bridge: e.bridge })
      open.add(e.to)
    }
  }
}
if (!prev.has(end)) throw new Error('始点から終点までつながっていません')

const points = [end.p]
const bridges = []
for (let n = end; prev.has(n); n = prev.get(n).from) {
  points.unshift(prev.get(n).from.p)
  if (prev.get(n).bridge) {
    const [from, to] = [dist.get(prev.get(n).from), dist.get(n)]
    if (bridges[0]?.[0] === to) bridges[0][0] = from
    else bridges.unshift([from, to])
  }
}
const around = points.map(([lon, lat]) => `${lat},${lon}`).join(',')
const nearby = await loadOsm(`${base}.roads.osm.json`, `way(around:60,${around})[highway];`)
const crossing = crossRoads(points, nearby, bridges)
writeFileSync(
  `${base}.path.json`,
  JSON.stringify({
    id: config.id, version: config.version, name: config.name,
    buildingTilesets: config.buildingTilesets, crossRoads: crossing, bridges, points,
  }),
)
console.log(`${config.id}: ${Math.round(dist.get(end))}m、橋 ${bridges.length} か所、交差する道 ${crossing.length} 本`)
