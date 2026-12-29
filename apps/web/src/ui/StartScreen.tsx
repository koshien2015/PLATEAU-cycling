import { useMemo } from 'react'
import type { GhostEntry } from '../history/ghosts'
import { MAX_GHOSTS } from '../ride/ghost'
import { RIVALS } from '../ride/race'
import type { Route } from '../route/route'
import { lookOf } from '../scene/rider'
import { RIVAL, WEIGHT, parseRival, parseWeight } from './Controls'
import { courseStats } from './events'
import { formatTime } from './format'
import { Profile } from './Profile'
import { wakeLockSupported } from './useWakeLock'

/** 誰と走るか */
export type RaceStyle = 'cpu' | 'ghost' | 'solo'

interface Props {
  routes: Route[]
  route: Route
  onRoute: (id: string) => void
  style: RaceStyle
  onStyle: (style: RaceStyle) => void
  /** 過去の自分の顔ぶれ */
  line: GhostEntry[]
  ghostState: 'loading' | 'ready' | 'failed'
  onRetryGhosts: () => void
  onPickGhosts: () => void
  /** 過去の自分の、空いた枠を CPU で補う */
  fill: boolean
  onFill: (fill: boolean) => void
  /** CPU が走る人数 */
  cpus: number
  laps: number
  onLaps: (laps: number) => void
  weight: string
  onWeight: (text: string) => void
  rival: string
  onRival: (text: string) => void
  canRide: boolean
  onStart: () => void
}

const RIVAL_STEP_W = 5

/** 走行中の姿と同じ色と背番号のジャージ */
function Jersey({ id, color }: { id: string; color: string }) {
  const look = lookOf(id)
  return (
    <svg className="jersey" viewBox="0 0 48 44" aria-hidden>
      <path d="M14 3 2 12l6 10 5-3v23h22V19l5 3 6-10L34 3c-2 4-18 4-20 0Z" fill={color} />
      <path d="m2 12 6 10 3-1.8-6-10.4ZM46 12l-6 10-3-1.8 6-10.4ZM13 38h22v4H13Z" fill={look.trim} />
      <path d="M16 14h16v17H16Z" fill="#f2f1ec" />
      <text x="24" y="27.5" textAnchor="middle">{look.number}</text>
    </svg>
  )
}

