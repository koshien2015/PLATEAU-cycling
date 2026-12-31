/** 1 回の走行の区間タイム。周ごと、区間ごと。走り切っていないか、途絶のあった区間は null */
export interface SectionRide {
  id: string
  startedAtMs: number
  laps: (number | null)[][]
}

export interface SectionBest {
  timeS: number
  rideId: string
  startedAtMs: number
  lap: number
}

/** 0.1 秒で表示するので、それに満たない差は更新としない */
export const RECORD_BY_S = 0.05

export function bestsOf(rides: SectionRide[], count: number): (SectionBest | null)[] {
  return Array.from({ length: count }, (_, i) => {
    let best: SectionBest | null = null
    for (const r of rides) {
      r.laps.forEach((times, lap) => {
        const timeS = times[i]
        if (timeS != null && (!best || timeS < best.timeS)) best = { timeS, rideId: r.id, startedAtMs: r.startedAtMs, lap }
      })
    }
    return best
  })
}

/** その走行が、それより前の走行のベストを縮めた区間 */
export function newRecords(rides: SectionRide[], rideId: string, count: number): { index: number; byS: number }[] {
  const ride = rides.find((r) => r.id === rideId)
  if (!ride) return []
  const before = bestsOf(rides.filter((r) => r.startedAtMs < ride.startedAtMs), count)
  return bestsOf([ride], count).flatMap((now, index) => {
    const old = before[index]
    const byS = now && old ? old.timeS - now.timeS : 0
    return byS >= RECORD_BY_S ? [{ index, byS }] : []
  })
}
