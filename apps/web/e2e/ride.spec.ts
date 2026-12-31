import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { SPEED_MODEL_VERSION } from '../src/ride/ride'
import { loadRoute } from '../src/route/route'
import { expect, test, type Gateway } from './fixtures'

const SAMPLE_SKY = loadRoute(JSON.parse(readFileSync(join(import.meta.dirname, '../../../data/routes/sample-sky.geojson'), 'utf8')))

const id = (page: Page, name: string) => page.getByTestId(name)
const num = async (page: Page, name: string) => Number.parseFloat((await id(page, name).textContent()) ?? '')

async function startRide(page: Page, gateway: Gateway) {
  await page.goto(gateway.url)
  await expect(id(page, 'start')).toBeEnabled()
  await id(page, 'start').click()
}
const setVisibility = (page: Page, state: string) =>
  page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { value: s, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)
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

  // 走行中に誤って触れて終わらないよう、終了は一時停止の画面にだけある
  await expect(id(page, 'end')).toHaveCount(0)
  await id(page, 'pause').click()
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

test('始点の建物が表示されるまでは開始できない', async ({ page, gateway }) => {
  let release = () => {}
  const held = new Promise<void>((ok) => (release = ok))
  await page.route('**/sample-buildings/buildings.b3dm', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(gateway.url)
  await expect(id(page, 'link-status')).toHaveCount(0)
  await page.waitForTimeout(3000)
  await expect(id(page, 'map-status')).toContainText('地図を読み込んでいます')
  await expect(id(page, 'start')).toBeDisabled()
  release()
  await expect(id(page, 'start')).toBeEnabled()
})

test('建物の一部が取得できなくても、待ち続けずに開始できる', async ({ page, gateway }) => {
  await page.route('**/sample-buildings/buildings.b3dm', (route) => route.abort())
  await page.goto(gateway.url)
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
  await expect(page.getByText('接続しました。再開できます')).toBeVisible()
  expect(await num(page, 'distance')).toBe(before)
  await id(page, 'resume').click()
  await moved(page, before)
})

test('画面を離れると一時停止し、戻っても距離が飛ばない', async ({ page, gateway }) => {
  await startRide(page, gateway)
  await moved(page, 0)
  await setVisibility(page, 'hidden')
  const before = await id(page, 'distance').textContent()
  await page.waitForTimeout(2000)
  await setVisibility(page, 'visible')
  await expect(id(page, 'resume')).toBeVisible()
  await expect(id(page, 'distance')).toHaveText(before!)
})

test('スリープ中に通信が無言で切れ、gateway も再起動していたら、戻ったときにコードを求める', async ({ page, gateway }) => {
  // 切断の通知が届かない状態を作る。以後の新しい接続は通常どおり通す
  const silence: (() => void)[] = []
  await page.routeWebSocket(/\/ws\/telemetry$/, (ws) => {
    let silent = false
    silence.push(() => (silent = true))
    const server = ws.connectToServer()
    server.onMessage((m) => {
      if (!silent) ws.send(m)
    })
    server.onClose((code, reason) => {
      if (!silent) void ws.close({ code, reason })
    })
  })
  await startRide(page, gateway)
  await moved(page, 0)
  await setVisibility(page, 'hidden')
  silence.forEach((f) => f())
  await gateway.stop()
  await gateway.start()
  const before = await num(page, 'distance')
  await setVisibility(page, 'visible')
  const input = page.getByLabel('接続コード')
  await expect(input).toBeVisible({ timeout: 3000 })
  await input.fill(gateway.code)
  await page.getByRole('button', { name: '接続', exact: true }).click()
  await expect(id(page, 'resume')).toBeEnabled()
  await id(page, 'resume').click()
  await moved(page, before)
})

test('描画がエラーで止まったら、一時停止して知らせる', async ({ page, gateway }) => {
  await page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawElements
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      if ((window as unknown as { breakDraw?: boolean }).breakDraw) throw new Error('テスト用の描画エラー')
      return draw.apply(this, args)
    }
  })
  await startRide(page, gateway)
  await moved(page, 0)
  await page.evaluate(() => Object.assign(window, { breakDraw: true }))
  await expect(page.getByRole('alert')).toContainText('描画が中断しました')
  await expect(id(page, 'resume')).toHaveCount(0)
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
  await id(page, 'pause').click()
  await expect(id(page, 'resume')).toBeVisible()
  await check()
})

