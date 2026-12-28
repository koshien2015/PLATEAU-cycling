import { headingAt, positionAt, type LonLat, type Route } from '../route/route'
import { moveM } from './road'

export const EYE_ABOVE_ROAD_M = 1.6

/** eye は自分の目の高さ。ほかは、離れた所から自分も見える */
export type Viewpoint = 'eye' | 'chase' | 'front' | 'side' | 'high'

/** 置き場所と、見る先。自分から前・右・上への距離 (m) */
const SHOTS = {
  // 自分の選手が、画面の下の計器に隠れない高さに映るようにする
  chase: { ahead: -9, right: 0, up: 2.4, look: { ahead: 6, up: 0.35 } },
  front: { ahead: 8, right: 0.8, up: 1.7, look: { ahead: 0, up: 0.7 } },
  // 回廊の手すりより高い所から見下ろす
  side: { ahead: 1.5, right: 9, up: 3.4, look: { ahead: 0.5, up: 0.4 } },
  high: { ahead: -26, right: 0, up: 20, look: { ahead: 10, up: 0 } },
} as const
/** 後ろからの視点は横の動きを控えめに追い、酔いにくくする */
const FOLLOW_X = { chase: 0.7, front: 0.7, side: 1, high: 0.3 }

export type Place = LonLat & { h: number }

export function shotFrom(route: Route, viewpoint: Exclude<Viewpoint, 'eye'>, s: number, x: number): { at: Place; look: Place } {
  const { ahead, right, up, look } = SHOTS[viewpoint]
  // 道の端では前へ進めないので、端から見返せる所まで下げる
  const from = route.kind === 'street' ? Math.min(Math.max(s + ahead, 0), route.lengthM) : s + ahead
  const to = route.kind === 'street' && ahead > 0 ? Math.min(s + look.ahead, from - 3) : s + look.ahead
  const place = (at: number, side: number, h: number): Place => {
    const p = positionAt(route, at)
    const heading = headingAt(route, at)
    return { ...moveM(p, Math.cos(heading) * side, -Math.sin(heading) * side), h: p.h + h }
  }
  const lane = x * FOLLOW_X[viewpoint]
  return { at: place(from, lane + right, up), look: place(to, viewpoint === 'chase' || viewpoint === 'high' ? 0 : lane, look.up) }
}

/** カメラのすぐ前に立って、画面をふさぐ選手か */
export function blocksView(viewpoint: Viewpoint, meS: number, meX: number, rider: { s: number; x: number }): boolean {
  if (viewpoint === 'side' || viewpoint === 'high') return false
  if (viewpoint === 'eye') {
    const near = rider.s - meS
    return near <= -1 || (near < 1.6 && Math.abs(rider.x - meX) < 0.9)
  }
  const { ahead, right } = SHOTS[viewpoint]
  const near = (rider.s - (meS + ahead)) * -Math.sign(ahead)
  return near <= -1 || (near < 3 && Math.abs(rider.x - (meX * FOLLOW_X[viewpoint] + right)) < 0.9)
}

export function approach(current: number, target: number, dtS: number, tauS: number): number {
  return current + (target - current) * (1 - Math.exp(-dtS / tauS))
}

export function approachAngle(current: number, target: number, dtS: number, tauS: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  return approach(current, current + diff, dtS, tauS)
}
