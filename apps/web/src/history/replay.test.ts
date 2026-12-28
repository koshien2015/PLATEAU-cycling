import { expect, test } from 'vitest'
import { createRace, standings, stepRace } from '../ride/race'
import { initialRide, reduceRide, stepRide } from '../ride/ride'
import type { SavedRideDetail } from './api'
import type { RideSample } from './recorder'
import { createReplay } from './replay'

const base: Omit<SavedRideDetail, 'samples'> = {
  id: 'a', startedAtMs: 0, mode: 'ble', status: 'finished', routeId: 'sky', routeVersion: 1, lengthM: 5000, laps: 1, speedModel: 3, rivalW: 80,
  timeS: 0, distanceM: 0, averageW: 80, maxW: 80, averageHeartRateBpm: null, maxHeartRateBpm: null, results: null,
  rivals: [{ id: 'cpu1', name: 'CPU クライマー', color: '#d8432b' }],
}
const at = (elapsedS: number, over: Partial<RideSample> = {}): RideSample => ({
  elapsedS, timeS: elapsedS, distanceM: elapsedS * 6, speedKph: 21.6, powerW: 80, heartRateBpm: 120, cadenceRpm: 75, x: 0, others: [[elapsedS * 7, 1]], ...over,
})
const replay = (samples: RideSample[]) => createReplay({ ...base, samples })

test('記録と記録の間は、位置をなめらかにつなぐ', () => {
  const r = replay([at(0), at(1), at(2)])
  expect(r.durationS).toBe(2)
  const m = r.at(1.5)
  expect(m.ride.distanceM).toBeCloseTo(9)
  expect(m.ride.rideTimeS).toBeCloseTo(1.5)
  expect(m.riders.find((x) => x.id === 'cpu1')).toMatchObject({ s: 10.5, x: 1 })
})
test('範囲の外では、始まりと終わりで止まる', () => {
  const r = replay([at(0), at(1), at(2)])
  expect(r.at(-5).ride.distanceM).toBe(0)
  expect(r.at(99).ride.distanceM).toBe(12)
})
test('測れなかった区間の値は補わない', () => {
  const r = replay([at(0), at(1, { powerW: null, heartRateBpm: null }), at(2, { powerW: 90 })])
  expect(r.at(1.4)).toMatchObject({ powerW: null, heartRateBpm: null })
  expect(r.at(0.9).powerW).toBe(80)
  expect(r.at(2).powerW).toBe(90)
})
test('1 人の走行では、順位を出さない', () => {
  const r = createReplay({ ...base, rivals: [], samples: [at(0, { others: [] }), at(1, { others: [] })] })
  expect(r.at(0.5).standings).toEqual([])
  expect(r.at(0.5).riders).toHaveLength(1)
})
test('順位とタイム差は、走っていたときの表示と合う', () => {
  const race = createRace(5, 80, 65)
  let me = reduceRide(initialRide, 'start')
  const input = { dtS: 1 / 20, powerW: 80, grade: () => 0 }
  const samples: RideSample[] = []
  const live = new Map<number, ReturnType<typeof standings>>()
  for (let i = 0; i <= 120 * 20; i++) {
    if (i % 20 === 0) {
      samples.push(at(i / 20, { timeS: me.rideTimeS, distanceM: me.distanceM, x: race.x, others: race.rivals.map((c) => [c.ride.distanceM, c.x]) }))
      live.set(i / 20, standings(race, me))
    }
    me = stepRide(me, { ...input, grade: 0, routeLengthM: 5000, riderKg: 65, air: 1 - race.draft })
    stepRace(race, me, { ...input, lengthM: 5000 })
  }
  const rivals = race.rivals.map(({ id, name, color }) => ({ id, name, color }))
  const r = createReplay({ ...base, rivals, samples })
  for (const t of [30, 60, 90, 120]) {
    const [was, now] = [live.get(t)!, r.at(t).standings]
    expect(now.map((s) => s.id)).toEqual(was.map((s) => s.id))
    now.forEach((s, i) => expect(s.gapS).toBeCloseTo(was[i]!.gapS, 0))
  }
})
