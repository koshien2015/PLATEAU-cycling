import { expect, test } from 'vitest'
import type { SavedRideDetail } from './api'
import type { RideSample } from './recorder'
import { lanesOf, linePath, timeTicks } from './series'

const at = (elapsedS: number, over: Partial<RideSample> = {}): RideSample => ({
  elapsedS, timeS: elapsedS, distanceM: elapsedS * 6, speedKph: 20, powerW: 80, heartRateBpm: 120, cadenceRpm: 70, x: 0, others: [], ...over,
})
const saved = (samples: RideSample[]) => ({ samples, rivals: [{}, {}] }) as SavedRideDetail
const lane = (samples: RideSample[], key: string) => lanesOf(saved(samples), null).find((l) => l.key === key)

test('平均と最高は、測れた値だけから求める', () => {
  const l = lane([at(0, { powerW: 100 }), at(1, { powerW: null }), at(2, { powerW: 50 })], 'power')!
  expect(l.values).toEqual([100, null, 50])
  expect([l.average, l.highest]).toEqual([75, 100])
})
test('一度も測れなかった値は出さない', () => {
  expect(lane([at(0, { heartRateBpm: null }), at(1, { heartRateBpm: null })], 'heartRate')).toBeUndefined()
})
test('順位は、その時点で前にいる人数から求める。1 人の走行にはない', () => {
  const samples = [at(1, { others: [[10, 0], [20, 0]] }), at(5, { others: [[10, 0], [40, 0]] }), at(9, { others: [[10, 0], [50, 0]] })]
  expect(lane(samples, 'rank')!.values).toEqual([3, 2, 1])
  expect(lanesOf({ samples: [at(0)], rivals: [] } as unknown as SavedRideDetail, null).some((l) => l.key === 'rank')).toBe(false)
})
test('値の幅が狭くても、わずかな揺れを大きく見せない', () => {
  const l = lane([at(0, { heartRateBpm: 120 }), at(1, { heartRateBpm: 121 })], 'heartRate')!
  expect(l.high - l.low).toBeGreaterThanOrEqual(20)
})
test('測れなかったところで線を切る', () => {
  expect(linePath([0, 1, 2, 3], [0, 10, null, 10], { endS: 3, low: 0, high: 10, height: 100 })).toBe('M0,100L333.3,0M1000,0')
})
test('時刻の目盛りは、多すぎず切りのよい間隔にする', () => {
  expect(timeTicks(817)).toEqual([0, 120, 240, 360, 480, 600, 720])
  expect(timeTicks(50)).toEqual([0, 10, 20, 30, 40, 50])
  expect(timeTicks(3600).length).toBeLessThanOrEqual(9)
  expect(timeTicks(0)).toEqual([0])
})
