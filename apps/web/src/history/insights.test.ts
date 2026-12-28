import { expect, test } from 'vitest'
import { bestCurve, comparisonsOf, newBests, type Insight, type Steady } from './insights'

const DAY = 86_400_000
const steady = (over: Partial<Steady> = {}): Steady => ({
  state: 'ok', powerW: 90, heartRateBpm: 150, wattsPerBeat: 0.6, seconds: 600, coverage: 1,
  drift: { firstBpm: 148, secondBpm: 154, firstW: 90, secondW: 90 }, ...over,
})
const ride = (id: string, day: number, over: Partial<Insight> = {}): Insight => ({
  id, startedAtMs: day * DAY, mode: 'ble', curve: [{ durationS: 5, watts: 140, fromS: 10 }], steady: steady(), recovery: null, ...over,
})
const five = (watts: number) => ({ curve: [{ durationS: 5, watts, fromS: 0 }] })

test('最高は長さごとに選び、模擬の走行は実機に混ぜない', () => {
  const all = [ride('a', 1, five(150)), ride('b', 2, five(170)), ride('m', 3, { mode: 'mock', ...five(900) })]
  expect(bestCurve(all, 'ble')).toEqual([{ durationS: 5, watts: 170, rideId: 'b', startedAtMs: 2 * DAY }])
})
test('最近の最高は、期間の中の走行だけから選ぶ', () => {
  const all = [ride('old', 1, five(200)), ride('new', 90, five(150))]
  expect(bestCurve(all, 'ble', 40 * DAY)[0]).toMatchObject({ watts: 150, rideId: 'new' })
  expect(bestCurve(all, 'ble', 95 * DAY)).toEqual([])
})
test('自己ベストの更新は、比べる走行がある長さだけ知らせる', () => {
  const minute = { durationS: 60, watts: 100, fromS: 0 }
  const now = ride('now', 5, { curve: [{ durationS: 5, watts: 150, fromS: 0 }, minute] })
  expect(newBests([now], 'now')).toEqual([])
  expect(newBests([now, ride('a', 1, five(140))], 'now').map((c) => c.durationS)).toEqual([5])
  expect(newBests([now, ride('a', 1, five(150))], 'now')).toEqual([])
  expect(newBests([now, ride('m', 1, { mode: 'mock', ...five(1) })], 'now')).toEqual([])
  expect(newBests([], 'now')).toEqual([])
})

const of = (all: Insight[], id: string, key: string) => comparisonsOf(all, id).find((c) => c.key === key)!

test('パワーと時間が近い走行だけを、古い順に並べて比べる', () => {
  const all = [
    ride('now', 9, { steady: steady({ heartRateBpm: 145 }) }),
    ride('near', 5, { steady: steady({ powerW: 95 }) }),
    ride('strong', 4, { steady: steady({ powerW: 120 }) }),
    ride('long', 3, { steady: steady({ seconds: 2400 }) }),
    ride('doubt', 2, { steady: steady({ state: 'check' }) }),
    ride('mock', 1, { mode: 'mock' }),
  ]
  const c = of(all, 'now', 'heartRate')
  expect(c.points.map((p) => p.id)).toEqual(['near', 'now'])
  expect(c.value).toBe(145)
  expect(c.change).toEqual({ by: -5, better: true, sinceMs: 5 * DAY })
})
test('比べるのは、その走行より前の、いちばん近い走行', () => {
  const all = [ride('later', 9), ride('now', 5, { steady: steady({ wattsPerBeat: 0.62 }) }), ride('before', 2)]
  const c = of(all, 'now', 'wattsPerBeat')
  expect(c.points.map((p) => p.id)).toEqual(['before', 'now', 'later'])
  expect(c.change).toMatchObject({ better: true, sinceMs: 2 * DAY })
  expect(c.change!.by).toBeCloseTo(0.02)
  expect(of(all, 'before', 'wattsPerBeat').change).toBeNull()
})
test('心拍が疑わしい走行は、値は出しても比べない', () => {
  const all = [ride('now', 5, { steady: steady({ state: 'check' }) }), ride('a', 1)]
  expect(of(all, 'now', 'heartRate')).toMatchObject({ value: 150, points: [], change: null })
})
test('測れなかった走行には値がない', () => {
  const all = [ride('now', 5, { steady: { state: 'short' } }), ride('a', 1)]
  for (const c of comparisonsOf(all, 'now')) expect(c).toMatchObject({ value: null, points: [], change: null })
})
test('後半の上がり方は、前後の差で比べ、小さいほうをよいとする', () => {
  const drift = (second: number) => ({ steady: steady({ drift: { firstBpm: 150, secondBpm: second, firstW: 90, secondW: 90 } }) })
  const all = [ride('now', 5, drift(156)), ride('a', 1, drift(165)), ride('none', 2, { steady: steady({ drift: null }) })]
  expect(of(all, 'now', 'drift')).toMatchObject({ value: 6, change: { by: -9, better: true, sinceMs: DAY } })
})
test('ゴール後の下がり方は、足を止めていて、ゴールの心拍が近い走行とだけ比べる', () => {
  const after = (fromBpm: number, dropBpm: number, pedaling = false) => ({ recovery: { fromBpm, toBpm: fromBpm - dropBpm, dropBpm, pedaling } })
  const all = [
    ride('now', 9, after(170, 20)), ride('near', 4, after(165, 15)), ride('easy', 3, after(130, 30)), ride('moving', 2, after(170, 5, true)),
  ]
  const c = of(all, 'now', 'recovery')
  expect(c.points.map((p) => p.id)).toEqual(['near', 'now'])
  expect(c.change).toMatchObject({ by: 5, better: true })
  expect(of(all, 'moving', 'recovery')).toMatchObject({ value: 5, points: [], change: null })
})
