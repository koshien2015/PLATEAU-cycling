import type { Page } from '@playwright/test'
import { expect, test, type Gateway } from './fixtures'

const id = (page: Page, name: string) => page.getByTestId(name)
const num = async (page: Page, name: string) => Number.parseFloat((await id(page, name).textContent()) ?? '')

async function startRide(page: Page, gateway: Gateway) {
  await page.goto(gateway.url)
  await expect(id(page, 'start')).toBeEnabled()
  await id(page, 'start').click()
}
const moved = (page: Page, from: number) =>
  expect(async () => expect(await num(page, 'distance')).toBeGreaterThan(from)).toPass({ timeout: 20_000 })

test('mock で開始・停止・再開・一時停止・終了ができる', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await expect(id(page, 'mock-label')).toHaveText('MOCK（実機ではありません）')
  await expect(id(page, 'power')).toContainText('80')
  await expect(id(page, 'heart-rate')).toContainText('112')
  await moved(page, 0)

  await gateway.mock(page, { powerW: 0 })
  await expect(id(page, 'speed')).toHaveText(/^0\.0/, { timeout: 20_000 })
  const stopped = await num(page, 'distance')
  await gateway.mock(page, { powerW: 80 })
  await moved(page, stopped)

  await id(page, 'pause').click()
  const paused = await id(page, 'distance').textContent()
  await page.waitForTimeout(2000)
  await expect(id(page, 'distance')).toHaveText(paused!)
  await id(page, 'resume').click()
  await moved(page, Number.parseFloat(paused!))

  await id(page, 'end').click()
  await expect(id(page, 'result')).toContainText('終了')
  await expect(id(page, 'result')).toContainText(/\d\.\d\d\s*km/)
  await expect(id(page, 'result')).toContainText(/\d+:\d\d/)
})

test('接続後は URL から接続コードが消える', async ({ page, gateway }) => {
  await page.goto(gateway.url)
  await expect(id(page, 'start')).toBeEnabled()
  expect(new URL(page.url()).search).toBe('?route=sample')
})

test('センサーが途絶すると止まり、戻ると走り出す', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await moved(page, 0)
  await gateway.mock(page, { dropout: true })
  await expect(id(page, 'link-status')).toContainText('センサー更新なし')
  await expect(id(page, 'power')).toContainText('—')
  await expect(id(page, 'speed')).toHaveText(/^0\.0/, { timeout: 20_000 })
  const stopped = await num(page, 'distance')
  await gateway.mock(page, { dropout: false })
  await moved(page, stopped)
})

test('心拍がなくても走れる', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await gateway.mock(page, { heartRateBpm: null })
  await expect(id(page, 'heart-rate')).toContainText('—')
  await moved(page, await num(page, 'distance'))
})

test('地図の取得に失敗したら開始できず、再試行で回復する', async ({ page, gateway, map }) => {
  map.fail = true
  await page.goto(gateway.url)
  await expect(id(page, 'map-status')).toContainText('読み込めませんでした')
  await expect(id(page, 'start')).toBeDisabled()
  map.fail = false
  await page.getByRole('button', { name: '地図を再読み込み' }).click()
  await expect(id(page, 'start')).toBeEnabled()
})

test('gateway を再起動しても、新しいコードを入れれば続きから走れる', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await moved(page, 0)
  await gateway.stop()
  await expect(id(page, 'link-status')).toContainText('PC との接続が切れました')
  await gateway.start()
  const input = page.getByLabel('接続コード')
  await expect(input).toBeVisible()
  const before = await num(page, 'distance')
  expect(before).toBeGreaterThan(0)

  await input.fill('WRONG234')
  await page.getByRole('button', { name: '接続', exact: true }).click()
  await expect(page.getByText('接続コードが違います')).toBeVisible()
  await input.fill(gateway.code.toLowerCase())
  await page.getByRole('button', { name: '接続', exact: true }).click()
  await expect(id(page, 'resume')).toBeEnabled()
  expect(await num(page, 'distance')).toBe(before)
  await id(page, 'resume').click()
  await moved(page, before)
})

test('画面を離れると一時停止し、戻っても距離が飛ばない', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await moved(page, 0)
  const setVisibility = (state: string) =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { value: s, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  await setVisibility('hidden')
  const before = await id(page, 'distance').textContent()
  await page.waitForTimeout(2000)
  await setVisibility('visible')
  await expect(id(page, 'resume')).toBeVisible()
  await expect(id(page, 'distance')).toHaveText(before!)
})

test('操作できるものはすべて 44px 以上', async ({ page, gateway }) => {
  const check = async () => {
    for (const el of await page.locator('button:visible, select:visible, input:visible').all()) {
      const box = (await el.boundingBox())!
      const label = await el.evaluate((e) => e.outerHTML.slice(0, 80))
      expect(Math.min(box.width, box.height), label).toBeGreaterThanOrEqual(44)
    }
  }
  await page.goto(gateway.url)
  await expect(id(page, 'start')).toBeEnabled()
  await check()
  await id(page, 'start').click()
  await expect(id(page, 'pause')).toBeVisible()
  await check()
})

test('出典を常に表示する', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await expect(page.getByText('国土交通省 Project PLATEAU')).toBeVisible()
  await expect(page.getByText('R3JHs 778')).toBeVisible()
})

test('ゴールまで走る', async ({ page, gateway }) => {
  test.setTimeout(260_000)
  await startRide(page, gateway)
  await gateway.mock(page, { powerW: 400 })
  await expect(id(page, 'result')).toContainText('ゴール', { timeout: 230_000 })
  await expect(id(page, 'result')).toContainText('1.19')
})
