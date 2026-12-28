import { GHOST_COLORS, MAX_GHOSTS, type Track } from '../ride/ghost'
import type { SavedRide, SavedRideDetail } from './api'

export interface Condition {
  routeId: string
  routeVersion: number
  laps: number
  mode: SavedRide['mode']
  speedModel: number
}

export interface GhostEntry {
  id: string
  name: string
  color: string
  ride: SavedRide
}

const byTime = (a: SavedRide, b: SavedRide) => a.timeS - b.timeS
const latest = (rides: SavedRide[]) => rides.reduce((a, b) => (b.startedAtMs > a.startedAtMs ? b : a))

/** 同じ道・周回・計算式で完走した走行。模擬センサーと実機は混ぜない。速い順 */
export function candidatesFor(rides: SavedRide[], now: Condition): SavedRide[] {
  return rides
    .filter((r) =>
      r.status === 'finished' && r.routeId === now.routeId && r.routeVersion === now.routeVersion
      && r.laps === now.laps && r.mode === now.mode && r.speedModel === now.speedModel)
    .sort(byTime)
}

/** 自己ベストと前回は必ず入れ、残りは速い人から遅い人まで偏りなく選ぶ */
function pick(sorted: SavedRide[]): SavedRide[] {
  if (sorted.length <= MAX_GHOSTS) return sorted
  const fixed = [...new Set([sorted[0]!, latest(sorted)])]
  const rest = sorted.filter((r) => !fixed.includes(r))
  const open = MAX_GHOSTS - fixed.length
  return [...fixed, ...Array.from({ length: open }, (_, i) => rest[Math.round(((i + 1) * rest.length) / open) - 1]!)]
}

/** 走る顔ぶれ。picked は手で選んだ走行の id で、null ならおまかせ */
export function lineupOf(candidates: SavedRide[], picked: string[] | null): GhostEntry[] {
  if (!candidates.length) return []
  const sorted = [...candidates].sort(byTime)
  const chosen = sorted.filter((r) => picked?.includes(r.id)).slice(0, MAX_GHOSTS)
  const line = (chosen.length ? chosen : pick(sorted)).sort(byTime)
  const last = latest(sorted)
  const day = (r: SavedRide) => new Date(r.startedAtMs).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
  const dated = line.filter((r) => r !== sorted[0] && r !== last)
  const nameOf = (r: SavedRide) => {
    if (r === sorted[0]) return '自己ベスト'
    if (r === last) return '前回の自分'
    if (dated.filter((o) => day(o) === day(r)).length === 1) return `${day(r)}の自分`
    return `${day(r)} ${new Date(r.startedAtMs).toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })}`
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
