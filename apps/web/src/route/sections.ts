import { positionAt, type Route } from './route'

/** タイムを比べる区間。from と to は 1 周の中の距離 */
export interface Section {
  name: string
  from: number
  to: number
  /** 道路のコースは坂を計算に入れないので null */
  slope: 'up' | 'down' | 'flat' | null
  /** 始まりから終わりまでに上る高さ (m)。下りは負 */
  riseM: number
}

const STEP_M = 10
/** これだけ上り下りが入れ替わったら、坂が変わったとみなす */
const TURN_M = 3
const MIN_M = 250
/** 坂で区切れないときの、1 区間のおよその長さ */
const EVEN_M = 800
const FLAT_M = 2

/** 山と谷の場所。TURN_M より小さな凹凸は無視する */
function turns(route: Route): number[] {
  const found: number[] = []
  const start = { s: 0, h: positionAt(route, 0).h }
  let [top, bottom] = [start, start]
  let way: 'up' | 'down' | null = null
  for (let s = STEP_M; s < route.lengthM; s += STEP_M) {
    const here = { s, h: positionAt(route, s).h }
    if (here.h > top.h) top = here
    if (here.h < bottom.h) bottom = here
    if (way !== 'down' && top.h - here.h >= TURN_M) {
      if (way === 'up') found.push(top.s)
      way = 'down'
      bottom = here
    } else if (way !== 'up' && here.h - bottom.h >= TURN_M) {
      if (way === 'down') found.push(bottom.s)
      way = 'up'
      top = here
    }
  }
  return found
}

function evenCuts(lengthM: number): number[] {
  const count = Math.max(1, Math.round(lengthM / Math.min(EVEN_M, Math.max(MIN_M, lengthM / 2))))
  return Array.from({ length: count - 1 }, (_, i) => Math.round((lengthM * (i + 1)) / count))
}

/** 1 周を、上りと下りの変わり目で区切る */
export function sectionsOf(route: Route): Section[] {
  const { lengthM } = route
  const sky = route.kind === 'sky'
  const cuts: number[] = []
  for (const s of sky ? turns(route) : []) if (s - (cuts.at(-1) ?? 0) >= MIN_M && lengthM - s >= MIN_M) cuts.push(s)
  const marks = [0, ...(cuts.length ? cuts : evenCuts(lengthM)), lengthM]
  return marks.slice(1).map((to, i) => {
    const from = marks[i]!
    const riseM = positionAt(route, Math.min(to, lengthM - 0.01)).h - positionAt(route, from).h
    const slope = !sky ? null : riseM > FLAT_M ? 'up' : riseM < -FLAT_M ? 'down' : 'flat'
    return { name: `S${i + 1}`, from, to, slope, riseM }
  })
}
