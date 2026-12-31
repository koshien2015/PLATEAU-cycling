import { bestsOf, type SectionRide } from '../history/sections'
import type { Section } from '../route/sections'
import { Digits } from './Digits'
import { formatDiff, formatLap } from './format'
import type { LiveSections } from './useSections'

const SLOPE = { up: '上り', down: '下り', flat: '平ら' }
const MARK = { up: '▲', down: '▼', flat: '' }

/** 「S2 上り」 */
export const sectionLabel = ({ name, slope }: Section) => (slope ? `${name} ${SLOPE[slope]}` : name)

/** 周が変わっても、最後の区間の結果をしばらく残す */
const KEEP_S = 12
/** 1 周に占める割合がこれより小さい区間は、数字だけにする */
const NARROW = 0.09

/** 走行中の区間タイム。これから走る区間はベスト、いまの区間は経過、走り終えた区間はベストとの差 */
export function SectionStrip({ live, timeS }: { live: LiveSections; timeS: number }) {
  const { sections, clock, bests, results } = live
  const lapM = sections.at(-1)!.to
  return (
    <ol className="sections" aria-label="区間タイム" data-testid="sections">
      {sections.map((s, i) => {
        const result = results[i]
        const recent = result && (i < clock.index || timeS - result.atS < KEEP_S)
        const best = bests[i] ?? null
        const now = i === clock.index
        const state = now && !(recent && sections.length === 1) ? 'now' : !recent ? 'wait' : (result.diffS ?? 0) <= -0.05 ? 'best' : 'done'
        const text =
          state === 'now' ? (clock.lost ? '—' : formatLap(Math.max(0, timeS - clock.fromS)))
          : state === 'wait' ? (best === null ? '' : formatLap(best))
          : result!.timeS === null ? '—'
          : result!.diffS === null ? formatLap(result!.timeS) : formatDiff(result!.diffS)
        const share = (s.to - s.from) / lapM
        return (
          <li key={s.name} data-state={state} data-testid={`section-${i + 1}`} style={{ flexGrow: share }}>
            {share >= NARROW && <span>{s.name}{s.slope && MARK[s.slope]}</span>}
            <b><Digits text={text} /></b>
            {state === 'now' && best !== null && share >= 2 * NARROW && <small>ベスト {formatLap(best)}</small>}
          </li>
        )
      })}
    </ol>
  )
}

const day = (ms: number) => new Date(ms).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
const total = (times: (number | null | undefined)[]) =>
  times.every((t) => t != null) ? (times as number[]).reduce((a, b) => a + b, 0) : null
const orDash = (t: number | null | undefined) => (t == null ? '—' : formatLap(t))

/** 振り返りの表。この走行の周ごとのタイムと、同じコースのベスト */
export function SectionTable({ sections, rides, rideId }: { sections: Section[]; rides: SectionRide[]; rideId: string }) {
  const ride = rides.find((r) => r.id === rideId)
  if (!ride) return <p>この走行の区間タイムはありません。</p>
  const bests = bestsOf(rides, sections.length)
  const mine = bestsOf([ride], sections.length)
  // 走らなかった周は出さない
  const laps = ride.laps.filter((lap, i) => i === 0 || lap.some((t) => t !== null))
  const many = laps.length > 1
  return (
    <>
      <table className="section-table" data-testid="section-table">
        <thead>
          <tr>
            <th>区間</th><th>長さ</th><th>高低差</th>
            {laps.map((_, i) => <th key={i}>{many ? `${i + 1} 周目` : 'タイム'}</th>)}
            <th>ベスト</th><th>差</th>
          </tr>
        </thead>
        <tbody>
          {sections.map((s, i) => {
            const best = bests[i]
            const own = mine[i]
            return (
              <tr key={s.name}>
                <th>{sectionLabel(s)}</th>
                <td>{Math.round(s.to - s.from)} m</td>
                <td>{s.slope === null ? '—' : `${s.riseM < 0 ? '−' : '+'}${Math.abs(Math.round(s.riseM))} m`}</td>
                {laps.map((lap, n) => <td key={n} data-best={best?.rideId === rideId && best.lap === n}>{orDash(lap[i])}</td>)}
                <td>{orDash(best?.timeS)}{best && <small>{best.rideId === rideId ? 'この走行' : day(best.startedAtMs)}</small>}</td>
                <td>{own && best ? (best.rideId === rideId ? 'ベスト' : formatDiff(own.timeS - best.timeS)) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <th>合計</th><td>{Math.round(sections.at(-1)!.to)} m</td><td />
            {laps.map((lap, n) => <td key={n}>{orDash(total(lap))}</td>)}
            <td>{orDash(total(bests.map((b) => b?.timeS)))}</td><td />
          </tr>
        </tfoot>
      </table>
      <p className="note">
        {rides.length === 1 ? '比べられる走行は、まだこの 1 回だけです。' : `同じコースの ${rides.length} 回の走行と比べています。`}
        速度の計算式が違う走行は含みません。ベストの合計は、全区間でベストを出したときのタイムです。センサーが途切れた区間は「—」になります。
      </p>
    </>
  )
}
