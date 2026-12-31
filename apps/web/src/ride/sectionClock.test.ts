import { expect, test } from 'vitest'
import { startSections, stepSections, type SectionClock } from './sectionClock'

const CUTS = [300, 600]
const at = (timeS: number, distanceM: number, lost = false) => ({ timeS, distanceM, lost })
const run = (...moments: ReturnType<typeof at>[]) => {
  let clock: SectionClock = startSections()
  const passed = moments.map((m) => {
    const next = stepSections(clock, CUTS, 2, m)
    clock = next.clock
    return next.passed
  })
  return { clock, passed: passed.flat() }
}

test('区切りを通った時刻を、前後の間をとって求める', () => {
  const { clock, passed } = run(at(0, 0), at(49, 294), at(51, 306))
  expect(passed).toEqual([{ index: 0, lap: 0, timeS: 50 }])
  expect(clock).toMatchObject({ index: 1, lap: 0, fromS: 50, done: [50] })
})
test('周が変わると、最初の区間から数え直す', () => {
  const { clock, passed } = run(at(0, 0), at(50, 300), at(100, 600), at(110, 660))
  expect(passed.map((p) => p.timeS)).toEqual([50, 50])
  expect(clock).toMatchObject({ index: 0, lap: 1, done: [] })
})
test('最後の周のゴールまで数え、その先は動かない', () => {
  const { clock, passed } = run(at(0, 0), at(50, 300), at(100, 600), at(150, 900), at(200, 1200), at(200, 1200))
  expect(passed.map((p) => [p.lap, p.index])).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]])
  expect(clock.done).toEqual([50, 50])
})
test('途絶のあった区間はタイムを出さず、次の区間は出す', () => {
  const { passed } = run(at(0, 0), at(20, 120), at(20, 130, true), at(50, 300), at(100, 600))
  expect(passed.map((p) => p.timeS)).toEqual([null, 50])
})
