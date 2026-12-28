import { ME, type RaceResult } from '../ride/race'
import { gradeAt, positionAt, type Route } from '../route/route'

export interface Climb {
  from: number
  to: number
  /** 平均の勾配 */
  grade: number
}

const STEP_M = 10
const CLIMB_GRADE = 0.015
const CLIMB_MIN_M = 150

/** 1 周の中の、続いた上り */
export function climbsOf(route: Route): Climb[] {
  const climbs: Climb[] = []
  let from: number | null = null
  for (let s = 0; s <= route.lengthM; s += STEP_M) {
    const up = s + STEP_M <= route.lengthM && gradeAt(route, s) > CLIMB_GRADE
    if (up) from ??= s
    else if (from !== null) {
      if (s - from >= CLIMB_MIN_M) climbs.push({ from, to: s, grade: (positionAt(route, s - 0.01).h - positionAt(route, from).h) / (s - from) })
      from = null
    }
  }
  return climbs
}

export function courseStats(route: Route) {
  let [climbM, steepest] = [0, 0]
  for (let s = 0; s + STEP_M < route.lengthM; s += STEP_M) {
    climbM += Math.max(0, positionAt(route, s + STEP_M).h - positionAt(route, s).h)
    steepest = Math.max(steepest, gradeAt(route, s))
  }
  return { climbM, steepest }
}

export interface Moment {
  timeS: number
  distanceM: number
  /** 1 人で走るときは null */
  rank: number | null
  riders: number
  /** すぐ後ろの選手（いま抜いた相手） */
  passed: string | null
}
export interface Announcement {
  title: string
  detail?: string
  kind: 'pass' | 'lead' | 'climb' | 'lap' | 'sprint'
}

/** スタート直後は順位が入り乱れるので、落ち着くまで待つ */
const SETTLE_S = 25
const PASS_COOLDOWN_S = 8

/** 走行中に 1 回だけ知らせる出来事を選ぶ。遅れや順位の低下は知らせない */
export function createAnnouncer(course: { lapM: number; laps: number; climbs: Climb[] }): (m: Moment) => Announcement | null {
  const totalM = course.lapM * course.laps
  let last: Moment | null = null
  let quietUntil = 0
  return (now) => {
    const before = last
    last = now
    if (!before || now.distanceM < before.distanceM) return null
    const crossed = (s: number) => before.distanceM < s && now.distanceM >= s

    if (crossed(totalM - 500)) return { kind: 'sprint', title: 'ラストスパート！', detail: '残り 500m' }
    if (crossed(totalM - 1000)) return { kind: 'sprint', title: '残り 1km' }
    for (let lap = 1; lap < course.laps; lap++) {
      if (crossed(course.lapM * lap)) return { kind: 'lap', title: `${lap + 1} / ${course.laps} 周目` }
    }
    if (now.rank !== null && before.rank !== null && now.rank < before.rank && now.timeS >= SETTLE_S && now.timeS >= quietUntil) {
      quietUntil = now.timeS + PASS_COOLDOWN_S
      const detail = now.passed ? `${now.passed} を抜いた` : undefined
      return now.rank === 1 ? { kind: 'lead', title: '先頭に立った！', detail } : { kind: 'pass', title: `${now.rank}位に浮上！`, detail }
    }
    for (let lap = 0; lap < course.laps; lap++) {
      const climb = course.climbs.find((c) => crossed(course.lapM * lap + c.from))
      if (climb) {
        const length = Math.round((climb.to - climb.from) / 10) * 10
        return { kind: 'climb', title: `上り ${length}m`, detail: `平均 ${(climb.grade * 100).toFixed(1)}%` }
      }
    }
    return null
  }
}

export function resultMessage(list: RaceResult[]): string {
  const i = list.findIndex((r) => r.id === ME.id)
  const other = list[i === 0 ? 1 : i - 1]!
  const gap = Math.abs(other.timeS - list[i]!.timeS).toFixed(1)
  return i === 0 ? `${gap} 秒差で優勝！` : `あと ${gap} 秒で ${i} 位でした`
}
