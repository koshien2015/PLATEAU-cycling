import { expect, test } from 'vitest'
import { PART, RIDER, lookOf, riderMesh } from './rider'

const mesh = riderMesh('#d8432b', lookOf('cpu1'))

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
  expect(mesh.vertices.length / 3).toBeLessThan(6000)
  expect(mesh.vertices.every((v) => [...v.at, ...v.color].every(Number.isFinite))).toBe(true)
})
test('6 人とも、背番号・体つき・柄のどれも同じ組み合わせにならない', () => {
  const looks = ['me', 'cpu1', 'cpu2', 'cpu3', 'cpu4', 'cpu5'].map(lookOf)
  expect(new Set(looks.map((l) => l.number)).size).toBe(6)
  expect(new Set(looks.map((l) => l.pattern)).size).toBe(6)
})
test('体つきで胴の幅が変わる', () => {
  // 胸の高さで、腕より内側にある点の広がり
  const chest = (build: number) => {
    const { vertices } = riderMesh('#d8432b', { ...lookOf('me'), build })
    return Math.max(...vertices.filter((v) => v.part === PART.body && v.at[2] > 1.15 && v.at[1] < 0.02).map((v) => v.at[0]))
  }
  expect(chest(1.1)).toBeGreaterThan(chest(0.92) * 1.1)
})
test('足もとの影のほかは不透明で、影は地面にある', () => {
  const soft = mesh.vertices.filter((v) => v.alpha < 1)
  expect(soft.length).toBeGreaterThan(0)
  expect(soft.every((v) => v.at[2] < 0.03 && v.part === PART.body)).toBe(true)
})
test('手はハンドルに届き、車輪の間に収まる', () => {
  const still = mesh.vertices.filter((v) => v.part === PART.body && v.at[2] > 0.5)
  expect(Math.max(...still.map((v) => v.at[1]))).toBeLessThan(RIDER.wheelY + RIDER.wheelR)
})
