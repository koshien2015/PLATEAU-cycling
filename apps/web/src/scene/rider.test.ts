import { expect, test } from 'vitest'
import { PART, riderMesh } from './rider'

const mesh = riderMesh('#d8432b')

test('自転車と人の大きさが実物に近く、地面より下に出ない', () => {
  const still = mesh.vertices.filter((v) => v.part === PART.body || v.part === PART.wheel)
  const range = (i: number) => [Math.min(...still.map((v) => v.at[i]!)), Math.max(...still.map((v) => v.at[i]!))] as const
  const [back, front] = range(1)
  expect(front - back).toBeGreaterThan(1.5)
  expect(front - back).toBeLessThan(1.9)
  const [low, high] = range(2)
  expect(low).toBeGreaterThanOrEqual(-0.01)
  expect(high).toBeGreaterThan(1.4)
  expect(high).toBeLessThan(1.8)
  expect(Math.max(...still.map((v) => Math.abs(v.at[0]!)))).toBeLessThan(0.4)
})
test('左右の太もも・すね・クランクがあり、三角形の数は軽く収まる', () => {
  for (const part of [PART.thigh, PART.shin, PART.crank]) {
    const sides = new Set(mesh.vertices.filter((v) => v.part === part).map((v) => Math.sign(v.side)))
    expect(sides).toEqual(new Set([-1, 1]))
  }
  expect(mesh.vertices.length % 3).toBe(0)
  expect(mesh.vertices.length / 3).toBeLessThan(1500)
  expect(mesh.vertices.every((v) => [...v.at, ...v.color].every(Number.isFinite))).toBe(true)
})
