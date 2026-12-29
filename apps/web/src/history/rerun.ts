import { lastAt, type Track } from '../ride/ghost'
import { draftBehind } from '../ride/race'
import { initialRide, reduceRide, stepRide } from '../ride/ride'
import type { SavedRideDetail } from './api'

const DT = 1 / 20
const STEPS_PER_SAMPLE = 20
const MAX_STEPS = (4 * 3600) / DT
/** これより遅いときは、少なくとも平均のパワーでこぐ。記録で足を止めた所が上りに当たると、進めなくなるため */
const CRAWL_KPH = 3

/**
 * 古い計算式の走行を、今の計算式で走り直したときの推定。ゴールできなければ null。
 * コースの同じ地点では、記録と同じパワーでこぎ、同じだけ人の後ろについていたとみなす。
 */
export function rerun(
  { samples, lengthM, averageW }: SavedRideDetail, grade: (s: number) => number, riderKg: number,
): { timeS: number; averageW: number; track: Track } | null {
  const known = samples.filter((s) => s.powerW !== null)
  if (!known.length) return null
  const from = known.map((s) => s.distanceM)
  const air = known.map((s) => 1 - draftBehind(s.others.map(([at]) => at - s.distanceM)))

  let ride = reduceRide(initialRide, 'start')
  let joules = 0
  const track: Track = { t: [], s: [], rpm: [] }
  for (let step = 0; ride.phase === 'riding'; step++) {
    if (step > MAX_STEPS) return null
    const i = lastAt(from, ride.distanceM)
    const { powerW, cadenceRpm } = known[i]!
    if (step % STEPS_PER_SAMPLE === 0 && ride.distanceM > (track.s.at(-1) ?? -1)) {
      track.t.push(ride.rideTimeS)
      track.s.push(ride.distanceM)
      track.rpm.push(cadenceRpm)
    }
    const push = ride.speedKph < CRAWL_KPH ? Math.max(powerW!, averageW ?? 0) : powerW!
    ride = stepRide(ride, { dtS: DT, powerW: push, routeLengthM: lengthM, grade: grade(ride.distanceM), riderKg, air: air[i]! })
    joules += push * DT
  }
  track.t.push(ride.rideTimeS)
  track.s.push(lengthM)
  track.rpm.push(known.at(-1)!.cadenceRpm)
  return { timeS: ride.rideTimeS, averageW: joules / ride.rideTimeS, track }
}
