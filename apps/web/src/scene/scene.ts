import {
  Cartesian3,
  Cesium3DTileset,
  CesiumTerrainProvider,
  CesiumWidget,
  Color,
  ImageryLayer,
  Ion,
  JulianDate,
  Math as CesiumMath,
  PerspectiveFrustum,
  Rectangle,
  UrlTemplateImageryProvider,
  type CustomShader,
  type Primitive,
} from 'cesium'
import { headingAt, offsetM, positionAt, type Route } from '../route/route'
import { EYE_ABOVE_ROAD_M, approach, approachAngle, shotFrom, type Viewpoint } from './camera'
import { createFacade, paintBuildings } from './facade'
import { createRoad } from './roadPrimitive'
import { createScenery } from './sceneryPrimitive'
import { createSkyway } from './skywayPrimitive'
import { createRiders, type RiderView } from './riderPrimitive'
import { fovAt, rushAt } from './rush'
import { createWind } from './windPrimitive'
import { moveM } from './road'
import {
  ATTRIBUTION,
  ORTHO_MAX_LEVEL,
  ORTHO_MIN_LEVEL,
  ORTHO_URL,
  TERRAIN_URL,
  buildingsUrl,
} from './sources'

export type Quality = 'low' | 'medium' | 'high'
export type { Viewpoint }
export type SceneStatus =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'failed'; message: string }

/** 確認ページで部品を切り替えて測るためのもの。走行画面では使わない */
export interface SceneParts {
  widget: CesiumWidget
  tilesets: readonly Cesium3DTileset[]
  facade: CustomShader
  road: Primitive | null
  scenery: Primitive | null
}

export interface RideScene {
  parts(): SceneParts
  /** x は道の中央からの位置。左が負 (m)。speedKph は速さの演出だけに使う */
  setProgress(s: number, dtS: number, x?: number, viewpoint?: Viewpoint, speedKph?: number): void
  setRiders(riders: RiderView[]): void
  setQuality(q: Quality): void
  /** 初期化に失敗したデータだけを取り直す */
  retry(): void
  onStatus(cb: (s: SceneStatus) => void): () => void
  /** 描画が止まり、自力では戻らないとき */
  onGraphicsLost(cb: () => void): () => void
  destroy(): void
}

const MB = 1024 * 1024
/**
 * sse は建物、ground は地形の粗さ。distant は遠くの建物をどれだけ粗くするか。
 * msaa は輪郭をなめらかにする処理の細かさ。iPad では解像度の次に重い（docs/feasibility.md）。
 */
const QUALITY: Record<Quality, { resolution: number; msaa: number; sse: number; ground: number; distant: number; cache: number }> = {
  low: { resolution: 0.6, msaa: 1, sse: 32, ground: 8, distant: 100, cache: 128 * MB },
  medium: { resolution: 0.8, msaa: 2, sse: 24, ground: 6, distant: 100, cache: 256 * MB },
  high: { resolution: 1, msaa: 4, sse: 16, ground: 4, distant: 48, cache: 384 * MB },
}
const HEADING_TAU_S = 0.5
const HEIGHT_TAU_S = 0.3
const PITCH = CesiumMath.toRadians(-2)
const SHOT_TAU_S = 0.25
/** 演出はゆっくり変え、視野の動きに気づかせない */
const RUSH_TAU_S = 1.2
/** これ以上離れた移動は、追従させずに直接移す */
const JUMP_M = 50
const ROUTE_MARGIN_DEG = 0.03
/** 上からは遠くまで見える */
const SKY_MARGIN_DEG = 0.08
/** 始点の景色を待つ上限。過ぎたら、読み込みの途中でも走れるようにする */
const FIRST_VIEW_LIMIT_MS = 20_000

