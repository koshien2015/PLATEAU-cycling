import { expect, test } from 'vitest'
import type { Route } from '../route/route'
import type { RaceResult } from '../ride/race'
import { climbsOf, createAnnouncer, resultMessage, type Moment } from './events'

const LENGTH = 5000
const climbs = [{ from: 1000, to: 1900, grade: 0.03 }]
const at = (over: Partial<Moment>): Moment => ({ timeS: 0, distanceM: 0, rank: 4, riders: 6, passed: null, ...over })
const run = (moments: Partial<Moment>[], laps = 1) => {
  const next = createAnnouncer({ lapM: LENGTH, laps, climbs })
  return moments.map((m) => next(at(m))?.title ?? null)
}

test('順位が上がったら知らせ、下がったときは何も言わない', () => {
  expect(run([{ rank: 4 }, { timeS: 40, rank: 3, passed: 'CPU 逃げ屋' }, { timeS: 60, rank: 5 }])).toEqual([null, '3位に浮上！', null])
})
test('先頭に立ったら特別な言葉にする', () => {
  expect(run([{ rank: 2 }, { timeS: 40, rank: 1 }])[1]).toBe('先頭に立った！')
})
test('スタート直後と、細かい入れ替わりでは騒がない', () => {
  expect(run([{ rank: 6 }, { timeS: 5, rank: 3 }])).toEqual([null, null])
  expect(run([{ rank: 4 }, { timeS: 40, rank: 3 }, { timeS: 41, rank: 4 }, { timeS: 43, rank: 3 }])).toEqual([null, '3位に浮上！', null, null])
})
test('上りの始まり、周回、残り 1km と 500m を 1 回ずつ知らせる', () => {
  const titles = run([{ distanceM: 990 }, { distanceM: 1001 }, { distanceM: 1050 }, { distanceM: 4990 }, { distanceM: 5003 }, { distanceM: 6001 }, { distanceM: 9005 }, { distanceM: 9010 }, { distanceM: 9501 }], 2)
  expect(titles).toEqual([null, '上り 900m', null, null, '2 / 2 周目', '上り 900m', '残り 1km', null, 'ラストスパート！'])
})
test('起伏から、長い上りだけを取り出す', () => {
  const points = Array.from({ length: 401 }, (_, i) => {
    const s = i * 5
    const h = s < 500 ? 0 : s < 1000 ? (s - 500) * 0.04 : s < 1500 ? 20 - (s - 1000) * 0.04 : s < 1550 ? (s - 1500) * 0.03 : s < 1600 ? 1.5 - (s - 1550) * 0.03 : 0
    return { lon: 140, lat: 36 + s / 111195, h, s }
  })
  const found = climbsOf({ kind: 'sky', points, lengthM: 2000 } as unknown as Route)
  expect(found).toHaveLength(1)
  expect(found[0]!.from).toBeGreaterThan(480)
  expect(found[0]!.to).toBeLessThan(1020)
  expect(found[0]!.grade).toBeCloseTo(0.04, 2)
})

test('結果の一言は、勝てば差を、負ければ次の順位までの差を伝える', () => {
  const list = (order: [string, number][]): RaceResult[] =>
    order.map(([id, timeS], i) => ({ rank: i + 1, id, name: `CPU ${id}`, color: '#000000', timeS, averageW: 80 }))
  expect(resultMessage(list([['me', 600], ['a', 604.24]]))).toBe('4.2 秒差で優勝！')
  expect(resultMessage(list([['a', 590], ['b', 597.5], ['me', 600]]))).toBe('あと 2.5 秒で 2 位でした')
})