export function StartScreen(p: Props) {
  const { route } = p
  const sky = route.kind === 'sky'
  const past = p.style === 'ghost'
  const line = past ? p.line : []
  const race = p.cpus + line.length > 0
  const stats = useMemo(() => courseStats(route), [route])
  const rivalW = parseRival(p.rival)
  const weightOk = parseWeight(p.weight) !== null
  const nudge = (by: number) =>
    p.onRival(String(Math.min(RIVAL.max, Math.max(RIVAL.min, (rivalW ?? RIVAL.initial) + by))))
  const choice = (label: string, on: boolean, pick: () => void, id: string) => (
    <button key={id} type="button" aria-pressed={on} onClick={pick} data-testid={id}>{label}</button>
  )

  return (
    <div className="start">
      <section className="course">
        <h1>{route.name}</h1>
        <ul className="stats">
          <li><b>{((route.lengthM * (sky ? p.laps : 1)) / 1000).toFixed(1)}</b> km</li>
          {sky && <li><b>{Math.round(stats.climbM * p.laps)}</b> m 上る</li>}
          {sky && <li><b>{(stats.steepest * 100).toFixed(1)}</b> % 最大勾配</li>}
        </ul>
        {sky && (
          <>
            <Profile route={route} distanceM={null} />
            <p className="legend"><i className="up" />上り<i className="down" />下り<i />平ら</p>
          </>
        )}
        {race && (
          <ul className="lineup" aria-label="対戦相手" data-testid="lineup">
            {line.map((g) => (
              <li key={g.id} data-testid="lineup-ghost">
                <Jersey id={g.id} color={g.color} />
                <b>{g.name}</b>
                {formatTime(g.ride.timeS)}{g.ride.averageW !== null && ` ・ ${Math.round(g.ride.averageW)} W`}
              </li>
            ))}
            {RIVALS.slice(0, p.cpus).map((r, i) => (
              <li key={r.name}>
                <Jersey id={`cpu${i + 1}`} color={r.color} />
                <b>{r.name}</b>
                {r.trait}
              </li>
            ))}
          </ul>
        )}
        <p className="note">
          {sky
            ? '空中回廊は架空の道で、実際にはありません。建物の形は PLATEAU のデータで、窓と外壁の色は演出です。'
            : '建物の形は PLATEAU のデータです。窓と外壁の色、路面や白線、木と街灯は演出です。'}
          {p.cpus > 0 && ' CPU の相手はコンピューターが動かす架空の選手です。'}
          {line.some((g) => !g.ride.rerun) && ' 過去の自分は、記録したとおりに走ります。'}
          {line.some((g) => g.ride.rerun) && ' （推定）は、坂の効き方を変える前の走行です。そのときのパワーと今の体重で、今の坂を走った場合を計算しています。'}
        </p>
      </section>

      <section className="setup">
        {p.routes.length > 1 && (
          <label>
            コース
            <select value={route.id} onChange={(e) => p.onRoute(e.target.value)}>
              {p.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
        )}
        <div role="group" aria-label="誰と走るか">
          <span>誰と走るか</span>
          <div className="choices">
            {sky && choice('CPU', p.style === 'cpu', () => p.onStyle('cpu'), 'style-race')}
            {choice('過去の自分', past, () => p.onStyle('ghost'), 'style-ghost')}
            {choice('1 人', p.style === 'solo', () => p.onStyle('solo'), 'style-solo')}
          </div>
        </div>
        {past && p.ghostState === 'loading' && <p className="note" role="status">過去の走行を読み込んでいます…</p>}
        {past && p.ghostState === 'failed' && (
          <div>
            <p className="error" role="alert">過去の走行を読み込めませんでした。PC のプログラムが古いときは、起動し直してください。</p>
            <button type="button" onClick={p.onRetryGhosts}>もう一度読み込む</button>
          </div>
        )}
        {past && p.ghostState === 'ready' && line.length === 0 && (
          <p className="note" data-testid="no-ghosts">このコースと周回で完走した記録が、まだありません。完走すると、次から一緒に走れます。</p>
        )}
        {past && line.length > 0 && (
          <div className="choices">
            <button type="button" data-testid="pick-ghosts" onClick={p.onPickGhosts}>相手を選ぶ</button>
            {sky && line.length < MAX_GHOSTS && (
              <button type="button" aria-pressed={p.fill} data-testid="fill" onClick={() => p.onFill(!p.fill)}>空きを CPU で補う</button>
            )}
          </div>
        )}
        {sky && (
          <div role="group" aria-label="周回">
            <span>周回</span>
            <div className="choices">
              {[1, 2, 3].map((n) => choice(`${n} 周`, p.laps === n, () => p.onLaps(n), `laps-${n}`))}
            </div>
          </div>
        )}
        <div className="fields">
          {p.cpus > 0 && (
            <div>
              <label htmlFor="rival">CPU の強さ (W)</label>
              <div className="stepper">
                <button type="button" aria-label="弱くする" onClick={() => nudge(-RIVAL_STEP_W)}>−</button>
                <input
                  id="rival" type="number" inputMode="numeric" min={RIVAL.min} max={RIVAL.max}
                  value={p.rival} data-testid="rival" onChange={(e) => p.onRival(e.target.value)}
                />
                <button type="button" aria-label="強くする" onClick={() => nudge(RIVAL_STEP_W)}>＋</button>
              </div>
            </div>
          )}
          <label>
            体重 (kg)
            <input
              type="number" inputMode="decimal" min={WEIGHT.min} max={WEIGHT.max}
              value={p.weight} data-testid="weight" onChange={(e) => p.onWeight(e.target.value)}
            />
          </label>
        </div>
        {p.cpus > 0 && (
          <p className={rivalW === null ? 'error' : 'note'}>
            {rivalW === null
              ? `CPU の強さは ${RIVAL.min}〜${RIVAL.max} の数字で入れてください。`
              : '自分の平均パワーと同じくらいで競り合いになります。完走すると、次は今回の平均に合わせます。'}
          </p>
        )}
        <p className={weightOk ? 'note' : 'error'}>
          {weightOk
            ? '体重は速度の計算だけに使い、この端末の外へは送りません。'
            : `体重は ${WEIGHT.min}〜${WEIGHT.max} の数字で入れてください。`}
        </p>
        {!wakeLockSupported() && (
          <p className="note">走行中に画面が消えないよう、iPad の「設定 → 画面表示と明るさ → 自動ロック」を長めにしてください。</p>
        )}
        <button
          type="button" className="primary go" data-testid="start"
          disabled={!p.canRide || !weightOk || (p.cpus > 0 && rivalW === null) || (past && p.ghostState !== 'ready')} onClick={p.onStart}
        >
          {race ? 'レース開始' : '走り出す'}
        </button>
        <p className="note">負荷はバイク本体で調整してください。</p>
      </section>
    </div>
  )
}
