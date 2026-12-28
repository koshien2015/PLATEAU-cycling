// iPad で何が重いかを調べる。部品を 1 つずつ切り替え、その間の FPS と CPU の処理時間を測る。
// FPS が低いのに CPU の時間が短ければ、GPU（画素を塗る処理）が限界になっている。
import { CustomShader, LightingModel } from 'cesium'
import type { SceneParts } from '../scene/scene'

export interface ProbeRow {
  name: string
  fps: number
  cpuMs: number
}

function variants({ widget, tilesets, facade, road }: SceneParts): [string, () => void][] {
  const { scene } = widget
  const plain = new CustomShader({
    lightingModel: LightingModel.UNLIT,
    fragmentShaderText: 'void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) { material.diffuse = vec3(0.6); }',
  })
  const { resolutionScale } = widget
  const reset = () => {
    for (const t of tilesets) {
      t.customShader = facade
      t.show = true
    }
    if (road) road.show = true
    scene.globe.show = true
    if (scene.globe.clippingPolygons) scene.globe.clippingPolygons.enabled = true
    if (scene.skyAtmosphere) scene.skyAtmosphere.show = true
    scene.msaaSamples = 4
    scene.logarithmicDepthBuffer = true
    widget.resolutionScale = resolutionScale
  }
  const change = (apply: () => void) => () => {
    reset()
    apply()
  }
  return [
    ['そのまま', reset],
    ['窓なし', change(() => tilesets.forEach((t) => (t.customShader = plain)))],
    ['建物なし', change(() => tilesets.forEach((t) => (t.show = false)))],
    ['路面なし', change(() => road && (road.show = false))],
    ['切り抜きなし', change(() => scene.globe.clippingPolygons && (scene.globe.clippingPolygons.enabled = false))],
    ['地面なし', change(() => (scene.globe.show = false))],
    ['空なし', change(() => scene.skyAtmosphere && (scene.skyAtmosphere.show = false))],
    ['なめらか処理なし', change(() => (scene.msaaSamples = 1))],
    ['対数深度なし', change(() => (scene.logarithmicDepthBuffer = false))],
    ['解像度 半分', change(() => (widget.resolutionScale = resolutionScale / 2))],
    ['そのまま（最後）', reset],
  ]
}

/** 1 項目につき、切り替えが落ち着くのを待ってから measureMs の間測る */
export async function probe(parts: SceneParts, measureMs: number, onRow: (row: ProbeRow) => void): Promise<void> {
  const { scene } = parts.widget
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  for (const [name, apply] of variants(parts)) {
    apply()
    await wait(measureMs / 2)
    let started = 0
    let cpu = 0
    let frames = 0
    const removeStart = scene.preUpdate.addEventListener(() => (started = performance.now()))
    const removeEnd = scene.postRender.addEventListener(() => {
      cpu += performance.now() - started
      frames++
    })
    const from = performance.now()
    await wait(measureMs)
    const elapsed = performance.now() - from
    removeStart()
    removeEnd()
    onRow({ name, fps: (frames * 1000) / elapsed, cpuMs: cpu / Math.max(1, frames) })
  }
}
