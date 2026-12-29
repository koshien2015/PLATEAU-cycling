import { expect, test } from 'vitest'
import { draftBehind } from '../ride/race'
import { SPEED_MODEL_VERSION, initialRide, reduceRide, stepRide } from '../ride/ride'
import type { SavedRideDetail } from './api'
import type { RideSample } from './recorder'
import { rerun } from './rerun'

const LENGTH = 2000
const flat = () => 0
const hill = (s: number) => (s > 500 && s < 1000 ? 0.05 : s > 1000 && s < 1500 ? -0.05 : 0)

/** 今の計算式で走った記録を作る */
function record(o: { power?: (t: number) => number | null; grade?: (s: number) => number; kg?: number; aheadM?: number } = {}): SavedRideDetail {
  const { power = () => 100, grade = flat, kg = 65, aheadM } = o
  const samples: RideSample[] = []
  let ride = reduceRide(initialRide, 'start')
  let joules = 0
  for (let i = 0; ride.phase === 'riding' && i < 100_000; i++) {
    const t = i / 20
    const powerW = power(t)
    const others: [number, number][] = aheadM === undefined ? [] : [[ride.distanceM + aheadM, 0]]
    if (i % 20 === 0) {
      samples.push({ elapsedS: t, timeS: ride.rideTimeS, distanceM: ride.distanceM, speedKph: ride.speedKph, powerW, heartRateBpm: 150, cadenceRpm: 70, x: 0, others })
    }
    const air = 1 - draftBehind(others.map(([s]) => s - ride.distanceM))
    ride = stepRide(ride, { dtS: 1 / 20, powerW, routeLengthM: LENGTH, grade: grade(ride.distanceM), riderKg: kg, air })
    joules += (powerW ?? 0) / 20
  }
  expect(ride.phase).toBe('finished')
  return {
    id: 'a', startedAtMs: 0, mode: 'ble', status: 'finished', routeId: 'sky', routeVersion: 1, lengthM: LENGTH, laps: 1, speedModel: SPEED_MODEL_VERSION - 1,
    rivalW: null, rivals: [], timeS: ride.rideTimeS, distanceM: LENGTH, averageW: joules / ride.rideTimeS, maxW: 100, averageHeartRateBpm: null,
    maxHeartRateBpm: null, results: null, samples,
  }
}
const near = (a: number, b: number, share: number) => expect(Math.abs(a / b - 1)).toBeLessThan(share)

test('同じ坂なら、記録とほぼ同じタイムと平均パワーになる', () => {
  const saved = record({ grade: hill, power: (t) => 100 + 30 * Math.sin(t / 15) })
  const again = rerun(saved, hill, 65)!
  near(again.timeS, saved.timeS, 0.02)
  near(again.averageW, saved.averageW!, 0.03)
})
test('坂が急になった分だけ遅くなる', () => {
  const saved = record({ grade: (s) => hill(s) / 2 })
  expect(rerun(saved, hill, 65)!.timeS).toBeGreaterThan(saved.timeS * 1.05)
})
test('人の後ろで空気抵抗が減っていた分も入れる', () => {
  const saved = record({ aheadM: 3 })
  near(rerun(saved, flat, 65)!.timeS, saved.timeS, 0.02)
  const alone = { ...saved, samples: saved.samples.map((s) => ({ ...s, others: [] })) }
  expect(rerun(alone, flat, 65)!.timeS).toBeGreaterThan(saved.timeS * 1.05)
})
test('走りは 0 から始まり、必ずゴールの地点とタイムで終わる', () => {
  const { track, timeS } = rerun(record(), flat, 65)!
  expect([track.t[0], track.s[0]]).toEqual([0, 0])
  expect([track.t.at(-1), track.s.at(-1)]).toEqual([timeS, LENGTH])
  expect(track.rpm).toHaveLength(track.t.length)
  for (const values of [track.t, track.s]) expect(values.every((v, i) => i === 0 || v > values[i - 1]!)).toBe(true)
})
test('途切れや足を止めた所が上りに当たっても、止まったままにならない', () => {
  const saved = record({ grade: flat, power: (t) => (t < 3 ? 0 : t > 100 && t < 108 ? null : t > 130 && t < 150 ? 0 : 90) })
  const again = rerun(saved, () => 0.05, 65)!
  expect(again.timeS).toBeGreaterThan(saved.timeS)
  expect(again.track.s.at(-1)).toBe(LENGTH)
})
test('ゴールまで計算できない記録は null', () => {
  const saved = record()
  expect(rerun({ ...saved, samples: [] }, flat, 65)).toBeNull()
  expect(rerun({ ...saved, averageW: 0, samples: saved.samples.map((s) => ({ ...s, powerW: null })) }, flat, 65)).toBeNull()
})
