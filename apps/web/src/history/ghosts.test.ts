import { expect, test } from 'vitest'
import type { SavedRide, SavedRideDetail } from './api'
import { bestOf, candidatesFor, lineupOf, olderFor, trackOf } from './ghosts'

const DAY = 86_400_000
const START = new Date(2026, 11, 1, 19, 0).getTime()
const ride = (n: number, timeS: number, over: Partial<SavedRide> = {}): SavedRide => ({
  id: `r${n}`, startedAtMs: START + n * DAY, mode: 'ble', status: 'finished', routeId: 'sky', routeVersion: 2, lengthM: 5000, laps: 1,
  speedModel: 3, rivalW: 80, rivals: [], timeS, distanceM: 5000, averageW: 80, maxW: 90, averageHeartRateBpm: null, maxHeartRateBpm: null,
  results: null, ...over,
})
const now = { routeId: 'sky', routeVersion: 2, laps: 1, mode: 'ble' as const, speedModel: 3 }

test('候補は、同じ条件で完走した走行だけ', () => {
  const rides = [
    ride(1, 800),
    ride(2, 700, { status: 'ended' }), ride(3, 700, { status: 'interrupted' }), ride(4, 700, { mode: 'mock' }),
    ride(5, 700, { routeId: 'street' }), ride(6, 700, { routeVersion: 1 }), ride(7, 700, { laps: 2 }), ride(8, 700, { speedModel: 2 }),
  ]
  expect(candidatesFor(rides, now).map((r) => r.id)).toEqual(['r1'])
})
test('計算式だけが古い走行は、計算し直す対象として分ける', () => {
  const rides = [
    ride(1, 800), ride(2, 700, { speedModel: 2 }), ride(3, 700, { speedModel: 4 }),
    ride(4, 700, { speedModel: 2, status: 'ended' }), ride(5, 700, { speedModel: 2, routeVersion: 1 }), ride(6, 700, { speedModel: 2, mode: 'mock' }),
  ]
  expect(olderFor(rides, now).map((r) => r.id)).toEqual(['r2'])
})
test('推定の走行は、速くても自己ベストや前回とは呼ばない', () => {
  const rerun = { t: [0, 1], s: [0, 1], rpm: [null, null] }
  const rides = [ride(1, 800), ride(2, 820), { ...ride(3, 700), rerun }]
  expect(bestOf(rides)?.id).toBe('r1')
  expect(lineupOf(rides, null).map((g) => g.name)).toEqual(['12/4（推定）', '自己ベスト', '前回の自分'])
  expect(bestOf([{ ...ride(3, 700), rerun }])).toBeUndefined()
  expect(lineupOf([{ ...ride(3, 700), rerun }], null).map((g) => g.name)).toEqual(['12/4（推定）'])
})
test('おまかせでは、実際に走った記録を先に入れ、空きがあれば推定を加える', () => {
  const rerun = { t: [0, 1], s: [0, 1], rpm: [null, null] }
  const real = Array.from({ length: 5 }, (_, i) => ride(i, 800 + i))
  const guess = { ...ride(9, 700), rerun }
  expect(lineupOf([...real, guess], null).map((g) => g.ride.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4'])
  expect(lineupOf([...real.slice(1), guess], null).map((g) => g.ride.id)).toEqual(['r9', 'r1', 'r2', 'r3', 'r4'])
  expect(lineupOf([...real, guess], ['r9']).map((g) => g.ride.id)).toEqual(['r9'])
})
test('候補が 5 体までなら全員、速い順に並べる', () => {
  const line = lineupOf([ride(1, 800), ride(2, 760), ride(3, 790)], null)
  expect(line.map((g) => g.ride.id)).toEqual(['r2', 'r3', 'r1'])
  expect(line.map((g) => g.id)).toEqual(['ghost1', 'ghost2', 'ghost3'])
  expect(new Set(line.map((g) => g.color)).size).toBe(3)
})
test('多いときは、自己ベストと前回を必ず含め、速い人から遅い人まで選ぶ', () => {
  const rides = Array.from({ length: 20 }, (_, i) => ride(i, 700 + ((i * 7) % 20) * 10))
  const line = lineupOf(rides, null)
  const times = line.map((g) => g.ride.timeS)
  expect(line).toHaveLength(5)
  expect(new Set(line.map((g) => g.ride.id)).size).toBe(5)
  expect(times[0]).toBe(700)
  expect(line.some((g) => g.ride.id === 'r19')).toBe(true)
  expect(times.at(-1)).toBe(890)
  expect(times.some((t) => t > 740 && t < 830)).toBe(true)
})
test('自己ベストと前回が同じ走行でも、重ならず 5 体になる', () => {
  const line = lineupOf(Array.from({ length: 9 }, (_, i) => ride(i, 900 - i * 10)), null)
  expect(line).toHaveLength(5)
  expect(line[0]).toMatchObject({ name: '自己ベスト', ride: { id: 'r8' } })
  expect(line.some((g) => g.name === '前回の自分')).toBe(false)
})
test('自己ベスト、前回、走行日で呼び分け、同じ日の走行には時刻を付ける', () => {
  const rides = [ride(1, 800), ride(2, 760), ride(3, 790), ride(4, 780, { startedAtMs: START + DAY + 3_600_000 }), ride(5, 795)]
  const names = Object.fromEntries(lineupOf(rides, null).map((g) => [g.ride.id, g.name]))
  expect(names).toEqual({ r1: '12/2 19:00', r2: '自己ベスト', r3: '12/4の自分', r4: '12/2 20:00', r5: '前回の自分' })
})
test('手で選んだら、その走行だけが走る', () => {
  const rides = [ride(1, 800), ride(2, 760), ride(3, 790)]
  expect(lineupOf(rides, ['r1']).map((g) => g.ride.id)).toEqual(['r1'])
  // 消した走行しか残っていなければ、おまかせに戻す
  expect(lineupOf(rides, ['gone'])).toHaveLength(3)
})
test('候補がなければ空', () => {
  expect(lineupOf([], null)).toEqual([])
})
test('記録から走りを取り出し、必ずゴールの地点とタイムで終わる', () => {
  const sample = (t: number, s: number) => ({ elapsedS: t, timeS: t, distanceM: s, speedKph: 20, powerW: 80, heartRateBpm: null, cadenceRpm: 72, x: 0, others: [] })
  const saved: SavedRideDetail = { ...ride(1, 2.5, { lengthM: 15 }), samples: [sample(0, 0), sample(1, 6), sample(2, 12)] }
  expect(trackOf(saved)).toEqual({ t: [0, 1, 2, 2.5], s: [0, 6, 12, 15], rpm: [72, 72, 72, 72] })
  expect(() => trackOf({ ...saved, samples: [] })).toThrow()
})
