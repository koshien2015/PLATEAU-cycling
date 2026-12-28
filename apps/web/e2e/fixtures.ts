import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base, expect, type Page } from '@playwright/test'

const gatewayDir = join(import.meta.dirname, '../../../services/gateway')
const python = join(gatewayDir, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')

/** mock モードの gateway。worker ごとに別ポートで動かす。 */
export class Gateway {
  code = ''
  private process: ChildProcess | null = null
  /** 本物の走行記録に混ざらないよう、テストごとの一時フォルダーに保存する */
  private readonly dir = mkdtempSync(join(tmpdir(), 'plateau-cycling-e2e-'))
  constructor(readonly port: number) {}

  get origin() {
    return `http://127.0.0.1:${this.port}`
  }
  get url() {
    return `${this.origin}/?route=sample&code=${this.code}`
  }

  async start() {
    const child = spawn(python, ['-m', 'gateway.server', '--source', 'mock', '--port', String(this.port), '--db', join(this.dir, 'rides.db')], {
      cwd: gatewayDir,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    this.process = child
    this.code = await new Promise<string>((ok, fail) => {
      let out = ''
      const read = (d: Buffer) => {
        out += d
        const m = /code=([A-Z0-9]{8})/.exec(out)
        if (m) ok(m[1]!)
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.on('exit', () => fail(new Error(`gateway が起動しません: ${out}`)))
    })
    await expect(async () => expect((await fetch(`${this.origin}/health`)).ok).toBe(true)).toPass({ timeout: 10_000 })
  }

  async stop() {
    const child = this.process
    this.process = null
    if (!child || child.exitCode !== null) return
    const exited = new Promise((ok) => child.once('exit', ok))
    child.kill()
    await exited
  }

  cleanUp() {
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }

  /** 画面と同じセッションで mock の値を切り替える */
  async mock(page: Page, scenario: object) {
    const res = await page.request.put(`${this.origin}/api/mock`, { data: scenario, headers: { Origin: this.origin } })
    expect(res.status()).toBe(200)
  }
}

const terrainLayer = {
  tilejson: '2.1.0', format: 'quantized-mesh-1.0', version: '1.0.0', scheme: 'tms',
  tiles: ['{z}/{x}/{y}.terrain'], projection: 'EPSG:4326', bounds: [-180, -90, 180, 90],
  available: [[{ startX: 0, startY: 0, endX: 1, endY: 0 }]],
}
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mM8c+bMfwAGgAL+Zr2aVQAAAABJRU5ErkJggg==',
  'base64',
)

export class MapStub {
  fail = false
  /** 想定外の外部通信 */
  readonly external: string[] = []

  async install(page: Page) {
    await page.route(
      (url) => url.hostname !== '127.0.0.1' && url.protocol.startsWith('http'),
      (route) => {
        const url = new URL(route.request().url())
        const headers = { 'access-control-allow-origin': '*' }
        if (url.hostname === 'tile.plateauview.mlit.go.jp') {
          if (url.pathname.endsWith('/layer.json')) {
            return this.fail
              ? route.fulfill({ status: 500, headers })
              : route.fulfill({ json: terrainLayer, headers })
          }
          if (url.pathname.endsWith('.png')) return route.fulfill({ body: pixel, contentType: 'image/png', headers })
          return route.fulfill({ status: 404, headers })
        }
        this.external.push(url.href)
        return route.abort()
      },
    )
  }
}

export const test = base.extend<{ gateway: Gateway; map: MapStub }>({
  gateway: async ({}, use, info) => {
    const gateway = new Gateway(Number(process.env.E2E_PORT ?? 8200) + info.parallelIndex)
    await gateway.start()
    await use(gateway)
    await gateway.stop()
    gateway.cleanUp()
  },
  map: [
    async ({ page }, use) => {
      const map = new MapStub()
      await map.install(page)
      await use(map)
      expect(map.external).toEqual([])
    },
    { auto: true },
  ],
})
export { expect }
