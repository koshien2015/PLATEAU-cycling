import { expect, test } from './fixtures'

test('確認ページで、部品ごとの描画の重さを測れる', async ({ page, gateway }) => {
  await page.goto(`${gateway.origin}/feasibility.html?route=sample&probeMs=150`)
  await expect(page.locator('#info')).toContainText('準備完了')
  await page.getByRole('button', { name: '重さを測る' }).click()
  const result = page.locator('#probe')
  await expect(result).toContainText('測定が終わりました', { timeout: 45_000 })
  for (const name of ['そのまま', '窓なし', '路面なし', '対数深度なし', '解像度 半分', 'そのまま（最後）']) {
    await expect(result).toContainText(new RegExp(`${name}\\s+\\d+ fps\\s+CPU \\d+\\.\\d ms`))
  }
  await expect(page.locator('#info')).toContainText('描画の中断: 0 回')
})
