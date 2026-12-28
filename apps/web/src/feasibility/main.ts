// iPad の実機確認用ページ。センサーなしで一定速度で進み、描画性能を表示する。
import { availableRoutes } from '../route/catalog'
import { probe } from './probe'
import { createRideScene, type Quality, type SceneStatus } from '../scene/scene'

const SPEED_MPS = 16 / 3.6
const FPS_WINDOW_MS = 5000
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const route = availableRoutes()[0]
if (!route) throw new Error('コースがありません')
const scene = createRideScene(el('scene'), el('credit'), route, 'medium')

const slider = el<HTMLInputElement>('position')
const move = el<HTMLButtonElement>('move')
const retry = el<HTMLButtonElement>('retry')
const info = el('info')
slider.max = String(Math.floor(route.lengthM))

let status: SceneStatus = { kind: 'loading' }
let moving = false
let distance = 0
let lost = 0
scene.onStatus((s) => {
  status = s
  retry.hidden = s.kind !== 'failed'
})
scene.onGraphicsLost(() => lost++)
retry.onclick = () => scene.retry()
move.onclick = () => {
  moving = !moving
  move.textContent = moving ? '停止' : '前進'
}
slider.oninput = () => (distance = Number(slider.value))
const quality = el<HTMLSelectElement>('quality')
quality.onchange = () => scene.setQuality(quality.value as Quality)

// 1 項目 4 秒（待ち時間を含めて 6 秒）、全部で約 1 分
const probeMs = Number(new URLSearchParams(location.search).get('probeMs') ?? 4000)
const measure = el<HTMLButtonElement>('measure')
const report = el('probe')
measure.onclick = async () => {
  if (status.kind !== 'ready') return
  if (moving) move.click()
  measure.disabled = true
  report.textContent = '測定中です。画面に触らないでください\n'
  await probe(scene.parts(), probeMs, (r) => {
    report.textContent += `${r.name}  ${r.fps.toFixed(0)} fps  CPU ${r.cpuMs.toFixed(1)} ms\n`
  })
  report.textContent += '測定が終わりました'
  measure.disabled = false
}

const webgl2 = document.createElement('canvas').getContext('webgl2') !== null
const frames: number[] = []
let last = performance.now()
let shown = 0
function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.25)
  last = now
  if (moving) {
    distance = (distance + SPEED_MPS * dt) % route!.lengthM
    slider.value = String(distance)
  }
  scene.setProgress(distance, dt)

  frames.push(now)
  while (frames[0]! < now - FPS_WINDOW_MS) frames.shift()
  if (now - shown > 500 && frames.length > 1) {
    shown = now
    const gaps = frames.slice(1).map((t, i) => t - frames[i]!)
    info.textContent = [
      `地図: ${status.kind === 'failed' ? status.message : { loading: '読み込み中', ready: '準備完了' }[status.kind]}`,
      `FPS: 平均 ${(((frames.length - 1) * 1000) / (now - frames[0]!)).toFixed(0)} / 最低 ${(1000 / Math.max(...gaps)).toFixed(0)}（直近 5 秒）`,
      `位置: ${distance.toFixed(0)} / ${route!.lengthM.toFixed(0)} m`,
      `WebGL2: ${webgl2 ? '可' : '不可'} / 描画の中断: ${lost} 回`,
      `画面: ${innerWidth}×${innerHeight} @${devicePixelRatio}`,
      `HTTPS 相当: ${isSecureContext ? 'はい' : 'いいえ'} / スリープ防止: ${'wakeLock' in navigator ? '可' : '不可'}`,
    ].join('\n')
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
