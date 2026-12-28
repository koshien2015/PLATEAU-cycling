import { ME, draftBehind, type Standing } from '../ride/race'
import type { RideState } from '../ride/ride'
import type { SavedRideDetail } from './api'

export interface ReplayRider {
  id: string
  name: string
  color: string
  s: number
  x: number
}

export interface ReplayMoment {
  ride: RideState
  x: number
  /** 直前に記録した値。測れていなければ null のまま */
  powerW: number | null
  heartRateBpm: number | null
  cadenceRpm: number | null
  riders: ReplayRider[]
  /** 1 人の走行では空 */
  standings: Standing[]
  draft: number
}

/** 並んだ値の中で、v 以下の最後の位置 */
function lastAt(values: number[], v: number): number {
  let [lo, hi] = [0, values.length - 1]
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (values[mid]! <= v) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** 保存した走行の、好きな時刻の様子を求める */
export function createReplay(saved: SavedRideDetail): { durationS: number; at(elapsedS: number): ReplayMoment } {
  const { samples, rivals } = saved
  const clock = samples.map((s) => s.elapsedS)
  const raceTime = samples.map((s) => s.timeS)
  const people = [ME, ...rivals]
  const tracks = people.map((_, i) => samples.map((s) => (i === 0 ? s.distanceM : (s.others[i - 1]?.[0] ?? 0))))

  /** その地点を通ったときのレースの時間 */
  const passedAt = (track: number[], s: number): number => {
    const i = lastAt(track, s)
    const j = Math.min(i + 1, track.length - 1)
    const step = track[j]! - track[i]!
    return raceTime[i]! + (step > 0 ? ((raceTime[j]! - raceTime[i]!) * Math.max(0, s - track[i]!)) / step : 0)
  }

  return {
    durationS: clock.at(-1) ?? 0,
    at(elapsedS) {
      const i = lastAt(clock, elapsedS)
      const [a, b] = [samples[i]!, samples[Math.min(i + 1, samples.length - 1)]!]
      const span = b.elapsedS - a.elapsedS
      const t = span > 0 ? Math.min(1, Math.max(0, (elapsedS - a.elapsedS) / span)) : 0
      const mix = (p: number, q: number) => p + (q - p) * t
      const ride: RideState = {
        phase: 'riding',
        distanceM: mix(a.distanceM, b.distanceM),
        speedKph: mix(a.speedKph, b.speedKph),
        filteredPowerW: a.powerW ?? 0,
        rideTimeS: mix(a.timeS, b.timeS),
      }
      const x = mix(a.x, b.x)
      const riders = people.map(({ id, name, color }, n): ReplayRider => {
        if (n === 0) return { id, name, color, s: ride.distanceM, x }
        const [p, q] = [a.others[n - 1] ?? [0, 0], b.others[n - 1] ?? [0, 0]]
        return { id, name, color, s: mix(p[0], q[0]), x: mix(p[1], q[1]) }
      })
      const gapS = (r: ReplayRider, n: number) =>
        n === 0 ? 0
        : r.s >= ride.distanceM ? ride.rideTimeS - passedAt(tracks[n]!, ride.distanceM)
        : passedAt(tracks[0]!, r.s) - ride.rideTimeS
      const list = riders
        .map((r, n) => ({ id: r.id, name: r.name, color: r.color, distanceM: r.s, gapM: r.s - ride.distanceM, gapS: gapS(r, n) }))
        .sort((p, q) => q.distanceM - p.distanceM)
        .map((r, n) => ({ ...r, rank: n + 1 }))
      return {
        ride, x, riders,
        powerW: a.powerW, heartRateBpm: a.heartRateBpm, cadenceRpm: a.cadenceRpm,
        standings: rivals.length ? list : [],
        draft: draftBehind(riders.slice(1).map((r) => r.s - ride.distanceM)),
      }
    },
  }
}
