/** 走りの記録。レースの時間ごとの、進んだ距離とケイデンス */
export interface Track {
  t: number[]
  s: number[]
  rpm: (number | null)[]
}

/** 過去の自分。記録どおりの位置を走る */
export interface Ghost {
  id: string
  name: string
  color: string
  timeS: number
  averageW: number
  track: Track
}

export const GHOST_COLORS = ['#5fd4ff', '#ff8fc7', '#9be86b', '#c3a5ff', '#ffb266']
export const MAX_GHOSTS = GHOST_COLORS.length
export const isGhost = (id: string) => id.startsWith('ghost')

/** 並んだ値の中で、v 以下の最後の位置 */
export function lastAt(values: number[], v: number): number {
  let [lo, hi] = [0, values.length - 1]
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (values[mid]! <= v) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function ghostAt({ track: { t, s, rpm }, timeS }: Ghost, clockS: number): { distanceM: number; speedKph: number; rpm: number | null } {
  const lengthM = s.at(-1)!
  if (clockS >= timeS) {
    // ゴールの先は記録がないので、平均の速さで抜けていく
    const mps = lengthM / timeS
    return { distanceM: lengthM + (clockS - timeS) * mps, speedKph: mps * 3.6, rpm: rpm.at(-1)! }
  }
  const i = Math.min(lastAt(t, clockS), t.length - 2)
  const mps = (s[i + 1]! - s[i]!) / (t[i + 1]! - t[i]!)
  return { distanceM: s[i]! + mps * (clockS - t[i]!), speedKph: mps * 3.6, rpm: rpm[i]! }
}
