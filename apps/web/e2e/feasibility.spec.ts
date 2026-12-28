import { expect, test } from './fixtures'

test.beforeEach(async ({ page, gateway }) => {
  await page.goto(`${gateway.origin}/feasibility.html?route=sample&probeMs=150&probeSpeed=400`)
  await expect(page.locator('#info')).toContainText('準備完了')
})

test('確認ページに、画面を作った日時が出る', async ({ page }) => {
  await expect(page.locator('#info')).toContainText(/画面の版: \d+\/\d+ \d+:\d{2}/)
})

test('確認ページで、部品ごとの描画の重さを測れる', async ({ page }) => {
  await page.getByRole('button', { name: '部品を測る' }).click()
  const result = page.locator('#probe')
  await expect(result).toContainText('測定が終わりました', { timeout: 45_000 })
  for (const name of ['そのまま', '窓なし', '路面なし', '木と街灯なし', '対数深度なし', '解像度 半分', '切り抜きなし', '地面なし', 'そのまま（最後）']) {
    await expect(result).toContainText(new RegExp(`${name}\\s+[1-9]\\d* fps\\s+CPU \\d+\\.\\d ms`))
  }
  await expect(page.locator('#info')).toContainText('描画の中断: 0 回')
})

test('確認ページで、コースを走りながら 100m ごとの速さを測れる', async ({ page }) => {
  await page.getByRole('button', { name: 'コースを測る' }).click()
  const result = page.locator('#probe')
  await expect(result).toContainText('測定が終わりました', { timeout: 30_000 })
  await expect(result).toContainText(/0–100m\s+\d+ fps\s+最長 \d+ ms\s+CPU \d+\.\d ms/)
  await expect(result).toContainText(/1100–1193m/)
  // 終わったら止まっている
  await expect(page.getByRole('button', { name: '前進' })).toBeVisible()
})
