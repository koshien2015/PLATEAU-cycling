// build-route.mjs の経路に PLATEAU 地形の楕円体高を入れ、<id>.geojson を作る。
// 使い方: node scripts/sample-heights.mjs data/routes/local/<id>.path.json
// Cesium の地形デコードは Web Worker を使うため、Chromium の中で実行する。
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, normalize } from 'node:path'
import { distanceM, rangesWhere, resample, smoothHeights } from './route-lib.mjs'

const pathFile = process.argv[2]
if (!pathFile?.endsWith('.path.json')) {
  console.error('使い方: node scripts/sample-heights.mjs data/routes/local/<id>.path.json')
  process.exit(1)
}
const require = createRequire(new URL('../apps/web/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const cesiumDir = join(dirname(require.resolve('cesium/package.json')), 'Build/Cesium')

const { points: raw, bridges, ...info } = JSON.parse(readFileSync(pathFile, 'utf8'))
const points = resample(raw)
const s = [0]
for (let i = 1; i < points.length; i++) s.push(s[i - 1] + distanceM(points[i - 1], points[i]))

// 木や街灯を置けない所を知るため、歩道の上（中心線からの距離）に建物があるかを 3m ごとに調べる
const FOOTWAY_M = [4.3, 5.6]
const probes = []
for (let at = 0; at <= s.at(-1); at += 3) {
  const i = Math.max(1, s.findIndex((x) => x >= at))
  const [a, b] = [points[i - 1], points[i]]
  const t = (at - s[i - 1]) / (s[i] - s[i - 1])
  const [kx, ky] = [distanceM([a[0], a[1]], [a[0] + 0.001, a[1]]) * 1000, distanceM(a, [a[0], a[1] + 0.001]) * 1000]
  const [e, n] = [(b[0] - a[0]) * kx, (b[1] - a[1]) * ky]
  const m = Math.hypot(e, n)
  for (const side of [-1, 1]) for (const x of FOOTWAY_M) {
    probes.push({ at, side, p: [a[0] + (b[0] - a[0]) * t + ((n / m) * side * x) / kx, a[1] + (b[1] - a[1]) * t - ((e / m) * side * x) / ky] })
  }
}
const tilesets = info.buildingTilesets.map(
  (spec) => `https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/${spec.replace('-texture-', '-notexture-')}/tileset.json`,
)

const types = { '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm' }
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (path === '/') {
    res.setHeader('content-type', 'text/html')
    return res.end('<script>window.CESIUM_BASE_URL="/"</script><script src="/Cesium.js"></script>')
  }
  const file = join(cesiumDir, normalize(path))
  if (!file.startsWith(cesiumDir) || !existsSync(file)) return res.writeHead(404).end()
  res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(res)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist'] })
let heights, built
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  heights = await page.evaluate(async (pts) => {
    const C = globalThis.Cesium
    const terrain = await C.CesiumTerrainProvider.fromUrl('https://tile.plateauview.mlit.go.jp/terrain')
    const at = pts.map(([lon, lat]) => C.Cartographic.fromDegrees(lon, lat))
    await C.sampleTerrainMostDetailed(terrain, at, true)
    return at.map((c) => c.height)
  }, points)
  built = await page.evaluate(async ([pts, urls]) => {
    const C = globalThis.Cesium
    const { scene, camera } = new C.CesiumWidget(document.body.appendChild(document.createElement('div')), { globe: false, baseLayer: false, scene3DOnly: true })
    for (const url of urls) scene.primitives.add(await C.Cesium3DTileset.fromUrl(url))
    camera.setView({ destination: C.Cartesian3.fromDegrees(...pts[0], 800) })
    const at = pts.map(([lon, lat]) => C.Cartographic.fromDegrees(lon, lat))
    await scene.sampleHeightMostDetailed(at)
    return at.map((c) => Number.isFinite(c.height) && c.height !== 0)
  }, [probes.map((q) => q.p), tilesets])
} finally {
  await browser.close()
  server.close()
}
if (!heights.every(Number.isFinite)) throw new Error('高さを取得できない地点があります')

const blockedOn = (side) => {
  const own = [...new Set(probes.map((q) => q.at))]
  return rangesWhere(own, own.map((at) => probes.some((q, i) => q.at === at && q.side === side && built[i])), 2)
}
const blocked = { left: blockedOn(-1), right: blockedOn(1) }
const smooth = smoothHeights(s, heights, bridges)
const out = pathFile.replace(/\.path\.json$/, '.geojson')
writeFileSync(
  out,
  JSON.stringify({
    type: 'Feature',
    properties: {
      ...info, distanceM: Math.round(s.at(-1)), heightDatum: 'ellipsoidal', bridges, blocked,
      source: 'OpenStreetMap / PLATEAU Terrain', attribution: '© OpenStreetMap contributors (ODbL)',
    },
    geometry: {
      type: 'LineString',
      coordinates: points.map(([lon, lat], i) => [+lon.toFixed(7), +lat.toFixed(7), +smooth[i].toFixed(2)]),
    },
  }) + '\n',
)
let steepest = 0
for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] > 1) steepest = Math.max(steepest, Math.abs(smooth[i] - smooth[i - 1]) / (s[i] - s[i - 1]))
const off = heights.map((x, i) => Math.abs(x - smooth[i]))
const worst = off.indexOf(Math.max(...off))
const total = (r) => Math.round(r.reduce((m, [a, b]) => m + b - a, 0))
console.log(`歩道に建物がかかる区間 左 ${total(blocked.left)}m、右 ${total(blocked.right)}m`)
console.log(`地形との最大差 ${off[worst].toFixed(1)}m（始点から ${Math.round(s[worst])}m）`)
console.log(`${info.id}: ${points.length} 点、高低差 ${(Math.max(...smooth) - Math.min(...smooth)).toFixed(1)}m、最大勾配 ${(steepest * 100).toFixed(1)}%`)
