import type { Route } from '../route/route'
import type { Viewpoint } from './camera'

// 速さの演出。回廊は地面から数十 m の高さにあり、街はゆっくりとしか動かない。
// 視野と、空中に置いた風の筋で補う。速度の計算には関わらない

/** 効き始めと、効ききる速さ (km/h) */
const FROM_KPH = 18
const FULL_KPH = 45
const FOV_DEG = 60
const FOV_FULL_DEG = 80

/** 速さの演出の強さ。0 で普段どおり、1 で最大 */
export function rushAt(speedKph: number): number {
  const t = Math.min(1, Math.max(0, (speedKph - FROM_KPH) / (FULL_KPH - FROM_KPH)))
  return t * (2 - t)
}

/** 画面の横幅に映る角度 (rad)。離れて見る視点では、遠近が変わると不自然なので変えない */
export function fovAt(viewpoint: Viewpoint, rush: number): number {
  const wide = viewpoint === 'eye' || viewpoint === 'chase' ? rush : 0
  return ((FOV_DEG + (FOV_FULL_DEG - FOV_DEG) * wide) * Math.PI) / 180
}

/** 筋を置かない、道の中央からの幅。選手と正面の眺めをふさがない */
export const WIND_KEEP_OUT_M = 2.6
const WIND_SPREAD_M = 6
const WIND_TOP_M = 5.5
const WIND_EVERY_M = 1.6

export interface Streak {
  s: number
  /** 道の中央からの位置。左が負 (m) */
  x: number
  /** 路面からの高さ (m) */
  up: number
}

/** 風の筋の場所。コースに固定するので、走る速さのとおりに後ろへ流れる */
export function windStreaks(route: Route): Streak[] {
  const rand = (i: number, k: number) => {
    const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
    return v - Math.floor(v)
  }
  const n = Math.round(route.lengthM / WIND_EVERY_M)
  return Array.from({ length: n }, (_, i) => ({
    s: ((i + rand(i, 1)) / n) * route.lengthM,
    x: (i % 2 ? 1 : -1) * (WIND_KEEP_OUT_M + rand(i, 2) * WIND_SPREAD_M),
    up: 0.5 + rand(i, 3) * (WIND_TOP_M - 0.5),
  }))
}
