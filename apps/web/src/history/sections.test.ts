import { expect, test } from 'vitest'
import { bestsOf, newRecords, type SectionRide } from './sections'

const ride = (id: string, day: number, ...laps: (number | null)[][]): SectionRide => ({ id, startedAtMs: day, laps })
const OLD = ride('old', 1, [100, 200], [98, 205])
const NOW = ride('now', 2, [97.5, null], [99, 201])

test('区間ごとに、全走行と全部の周でいちばん速いものを選ぶ', () => {
  expect(bestsOf([NOW, OLD], 2)).toEqual([
    { timeS: 97.5, rideId: 'now', startedAtMs: 2, lap: 0 }, { timeS: 200, rideId: 'old', startedAtMs: 1, lap: 0 },
  ])
  expect(bestsOf([ride('a', 1, [null, 5])], 2)[0]).toBeNull()
  expect(bestsOf([], 2)).toEqual([null, null])
})
test('更新は、それより前の走行と比べる', () => {
  expect(newRecords([NOW, OLD], 'now', 2)).toEqual([{ index: 0, byS: 0.5 }])
  expect(newRecords([ride('later', 3, [90, 190]), NOW, OLD], 'now', 2)).toEqual([{ index: 0, byS: 0.5 }])
})
test('比べる走行がないときと、差が 0.1 秒に満たないときは、更新としない', () => {
  expect(newRecords([NOW], 'now', 2)).toEqual([])
  expect(newRecords([ride('now', 2, [97.96, 201]), OLD], 'now', 2)).toEqual([])
  expect(newRecords([OLD], 'now', 2)).toEqual([])
})
