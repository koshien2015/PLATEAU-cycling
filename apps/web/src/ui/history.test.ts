import { expect, test } from 'vitest'
import type { SavedRide } from '../history/api'
import type { Route } from '../route/route'
import { canReplay, outcome } from './History'

const ride = (over: Partial<SavedRide>): SavedRide => ({
  id: 'a', startedAtMs: 0, mode: 'ble', status: 'finished', routeId: 'sky', routeVersion: 1, lengthM: 5000, laps: 1, speedModel: 3, rivalW: 80,
  timeS: 700, distanceM: 5000, averageW: 88, maxW: 150, averageHeartRateBpm: null, maxHeartRateBpm: null, rivals: [], results: null, ...over,
})

test('レースは順位、1 人の走行は完走と示し、途中までの走行も分かるようにする', () => {
  const results = [{ id: 'cpu1', timeS: 690, averageW: 80 }, { id: 'me', timeS: 700, averageW: 88 }]
  expect(outcome(ride({ results }))).toBe('2 位 / 2 人')
  expect(outcome(ride({}))).toBe('完走')
  expect(outcome(ride({ status: 'ended' }))).toBe('途中で終了')
  expect(outcome(ride({ status: 'interrupted' }))).toBe('中断')
  expect(outcome(ride({ status: 'riding' }))).toBe('走行中')
})
test('コースがなくなったり、道が変わったりした走行は再生しない', () => {
  const route = (version: number) => ({ id: 'sky', version }) as Route
  expect(canReplay(ride({}), route(1))).toBe(true)
  expect(canReplay(ride({}), route(2))).toBe(false)
  expect(canReplay(ride({}), undefined)).toBe(false)
})