test('建物に窓のある外壁が描かれ、演出だと分かる', async ({ page, gateway }) => {
  await page.goto(gateway.url)
  await expect(page.getByText('窓と外壁の色、路面や白線、木と街灯は演出')).toBeVisible()
  await startRide(page, gateway)
  // 明るい壁と暗い窓の境目が、横 1 列に何度も現れる（窓がないと、木や街灯があっても 70 ほど）
  const edges = async () => {
    const png = (await page.screenshot()).toString('base64')
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
      const canvas = new OffscreenCanvas(image.width, image.height)
      const g = canvas.getContext('2d')!
      g.drawImage(image, 0, 0)
      let most = 0
      for (let y = 100; y < image.height / 2; y += 10) {
        const { data: px } = g.getImageData(0, y, image.width, 1)
        let n = 0
        for (let x = 4; x < image.width; x++) {
          const light = (i: number) => px[i * 4]! + px[i * 4 + 1]! + px[i * 4 + 2]!
          if (Math.abs(light(x) - light(x - 4)) > 120) n++
        }
        most = Math.max(most, n)
      }
      return most
    }, png)
  }
  await expect(async () => expect(await edges()).toBeGreaterThan(110)).toPass({ timeout: 20_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('足元にアスファルトの路面が描かれる', async ({ page, gateway }) => {
  await startRide(page, gateway)
  // 画面下寄り、中央線を避けた位置の色。地面の下地は緑がかった明るい灰色
  const color = async () => {
    const png = (await page.screenshot()).toString('base64')
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
      const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      g.drawImage(image, 0, 0)
      const { data: px } = g.getImageData(image.width * 0.42, image.height * 0.62, 20, 20)
      return Math.max(...[0, 1, 2].map((c) => px.filter((_, i) => i % 4 === c).reduce((a, b) => a + b, 0) / 400))
    }, png)
  }
  await expect(async () => {
    const level = await color()
    expect(level).toBeGreaterThan(60)
    expect(level).toBeLessThan(125)
  }).toPass({ timeout: 20_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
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

test.describe('CPU とのレース', () => {
  const open = async (page: Page, gateway: Gateway) => {
    await page.goto(gateway.url.replace('route=sample&', 'route=sample-sky&'))
    await expect(id(page, 'start')).toBeEnabled()
  }

  test('カウントダウンのあと 6 人で走り、ボタンは 44px 以上', async ({ page, gateway }) => {
    await open(page, gateway)
    await expect(page.getByText('コンピューターが動かす架空の選手')).toBeVisible()
    for (const el of await page.locator('button:visible, select:visible, input:visible').all()) {
      const box = (await el.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
    await id(page, 'start').click()
    await expect(id(page, 'countdown')).toBeVisible()
    await page.getByRole('button', { name: 'やめる' }).click()
    await expect(id(page, 'start')).toBeVisible()

    await id(page, 'start').click()
    await expect(id(page, 'race')).toContainText('/ 6 人')
    // 全員とのタイム差が出る
    for (const n of [1, 2, 3, 4, 5]) await expect(id(page, `gap-cpu${n}`)).toHaveText(/^(\d+\.\d|\d+:\d\d)$/)
    await moved(page, 0)
    await id(page, 'viewpoint').click()
    await expect(id(page, 'viewpoint')).toContainText('自分の目')
    await id(page, 'pause').click()
    const paused = await id(page, 'race').textContent()
    await page.waitForTimeout(1500)
    expect(await id(page, 'race').textContent()).toBe(paused)
  })

  test('ゴールすると順位表が出て変わらず、もう一度走れる', async ({ page, gateway }) => {
    test.setTimeout(150_000)
    await open(page, gateway)
    await gateway.mock(page, { powerW: 300 })
    await id(page, 'start').click()
    await expect(id(page, 'stretch')).toContainText('頂上まで', { timeout: 60_000 })
    await expect(id(page, 'stretch')).toContainText('ゴールまで', { timeout: 60_000 })
    await expect(id(page, 'result')).toContainText('ゴール', { timeout: 110_000 })
    await expect(id(page, 'results').locator('tr')).toHaveCount(6)
    await expect(id(page, 'saving')).toContainText('保存しました')
    const [saved] = await (await page.request.get(`${gateway.origin}/api/rides`)).json()
    expect(saved).toMatchObject({ status: 'finished', mode: 'mock' })
    expect(saved.results).toHaveLength(6)
    const detail = await (await page.request.get(`${gateway.origin}/api/rides/${saved.id}`)).json()
    expect(detail.samples.at(-1).others).toHaveLength(5)
    await expect(id(page, 'results')).toContainText('CPU クライマー')
    const results = await id(page, 'results').textContent()
    await page.waitForTimeout(1500)
    expect(await id(page, 'results').textContent()).toBe(results)
    // 次の相手の強さは今回の平均に合わせる
    await page.getByRole('button', { name: '最初に戻る' }).click()
    expect(Math.abs(Number(await id(page, 'rival').inputValue()) - 300)).toBeLessThan(30)
    await id(page, 'start').click()
    await expect(id(page, 'race')).toBeVisible()
  })
})

test.describe('過去の自分とのレース', () => {
  const open = async (page: Page, gateway: Gateway) => {
    await page.goto(gateway.url.replace('route=sample&', 'route=sample-sky&'))
    await expect(id(page, 'start')).toBeEnabled()
  }
  /** 一定の速さで走った記録を PC に入れる */
  const past = async (page: Page, gateway: Gateway, n: number, mps: number, status = 'finished', speedModel = SPEED_MODEL_VERSION) => {
    const { lengthM, version } = SAMPLE_SKY
    const timeS = lengthM / mps
    const samples = Array.from({ length: Math.ceil(timeS) }, (_, i) => ({
      elapsedS: i, timeS: i, distanceM: i * mps, speedKph: mps * 3.6, powerW: 80, heartRateBpm: 120, cadenceRpm: 75, x: 0, others: [],
    }))
    samples.push({ ...samples.at(-1)!, elapsedS: timeS, timeS, distanceM: lengthM })
    const res = await page.request.put(`${gateway.origin}/api/rides/${String(n).repeat(32)}`, {
      headers: { Origin: gateway.origin },
      data: {
        startedAtMs: Date.now() - n * 86_400_000, routeId: 'sample-sky', routeVersion: version, lengthM, laps: 1, speedModel, rivalW: null,
        rivals: [], first: 0, samples, end: { status, timeS, distanceM: lengthM, averageW: 80, results: null },
      },
    })
    expect(res.status()).toBe(204)
  }

  test('記録がなければ知らせ、あれば選んだ自分と走り、更新を知らせる', async ({ page, gateway }) => {
    test.setTimeout(250_000)
    await open(page, gateway)
    await id(page, 'style-ghost').click()
    await expect(id(page, 'no-ghosts')).toBeVisible()
    await expect(id(page, 'start')).toBeEnabled()

    await past(page, gateway, 1, 3)
    await past(page, gateway, 2, 4)
    await past(page, gateway, 3, 5, 'ended')
    await open(page, gateway)
    await id(page, 'style-ghost').click()
    const ghosts = id(page, 'lineup-ghost')
    await expect(ghosts).toHaveCount(2)
    await expect(ghosts.first()).toContainText('自己ベスト')
    await expect(ghosts.last()).toContainText('前回の自分')
    await expect(id(page, 'lineup').locator('li')).toHaveCount(5)
    await id(page, 'fill').click()
    await expect(id(page, 'lineup').locator('li')).toHaveCount(2)

    await id(page, 'pick-ghosts').click()
    await expect(id(page, 'ghost-choice')).toHaveCount(2)
    await id(page, 'ghost-choice').last().click()
    for (const el of await id(page, 'ghost-picker').locator('button').all()) {
      expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await id(page, 'ghost-done').click()
    await expect(ghosts).toHaveCount(1)

    await gateway.mock(page, { powerW: 300 })
    await id(page, 'start').click()
    await expect(id(page, 'race')).toContainText('/ 2 人')
    await expect(id(page, 'race')).toContainText('自己ベスト')
    await expect(id(page, 'gap-ghost1')).toHaveText(/^(\d+\.\d|\d+:\d\d)$/)
    // 途中でやめた走行も含めたベストを、区間ごとに示す
    await expect(id(page, 'section-1')).toHaveAttribute('data-state', 'now')
    await expect(id(page, 'section-1')).toContainText('ベスト 1:00.0')
    await expect(id(page, 'section-2')).toHaveText('S2▼1:00.0')
    await moved(page, 0)
    await id(page, 'pause').click()
    await id(page, 'show-ghosts').click()
    await id(page, 'show-ranks').click()
    await id(page, 'resume').click()
    await expect(id(page, 'race')).toHaveCount(0)

    await expect(id(page, 'section-1')).toHaveAttribute('data-state', 'best', { timeout: 90_000 })
    await expect(id(page, 'section-1')).toHaveText(/^S1▲−\d+\.\d$/)
    await expect(id(page, 'section-2')).toHaveAttribute('data-state', 'now')
    await expect(id(page, 'result')).toContainText('ゴール', { timeout: 110_000 })
    await expect(id(page, 'results').locator('tr')).toHaveCount(2)
    await expect(id(page, 'new-best')).toBeVisible()
    await expect(id(page, 'saving')).toContainText('保存しました')
    await expect(id(page, 'new-best')).toBeVisible()
    const [saved] = await (await page.request.get(`${gateway.origin}/api/rides`)).json()
    expect(saved).toMatchObject({ status: 'finished', rivalW: null, rivals: [{ id: 'ghost1', name: '自己ベスト' }] })

    await expect(id(page, 'power-best')).toContainText('5秒 300 W')
    await expect(id(page, 'section-best')).toHaveText(/^区間ベスト：S1 上り −\d+\.\d 秒・S2 下り −\d+\.\d 秒$/)

    // ゴールのあと 1 分の心拍は、途中で「振り返る」を押しても測り続けて、走行に加える
    await expect(id(page, 'recovery')).toContainText('足を止めて')
    await id(page, 'look-back').click()
    await expect(id(page, 'section-table').locator('tbody tr')).toHaveCount(2)
    await expect(id(page, 'section-table').locator('tbody tr').first()).toContainText('この走行')
    await expect(id(page, 'fitness-recovery')).toContainText('測っていません')
    await expect(id(page, 'recovery')).toContainText('足を止めて')
    await expect(id(page, 'fitness-recovery')).toContainText('112 → 112 bpm', { timeout: 80_000 })
    await expect(id(page, 'recovery')).toHaveCount(0)
    await id(page, 'review-close').click()
    await id(page, 'history').getByRole('button', { name: '閉じる' }).click()

    // 今の走行が、次からの候補に入る
    await id(page, 'pick-ghosts').click()
    await expect(id(page, 'ghost-choice')).toHaveCount(3)
  })

  test('古い計算式の走行は、今の坂と体重で計算し直した推定として走る', async ({ page, gateway }) => {
    await open(page, gateway) // 先に開いて接続を済ませる
    await past(page, gateway, 1, 9, 'finished', SPEED_MODEL_VERSION - 1)
    await open(page, gateway)
    await id(page, 'style-ghost').click()
    const ghost = id(page, 'lineup-ghost')
    await expect(ghost).toHaveCount(1)
    await expect(ghost).toContainText('（推定）')
    await expect(ghost).not.toContainText('自己ベスト')
    const seconds = async () => {
      const [, m, s] = /(\d+):(\d\d) ・/.exec((await ghost.textContent())!)!
      return Number(m) * 60 + Number(s)
    }
    await id(page, 'weight').fill('60')
    // 80W で時速 32km だった記録は、今の計算式ではもっと遅い
    await expect.poll(seconds).toBeGreaterThan((SAMPLE_SKY.lengthM / 9) * 1.1)
    const light = await seconds()
    await id(page, 'weight').fill('90')
    await expect.poll(seconds).toBeGreaterThan(light)

    await id(page, 'pick-ghosts').click()
    await expect(id(page, 'ghost-choice')).toContainText('推定')
    await page.getByRole('button', { name: '閉じる' }).click()
    await gateway.mock(page, { powerW: 100 })
    await id(page, 'start').click()
    await expect(id(page, 'race')).toContainText('（推定）')
    await moved(page, 0)
  })
})

test.describe('走行記録', () => {
  const rides = (page: Page) => id(page, 'history-ride')

  test('終了した走行が PC に残り、再読み込みしても見られて、消せる', async ({ page, gateway }) => {
    await startRide(page, gateway)
    await expect(async () => expect(await id(page, 'time').textContent()).toMatch(/0:1[2-9]/)).toPass({ timeout: 30_000 })
    await id(page, 'pause').click()
    await id(page, 'end').click()
    await expect(id(page, 'saving')).toContainText('保存しました')

    await page.goto(gateway.url)
    await id(page, 'open-history').click()
    await expect(rides(page)).toHaveCount(1)
    await expect(rides(page)).toContainText('途中で終了')
    await expect(rides(page)).toContainText('模擬')
    await expect(rides(page)).toContainText('80 W')
    await expect(rides(page)).toContainText('112 bpm')
    await page.getByRole('button', { name: '消す', exact: true }).click()
    await page.getByRole('button', { name: '本当に消す' }).click()
    await expect(rides(page)).toHaveCount(0)
  })

  test('走行中に gateway が再起動しても、抜けなく 1 つの記録に残る', async ({ page, gateway }) => {
    await startRide(page, gateway)
    await expect(async () => expect(await id(page, 'time').textContent()).toMatch(/0:1[2-9]/)).toPass({ timeout: 30_000 })
    await gateway.stop()
    await gateway.start()
    await page.getByLabel('接続コード').fill(gateway.code)
    await page.getByRole('button', { name: '接続', exact: true }).click()
    await id(page, 'resume').click()
    await expect(async () => expect(await id(page, 'time').textContent()).toMatch(/0:[23]\d/)).toPass({ timeout: 40_000 })
    await id(page, 'pause').click()
    await id(page, 'end').click()
    await expect(id(page, 'saving')).toContainText('保存しました', { timeout: 20_000 })

    const list = await (await page.request.get(`${gateway.origin}/api/rides`)).json()
    expect(list).toHaveLength(1)
    const { samples } = await (await page.request.get(`${gateway.origin}/api/rides/${list[0].id}`)).json()
    const gaps = samples.slice(1).map((s: { elapsedS: number }, i: number) => s.elapsedS - samples[i].elapsedS)
    expect(samples.length).toBeGreaterThan(20)
    expect(Math.max(...gaps)).toBeLessThan(1.6)
  })

  test('走行を見返せて、止める・位置を動かす・視点を変えることができる', async ({ page, gateway }) => {
    await page.goto(gateway.url)
    await expect(id(page, 'start')).toBeEnabled()
    // 走る時間を省くため、記録を直接入れる
    const rivals = [1, 2].map((n) => ({ id: `cpu${n}`, name: `CPU 相手${n}`, color: '#d8432b' }))
    const samples = Array.from({ length: 101 }, (_, i) => ({
      elapsedS: i, timeS: i, distanceM: i * 6, speedKph: 21.6, powerW: 80 + (i >= 50 ? 40 : 0), heartRateBpm: 120, cadenceRpm: 75, x: 0,
      others: [[i * 6 + 20, 1], [i * 5, -1]],
    }))
    const saved = await page.request.put(`${gateway.origin}/api/rides/${'a'.repeat(32)}`, {
      headers: { Origin: gateway.origin },
      data: {
        startedAtMs: Date.now(), routeId: 'sample', routeVersion: 1, lengthM: 1192, laps: 1, speedModel: 3, rivalW: 80, rivals,
        first: 0, samples, end: { status: 'ended', timeS: 100, distanceM: 600, averageW: 100, results: null },
      },
    })
    expect(saved.status()).toBe(204)

    await id(page, 'open-history').click()
    await page.getByRole('button', { name: '見る' }).click()
    await expect(id(page, 'replay')).toContainText('模擬センサー')
    await expect(id(page, 'rank')).toHaveText('2')

    // グラフを押すと、その場面に移る。値も再生位置に合わせて変わる
    await expect(id(page, 'value-power')).toContainText('80')
    const plot = (await id(page, 'plot').boundingBox())!
    await page.mouse.click(plot.x + plot.width * 0.8, plot.y + 20)
    await expect(id(page, 'value-power')).toContainText('120')
    await id(page, 'lane-rank').click()
    await expect(id(page, 'value-rank')).toContainText('2')

    await id(page, 'replay-display').selectOption('gauges')
    await expect(id(page, 'ride-chart')).toHaveCount(0)
    await id(page, 'replay-seek').fill('0')
    await moved(page, 0)
    await id(page, 'replay-play').click()
    const stopped = await num(page, 'distance')
    await page.waitForTimeout(1000)
    expect(await num(page, 'distance')).toBe(stopped)

    await id(page, 'replay-seek').fill('60')
    await expect(id(page, 'distance')).toContainText('0.36')
    await expect(id(page, 'power')).toContainText('120')
    // 前の人は 20m 先を時速 21.6km で走っている
    await expect(id(page, 'gap-cpu1')).toHaveText('3.3')
    for (const view of ['front', 'side', 'high', 'eye']) await id(page, 'replay-view').selectOption(view)
    await expect(page.getByRole('alert')).toHaveCount(0)
    for (const el of await page.locator('button:visible, select:visible, input:visible').all()) {
      const box = (await el.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
    await id(page, 'replay-close').click()
    await expect(id(page, 'history')).toBeVisible()
    await page.getByRole('button', { name: '閉じる' }).click()
    await expect(id(page, 'start')).toBeEnabled()
  })

  test('グラフと指標を見て、気になる場面のリプレイを開ける', async ({ page, gateway }) => {
    await page.goto(gateway.url)
    await expect(id(page, 'start')).toBeEnabled()
    const add = async (n: number, daysAgo: number, heartRateBpm: number, burstW: number) => {
      const samples = Array.from({ length: 600 }, (_, i) => ({
        elapsedS: i, timeS: i, distanceM: i, speedKph: 3.6, powerW: i >= 300 && i < 305 ? burstW : 90, heartRateBpm, cadenceRpm: 75, x: 0, others: [],
      }))
      const res = await page.request.put(`${gateway.origin}/api/rides/${String(n).repeat(32)}`, {
        headers: { Origin: gateway.origin },
        data: {
          startedAtMs: Date.now() - daysAgo * 86_400_000, routeId: 'sample', routeVersion: 1, lengthM: 1192, laps: 1, speedModel: 3, rivalW: null,
          rivals: [], first: 0, samples, end: { status: 'finished', timeS: 599, distanceM: 599, averageW: 90, results: null },
        },
      })
      expect(res.status()).toBe(204)
    }
    await add(1, 3, 150, 200)
    await add(2, 0, 145, 250)

    await id(page, 'open-history').click()
    await rides(page).first().getByRole('button', { name: '分析' }).click()
    await expect(id(page, 'curve-5')).toContainText('250')
    await expect(id(page, 'curve-5')).toContainText('この走行')
    await expect(id(page, 'curve-1200')).toHaveCount(0)
    await expect(id(page, 'fitness-heartRate')).toContainText('145')
    await expect(id(page, 'fitness-heartRate')).toContainText('−5')
    await expect(id(page, 'fitness-recovery')).toContainText('測っていません')
    await expect(id(page, 'doubt')).toHaveCount(0)
    for (const el of await id(page, 'review').locator('button').all()) {
      const box = (await el.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }

    const plot = (await id(page, 'plot').boundingBox())!
    await page.mouse.click(plot.x + plot.width / 2, plot.y + 20)
    await expect(id(page, 'replay-close')).toBeVisible()
    // 押した場面に移るまで、少し間がある
    await expect.poll(async () => Number(await id(page, 'replay-seek').inputValue())).toBeGreaterThan(290)
    await id(page, 'replay-review').click()

    await id(page, 'curve-5').getByRole('button').click()
    await expect(id(page, 'replay-close')).toBeVisible()
    expect(Number(await id(page, 'replay-seek').inputValue())).toBeGreaterThanOrEqual(300)
    await id(page, 'replay-review').click()
    await id(page, 'review-close').click()
    await expect(rides(page)).toHaveCount(2)
  })
})
