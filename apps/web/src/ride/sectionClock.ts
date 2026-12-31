/** 走行中の区間タイム。保存した走行のタイムは PC が同じ決まりで求める（gateway の section_times） */
export interface SectionClock {
  lap: number
  /** いま走っている区間 */
  index: number
  /** いまの区間に入った時刻 */
  fromS: number
  /** この周で走り終えた区間のタイム。途絶があれば null */
  done: (number | null)[]
  lost: boolean
  last: { timeS: number; distanceM: number }
}

export interface Passed {
  lap: number
  index: number
  timeS: number | null
}

export const startSections = (): SectionClock => ({ lap: 0, index: 0, fromS: 0, done: [], lost: false, last: { timeS: 0, distanceM: 0 } })

/** cuts は 1 周の中の区切りで、最後が 1 周の長さ */
export function stepSections(
  clock: SectionClock, cuts: number[], laps: number, now: { timeS: number; distanceM: number; lost: boolean },
): { clock: SectionClock; passed: Passed[] } {
  const lapM = cuts.at(-1)!
  const { last } = clock
  const passed: Passed[] = []
  let { lap, index, fromS, done, lost } = clock
  lost ||= now.lost
  while (index < cuts.length) {
    const mark = lap * lapM + cuts[index]!
    if (now.distanceM < mark) break
    const step = now.distanceM - last.distanceM
    const at = step > 0 ? last.timeS + ((now.timeS - last.timeS) * (mark - last.distanceM)) / step : now.timeS
    const timeS = lost ? null : at - fromS
    passed.push({ lap, index, timeS })
    done = [...done, timeS]
    fromS = at
    lost = now.lost
    index++
    if (index === cuts.length && lap + 1 < laps) [lap, index, done] = [lap + 1, 0, []]
  }
  return { clock: { lap, index, fromS, done, lost, last: { timeS: now.timeS, distanceM: now.distanceM } }, passed }
}
