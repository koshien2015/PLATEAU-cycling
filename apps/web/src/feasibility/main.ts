// iPad の実機確認用ページ。センサーなしで一定速度で進み、描画性能を表示する。
import { availableRoutes } from '../route/catalog'
import { CourseRecorder } from './course'
import { probe } from './probe'
import { createRideScene, type Quality, type SceneStatus } from '../scene/scene'

declare const BUILT_AT: string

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
const params = new URLSearchParams(location.search)
const probeMs = Number(params.get('probeMs') ?? 4000)
// コースの計測は、道路では 32km/h で約 2 分 15 秒。回廊は 5km と長いので、
// 実際より速い 100km/h で約 3 分にする（読み込みは実際の走行より厳しくなる）
const sky = route.kind === 'sky'
const probeSpeedMps = Number(params.get('probeSpeed') ?? (sky ? 100 : 32)) / 3.6
const courseButton = el<HTMLButtonElement>('course')
let recorder: CourseRecorder | null = null
let renderStarted = 0
let cpuMs = 0
scene.parts().widget.scene.preUpdate.addEventListener(() => (renderStarted = performance.now()))
scene.parts().widget.scene.postRender.addEventListener(() => (cpuMs = performance.now() - renderStarted))
const measure = el<HTMLButtonElement>('measure')
const report = el('probe')
measure.onclick = async () => {
  if (status.kind !== 'ready') return
  if (moving) move.click()
  setBusy(true)
  report.textContent = '測定中です。画面に触らないでください\n'
  await probe(scene.parts(), probeMs, (r) => {
    report.textContent += `${r.name}  ${r.fps.toFixed(0)} fps  CPU ${r.cpuMs.toFixed(1)} ms\n`
  })
  report.textContent += '測定が終わりました'
  setBusy(false)
}
function setBusy(busy: boolean) {
  for (const b of [measure, courseButton, move, slider, quality]) b.disabled = busy
}
courseButton.onclick = () => {
  if (status.kind !== 'ready') return
  if (moving) move.click()
  distance = 0
  recorder = new CourseRecorder(route.lengthM, sky ? 500 : 100)
  setBusy(true)
  report.textContent = '始点から終点まで走って測定中です。画面に触らないでください'
}
function finishCourse(r: CourseRecorder) {
  recorder = null
  setBusy(false)
  report.textContent =
    r.rows()
      .map((s) => `${s.fromM}–${s.toM.toFixed(0)}m  ${s.fps.toFixed(0)} fps  最長 ${s.longestMs.toFixed(0)} ms  CPU ${s.cpuMs.toFixed(1)} ms`)
      .join('\n') + '\n測定が終わりました'
}

const webgl2 = document.createElement('canvas').getContext('webgl2') !== null
const frames: number[] = []
let last = performance.now()
let shown = 0
function frame(now: number) {
  const frameMs = now - last
  const dt = Math.min(frameMs / 1000, 0.25)
  last = now
  if (moving) {
    distance = (distance + SPEED_MPS * dt) % route!.lengthM
    slider.value = String(distance)
  }
  if (recorder) {
    recorder.add(distance, frameMs, cpuMs)
    distance = Math.min(distance + probeSpeedMps * dt, route!.lengthM)
    slider.value = String(distance)
    if (distance >= route!.lengthM) finishCourse(recorder)
  }
  scene.setProgress(distance, dt)

  frames.push(now)
  while (frames[0]! < now - FPS_WINDOW_MS) frames.shift()
  if (now - shown > 500 && frames.length > 1) {
    shown = now
    const gaps = frames.slice(1).map((t, i) => t - frames[i]!)
    info.textContent = [
      // 端末が古い画面のままかどうかを見分ける
      `画面の版: ${BUILT_AT}`,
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
