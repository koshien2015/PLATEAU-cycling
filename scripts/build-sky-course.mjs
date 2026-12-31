// 空中回廊のコースを作る。走る場所の下の地形と建物の高さを PLATEAU から測り、ぶつからない高さにする。
// 使い方: node scripts/build-sky-course.mjs data/routes/local/<id>.config.json
// 設定: { id, version, name, center: [経度, 緯度], rotationDeg, lengthM, aboveGroundM, buildingTilesets, 省略可: profile, maxGrade }
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, normalize } from 'node:path'
import { checkProfile, deckHeights, loopPoints, toLonLat, wavyLoop } from './sky-course.mjs'

const configFile = process.argv[2]
if (!configFile?.endsWith('.config.json')) {
  console.error('使い方: node scripts/build-sky-course.mjs data/routes/local/<id>.config.json')
  process.exit(1)
}
const config = JSON.parse(readFileSync(configFile, 'utf8'))
if (config.profile) checkProfile(config.profile)
const STEP_M = 5
/** 路面の半分の幅と手すり、余裕を含めて建物を避ける幅 */
const SIDES_M = [-7, 0, 7]

const local = loopPoints(wavyLoop(config.rotationDeg), config.lengthM, STEP_M)
const probes = local.slice(0, -1).flatMap(([e, n], i) => {
  const [e2, n2] = local[i + 1]
  const length = Math.hypot(e2 - e, n2 - n)
  return SIDES_M.map((x) => toLonLat(config.center, [e + (x * (n2 - n)) / length, n - (x * (e2 - e)) / length]))
})

const require = createRequire(new URL('../apps/web/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const cesiumDir = join(dirname(require.resolve('cesium/package.json')), 'Build/Cesium')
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
let measured
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  const urls = config.buildingTilesets.map(
    (spec) => `https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/${spec.replace('-texture-', '-notexture-')}/tileset.json`,
  )
  measured = await page.evaluate(async ([pts, urls]) => {
    const C = globalThis.Cesium
    const toCartographic = () => pts.map(([lon, lat]) => C.Cartographic.fromDegrees(lon, lat))
    const terrain = await C.CesiumTerrainProvider.fromUrl('https://tile.plateauview.mlit.go.jp/terrain')
    const ground = toCartographic()
    await C.sampleTerrainMostDetailed(terrain, ground, true)
    const { scene, camera } = new C.CesiumWidget(document.body.appendChild(document.createElement('div')), { globe: false, baseLayer: false, scene3DOnly: true })
    for (const url of urls) scene.primitives.add(await C.Cesium3DTileset.fromUrl(url))
    camera.setView({ destination: C.Cartesian3.fromDegrees(...pts[0], 800) })
    const tops = toCartographic()
    await scene.sampleHeightMostDetailed(tops)
    return tops.map((c, i) => [ground[i].height, Number.isFinite(c.height) && c.height !== 0 ? c.height : ground[i].height])
  }, [probes, urls])
} finally {
  await browser.close()
  server.close()
}
if (!measured.flat().every(Number.isFinite)) throw new Error('高さを取得できない地点があります')

const rows = local.slice(0, -1).map((_, i) => measured.slice(i * SIDES_M.length, (i + 1) * SIDES_M.length))
const ground = rows.map((row) => row[1][0])
const tops = rows.map((row) => Math.max(...row.flat()))
const base = ground.reduce((a, b) => a + b) / ground.length + config.aboveGroundM
const deck = deckHeights(tops, base, { stepM: STEP_M, profile: config.profile, maxGrade: config.maxGrade })
const at = (values, i) => +values[i % values.length].toFixed(2)
const out = configFile.replace(/\.config\.json$/, '.geojson')
writeFileSync(out, JSON.stringify({
  type: 'Feature',
  properties: {
    id: config.id, version: config.version, name: config.name, kind: 'sky', buildingTilesets: config.buildingTilesets,
    heightDatum: 'ellipsoidal', ground: local.map((_, i) => at(ground, i)), source: '架空のコース / PLATEAU の地形と建物の高さ',
  },
  geometry: {
    type: 'LineString',
    coordinates: local.map((p, i) => [...toLonLat(config.center, p).map((v) => +v.toFixed(7)), at(deck, i)]),
  },
}) + '\n')
const grade = deck.map((h, i) => ((deck[(i + 1) % deck.length] - h) / STEP_M) * 100)
const climb = deck.reduce((sum, h, i) => sum + Math.max(0, deck[(i + 1) % deck.length] - h), 0)
console.log(`${config.id}: 地面からの高さ ${Math.min(...deck.map((h, i) => h - ground[i])).toFixed(0)}〜${Math.max(...deck.map((h, i) => h - ground[i])).toFixed(0)}m、建物との最小のすき間 ${Math.min(...deck.map((h, i) => h - tops[i])).toFixed(1)}m`)
console.log(`上りの合計 ${climb.toFixed(0)}m、勾配 ${Math.min(...grade).toFixed(1)}〜${Math.max(...grade).toFixed(1)}%`)
console.log('100m ごとの高さ', deck.filter((_, i) => i % 20 === 0).map((h) => Math.round(h - base)).join(' '))
