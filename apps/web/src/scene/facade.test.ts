import { expect, test } from 'vitest'
import { WALL_COLORS, wallColor } from './facade'
import { buildingsUrl } from './sources'

test('同じ建物は、いつも同じ外壁色になる', () => {
  expect(wallColor('bldg_a1')).toBe(wallColor('bldg_a1'))
  expect(WALL_COLORS).toContain(wallColor('bldg_a1'))
})
test('外壁色は 1 色に偏らない', () => {
  const count = new Map<string, number>()
  for (let i = 0; i < 1000; i++) {
    const c = wallColor(`bldg_${i.toString(16)}-4f2a`)
    count.set(c, (count.get(c) ?? 0) + 1)
  }
  expect(count.size).toBe(WALL_COLORS.length)
  expect(Math.max(...count.values())).toBeLessThan((1000 / WALL_COLORS.length) * 1.6)
})
test('ID が分からない建物にも色が付く', () => {
  expect(WALL_COLORS).toContain(wallColor(undefined))
})
test('PLATEAU の建物は画像なしのデータを使い、架空の建物は手元のファイルを使う', () => {
  expect(buildingsUrl('00000-bldg-lod2-texture-2025')).toBe(
    'https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/00000-bldg-lod2-notexture-2025/tileset.json',
  )
  expect(buildingsUrl('/sample-buildings/tileset.json')).toBe('/sample-buildings/tileset.json')
})
