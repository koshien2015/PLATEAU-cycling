import { GHOST_COLORS, MAX_GHOSTS, type Track } from '../ride/ghost'
import type { SavedRide, SavedRideDetail } from './api'

export interface Condition {
  routeId: string
  routeVersion: number
  laps: number
  mode: SavedRide['mode']
  speedModel: number
}

/** 相手に選べる走行。rerun があれば、古い計算式の走行を今の計算式で走り直した推定で、タイムと平均パワーも推定値 */
export interface Candidate extends SavedRide {
  rerun?: Track
}

export interface GhostEntry {
  id: string
  name: string
  color: string
  ride: Candidate
}

const byTime = (a: SavedRide, b: SavedRide) => a.timeS - b.timeS
const latest = (rides: Candidate[]) => rides.reduce((a, b) => (b.startedAtMs > a.startedAtMs ? b : a))

/** 同じ道と周回で完走した走行。模擬センサーと実機は混ぜない */
const sameCourse = (rides: SavedRide[], now: Condition) =>
  rides.filter((r) =>
    r.status === 'finished' && r.routeId === now.routeId && r.routeVersion === now.routeVersion && r.laps === now.laps && r.mode === now.mode)

/** 今と同じ計算式で完走した走行。速い順 */
export const candidatesFor = (rides: SavedRide[], now: Condition): SavedRide[] =>
  sameCourse(rides, now).filter((r) => r.speedModel === now.speedModel).sort(byTime)

/** 計算式だけが今より古い走行。そのままでは比べられないので、走り直しを推定してから相手にする */
export const olderFor = (rides: SavedRide[], now: Condition): SavedRide[] =>
  sameCourse(rides, now).filter((r) => r.speedModel < now.speedModel)

const isReal = (r: Candidate) => !r.rerun

/** 自己ベスト。推定は数えない */
export const bestOf = (rides: Candidate[]): Candidate | undefined => rides.filter(isReal).sort(byTime)[0]

/** 自己ベストと前回は必ず入れ、残りは速い人から遅い人まで偏りなく選ぶ。推定は、空きがあるときだけ */
function pick(all: Candidate[]): Candidate[] {
  const sorted = all.filter(isReal)
  if (sorted.length <= MAX_GHOSTS) return [...sorted, ...all.filter((r) => !isReal(r))].slice(0, MAX_GHOSTS)
  const fixed = [...new Set([sorted[0]!, latest(sorted)])]
  const rest = sorted.filter((r) => !fixed.includes(r))
  const open = MAX_GHOSTS - fixed.length
  return [...fixed, ...Array.from({ length: open }, (_, i) => rest[Math.round(((i + 1) * rest.length) / open) - 1]!)]
}

/** 走る顔ぶれ。picked は手で選んだ走行の id で、null ならおまかせ */
export function lineupOf(candidates: Candidate[], picked: string[] | null): GhostEntry[] {
  if (!candidates.length) return []
  const sorted = [...candidates].sort(byTime)
  const chosen = sorted.filter((r) => picked?.includes(r.id)).slice(0, MAX_GHOSTS)
  const line = (chosen.length ? chosen : pick(sorted)).sort(byTime)
  const real = sorted.filter(isReal)
  const best = real[0]
  const last = real.length ? latest(real) : undefined
  const day = (r: Candidate) => new Date(r.startedAtMs).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
  const dayTime = (r: Candidate) =>
    `${day(r)} ${new Date(r.startedAtMs).toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })}`
  const dated = line.filter((r) => r !== best && r !== last)
  const nameOf = (r: Candidate) => {
    if (r === best) return '自己ベスト'
    if (r === last) return '前回の自分'
    const alone = dated.filter((o) => day(o) === day(r)).length === 1
    if (r.rerun) return `${alone ? day(r) : dayTime(r)}（推定）`
    return alone ? `${day(r)}の自分` : dayTime(r)
  }
  return line.map((ride, i) => ({ id: `ghost${i + 1}`, name: nameOf(ride), color: GHOST_COLORS[i]!, ride }))
}

export function trackOf({ samples, timeS, lengthM }: SavedRideDetail): Track {
  if (!samples.length) throw new Error('走りの記録がありません')
  const before = samples.filter((s) => s.timeS < timeS && s.distanceM < lengthM)
  return {
    t: [...before.map((s) => s.timeS), timeS],
    s: [...before.map((s) => s.distanceM), lengthM],
    rpm: [...before.map((s) => s.cadenceRpm), samples.at(-1)!.cadenceRpm],
  }
}
