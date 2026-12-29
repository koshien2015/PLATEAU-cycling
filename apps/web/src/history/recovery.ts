/** ゴールからの秒と、そのときの値。測れなければ null */
export interface RecoverySample {
  s: number
  heartRateBpm: number | null
  powerW: number | null
}
export type RecoveryProgress = 'measuring' | 'done' | 'stopped'

export const RECOVERY_S = 60
/** 心拍計がなさそうだと決めるまでの時間 */
const NO_HEART_RATE_S = 5
/** 1 分の時点とみなす幅。gateway の analysis.py と同じ */
const END_S = 5

/** ゴールのあと 1 分の心拍を集める。1 秒に 1 回呼ぶ。画面を離れて間が空いても、1 分の時点を測れればよい */
export function createRecovery(): { samples: RecoverySample[]; add(s: number, now: Omit<RecoverySample, 's'>): RecoveryProgress } {
  const samples: RecoverySample[] = []
  let progress: RecoveryProgress = 'measuring'
  return {
    samples,
    add(s, { heartRateBpm, powerW }) {
      if (progress !== 'measuring') return progress
      if (s > RECOVERY_S + END_S) return (progress = 'stopped')
      samples.push({ s, heartRateBpm, powerW })
      if (s >= NO_HEART_RATE_S && samples.every((x) => x.heartRateBpm === null)) return (progress = 'stopped')
      const ended = samples.some((x) => x.s > RECOVERY_S - END_S && x.heartRateBpm !== null)
      return (progress = s >= RECOVERY_S && ended ? 'done' : 'measuring')
    },
  }
}