export function createRideScene(
  container: HTMLElement,
  credit: HTMLElement,
  route: Route,
  quality: Quality,
): RideScene {
  Ion.defaultAccessToken = ''
  const attribution = document.createElement('div')
  attribution.textContent = ATTRIBUTION
  const cesiumCredit = document.createElement('div')
  credit.replaceChildren(attribution, cesiumCredit)

  const widget = new CesiumWidget(container, {
    baseLayer: false,
    scene3DOnly: true,
    shadows: false,
    creditContainer: cesiumCredit,
    showRenderLoopErrors: false,
  })
  const { scene, camera } = widget
  scene.screenSpaceCameraController.enableInputs = false
  scene.globe.baseColor = Color.fromCssColorString('#8d9488')
  scene.globe.depthTestAgainstTerrain = true
  // Cesium は切り抜く前の地形と比べてカメラが地中にあると判定し、空を消す。
  // カメラは常に路面の上なので、高さを「不明」と答えて判定させない
  scene.globe.getHeight = () => undefined
  // 明るい日中に固定する（日本時間 11 時ごろ）
  widget.clock.currentTime = JulianDate.fromIso8601('2026-05-15T02:00:00Z')
  widget.clock.shouldAnimate = false

  const tilesets: Cesium3DTileset[] = []
  const statusListeners = new Set<(s: SceneStatus) => void>()
  let current = quality
  let destroyed = false
  let status: SceneStatus = { kind: 'loading' }

  const emit = (s: SceneStatus) => {
    status = s
    for (const cb of statusListeners) cb(s)
  }

  const applyQuality = () => {
    const q = QUALITY[current]
    widget.resolutionScale = q.resolution
    scene.msaaSamples = q.msaa
    scene.globe.maximumScreenSpaceError = q.ground
    for (const t of tilesets) {
      t.maximumScreenSpaceError = q.sse
      t.dynamicScreenSpaceErrorDensity = 1e-3
      t.dynamicScreenSpaceErrorFactor = q.distant
      t.cacheBytes = q.cache / Math.max(1, tilesets.length)
    }
  }

  // 走らない範囲の航空写真は取得しない
  const margin = route.kind === 'sky' ? SKY_MARGIN_DEG : ROUTE_MARGIN_DEG
  const lons = route.points.map((p) => p.lon)
  const lats = route.points.map((p) => p.lat)
  scene.imageryLayers.add(
    new ImageryLayer(
      new UrlTemplateImageryProvider({
        url: ORTHO_URL,
        minimumLevel: ORTHO_MIN_LEVEL,
        maximumLevel: ORTHO_MAX_LEVEL,
        rectangle: Rectangle.fromDegrees(
          Math.min(...lons) - margin,
          Math.min(...lats) - margin,
          Math.max(...lons) + margin,
          Math.max(...lats) + margin,
        ),
      }),
    ),
  )

  let roadPrimitive: Primitive | null = null
  const scenery = route.kind === 'sky' ? null : createScenery(route)
  if (route.kind === 'sky') roadPrimitive = scene.primitives.add(createSkyway(route)) as Primitive
  if (scenery) widget.scene.primitives.add(scenery)
  const wind = route.kind === 'sky' ? createWind(route) : null
  if (wind) scene.primitives.add(wind.primitive)
  const start = route.points[0]!
  const facade = createFacade(Cartesian3.fromDegrees(start.lon, start.lat, 0))
  scene.preRender.addEventListener(() => facade.update(camera))

  type Loader = { name: string; load: () => Promise<void> }
  let pending: Loader[] = [
    {
      name: '地形',
      load: async () => {
        const terrain = await CesiumTerrainProvider.fromUrl(TERRAIN_URL, { requestVertexNormals: true })
        // 空中回廊は地形から離れているので、切り抜きも高さ合わせもいらない
        const road = route.kind === 'sky' ? null : await createRoad(route, terrain)
        if (destroyed) return
        scene.terrainProvider = terrain
        if (!road) return
        scene.globe.clippingPolygons = road.clipping
        roadPrimitive = scene.primitives.add(road.primitive) as Primitive
      },
    },
    ...route.buildingTilesets.map((spec) => ({
      name: '建物',
      load: async () => {
        const tileset = await Cesium3DTileset.fromUrl(buildingsUrl(spec))
        if (destroyed) return tileset.destroy()
        tilesets.push(scene.primitives.add(tileset) as Cesium3DTileset)
        tileset.customShader = facade.shader
        tileset.tileLoad.addEventListener(paintBuildings)
        applyQuality()
      },
    })),
  ]

  /** いま見えている範囲の地形と建物が揃うまで待つ。揃う前に走り出すと、読み込みで画面がカクつく */
  const firstView = async () => {
    const until = performance.now() + FIRST_VIEW_LIMIT_MS
    let settled = 0
    const remove = scene.postRender.addEventListener(() => {
      settled = scene.globe.tilesLoaded && tilesets.every((t) => t.tilesLoaded) ? settled + 1 : 0
    })
    while (!destroyed && settled < 10 && performance.now() < until) await new Promise((ok) => setTimeout(ok, 100))
    if (!destroyed) remove()
  }

  let loading = false
  const loadPending = async () => {
    if (loading || destroyed) return
    loading = true
    emit({ kind: 'loading' })
    const results = await Promise.allSettled(pending.map((p) => p.load()))
    if (destroyed) return
    pending = pending.filter((_, i) => results[i]!.status === 'rejected')
    if (pending.length === 0) await firstView()
    loading = false
    if (destroyed) return
    if (pending.length === 0) return emit({ kind: 'ready' })
    const names = [...new Set(pending.map((p) => p.name))].join('・')
    emit({ kind: 'failed', message: `${names}のデータを読み込めませんでした` })
  }

  const graphicsLostListeners = new Set<() => void>()
  const onLost = () => graphicsLostListeners.forEach((cb) => cb())
  scene.canvas.addEventListener('webglcontextlost', onLost)
  // 描画中の例外で Cesium は描画ループを止めるため、こちらから知らせる
  scene.renderError.addEventListener((_scene: unknown, error: unknown) => {
    console.error('描画エラー', error)
    onLost()
  })

  let lastS = Number.NaN
  let lastViewpoint: Viewpoint = 'eye'
  let heading = 0
  let height = 0
  let pitch = PITCH
  let rush = 0
  // 端末で「視差効果を減らす」にしている人には、速さの演出をしない
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const setProgress = (s: number, dtS: number, x = 0, viewpoint: Viewpoint = 'eye', speedKph = 0) => {
    if (destroyed) return
    const follows = Math.abs(s - lastS) < JUMP_M && viewpoint === lastViewpoint
    lastViewpoint = viewpoint
    const goalRush = calm.matches || route.kind !== 'sky' ? 0 : rushAt(speedKph)
    rush = follows ? approach(rush, goalRush, dtS, RUSH_TAU_S) : goalRush
    if (camera.frustum instanceof PerspectiveFrustum) camera.frustum.fov = fovAt(viewpoint, rush)
    wind?.setRush(rush)
    if (viewpoint !== 'eye') {
      const { at, look } = shotFrom(route, viewpoint, s, x)
      const [east, north] = offsetM(at, look)
      const goalHeading = Math.atan2(east, north)
      const goalPitch = Math.atan2(look.h - at.h, Math.hypot(east, north))
      heading = follows ? approachAngle(heading, goalHeading, dtS, SHOT_TAU_S) : goalHeading
      height = follows ? approach(height, at.h, dtS, SHOT_TAU_S) : at.h
      pitch = follows ? approach(pitch, goalPitch, dtS, SHOT_TAU_S) : goalPitch
      lastS = s
      camera.setView({ destination: Cartesian3.fromDegrees(at.lon, at.lat, height), orientation: { heading, pitch, roll: 0 } })
      return
    }
    const road = positionAt(route, s)
    const targetHeading = headingAt(route, s)
    const p = { ...road, ...moveM(road, Math.cos(targetHeading) * x, -Math.sin(targetHeading) * x) }
    const targetHeight = p.h + EYE_ABOVE_ROAD_M
    if (follows) {
      heading = approachAngle(heading, targetHeading, dtS, HEADING_TAU_S)
      height = approach(height, targetHeight, dtS, HEIGHT_TAU_S)
    } else {
      heading = targetHeading
      height = targetHeight
    }
    lastS = s
    camera.setView({
      destination: Cartesian3.fromDegrees(p.lon, p.lat, height),
      orientation: { heading, pitch: PITCH, roll: 0 },
    })
  }

  const riders = createRiders(scene, route)

  applyQuality()
  setProgress(0, 0)
  void loadPending()

  return {
    parts: () => ({ widget, tilesets, facade: facade.shader, road: roadPrimitive, scenery }),
    setProgress,
    setRiders: (list) => {
      if (!destroyed) riders.update(list)
    },
    setQuality(q) {
      current = q
      applyQuality()
    },
    retry: () => void loadPending(),
    onStatus(cb) {
      statusListeners.add(cb)
      cb(status)
      return () => statusListeners.delete(cb)
    },
    onGraphicsLost(cb) {
      graphicsLostListeners.add(cb)
      return () => graphicsLostListeners.delete(cb)
    },
    destroy() {
      destroyed = true
      scene.canvas.removeEventListener('webglcontextlost', onLost)
      widget.destroy()
    },
  }
}
