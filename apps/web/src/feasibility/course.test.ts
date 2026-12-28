import { expect, test } from 'vitest'
import { CourseRecorder } from './course'

test('100m ごとに、平均 FPS・いちばん長いコマ・CPU の平均をまとめる', () => {
  const r = new CourseRecorder(250)
  for (let i = 0; i < 50; i++) r.add(i, 20, 4)
  r.add(150, 100, 10)
  r.add(150, 20, 2)
  expect(r.rows()).toEqual([
    { fromM: 0, toM: 100, fps: 50, longestMs: 20, cpuMs: 4 },
    { fromM: 100, toM: 200, fps: 1000 / 60, longestMs: 100, cpuMs: 6 },
  ])
})
test('終点の半端な区間は、終点までとする', () => {
  const r = new CourseRecorder(250)
  r.add(249, 10, 1)
  r.add(250, 10, 1)
  expect(r.rows()).toEqual([{ fromM: 200, toM: 250, fps: 100, longestMs: 10, cpuMs: 1 }])
})
