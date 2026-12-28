import { ME, type RaceResult, type Standing } from '../ride/race'
import type { Announcement } from './events'
import { resultMessage } from './events'
import { formatTime } from './format'

const Dot = ({ color }: { color: string }) => <i className="dot" style={{ background: color }} />

/** 走行中の順位と、すぐ前・すぐ後ろとの差 */
export function RaceBoard({ list, draft }: { list: Standing[]; draft: number }) {
  const i = list.findIndex((r) => r.id === ME.id)
  const [ahead, behind] = [list[i - 1], list[i + 1]]
  const near = (label: string, r: Standing) => (
    <p className="near">
      <span>{label}</span>
      <Dot color={r.color} />
      {r.name}
      <b>{Math.abs(r.gapM).toFixed(0)} m</b>
    </p>
  )
  return (
    <div className="race" data-testid="race">
      <div className="rank" data-lead={i === 0}>
        <strong key={i} data-testid="rank">{i + 1}</strong>
        <span>位<small> / {list.length} 人</small></span>
      </div>
      {ahead ? near('前', ahead) : <p className="near lead">先頭を走っています</p>}
      {behind && near('後', behind)}
      {ahead && (
        <p className="draft" data-on={draft > 0.05}>
          {draft > 0.05 ? `風よけ中　空気抵抗 −${Math.round(draft * 100)}%` : '前の人の後ろにつくと楽になります'}
        </p>
      )}
      <details>
        <summary>全員の順位</summary>
        <ol>
          {list.map((r) => (
            <li key={r.id} className={r.id === ME.id ? 'me' : undefined}>
              <Dot color={r.color} />
              <span>{r.name}</span>
              <span className="gap">{r.id === ME.id ? '' : `${r.gapM >= 0 ? '前' : '後'} ${Math.abs(r.gapM).toFixed(0)} m`}</span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  )
}

export function Banner({ title, detail, kind }: Omit<Announcement, 'kind'> & { kind: Announcement['kind'] | 'go' }) {
  return (
    <div className="banner" data-kind={kind} role="status" data-testid="banner">
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
    </div>
  )
}

/** 1 秒ごとに灯が増え、全部ついたら走り出す */
export function Countdown(p: { left: number; total: number; onCancel: () => void }) {
  return (
    <div className="countdown" data-testid="countdown">
      <div className="lamps" aria-hidden>
        {Array.from({ length: p.total }, (_, i) => <i key={i} data-on={i <= p.total - p.left} />)}
      </div>
      <strong key={p.left} role="status">{p.left}</strong>
      <p>こぎ始めてください</p>
      <button type="button" onClick={p.onCancel}>やめる</button>
    </div>
  )
}

export function RaceResults({ list }: { list: RaceResult[] }) {
  const me = list.find((r) => r.id === ME.id)!
  return (
    <>
      <div className="podium" data-rank={me.rank}>
        <strong>{me.rank}</strong>
        <span>位<small> / {list.length} 人</small></span>
        <p>{resultMessage(list)}</p>
      </div>
      <table className="results" data-testid="results">
        <tbody>
          {list.map((r) => (
            <tr key={r.id} className={r.id === ME.id ? 'me' : undefined}>
              <td>{r.rank}</td>
              <td><Dot color={r.color} />{r.name}</td>
              <td>{formatTime(r.timeS)}</td>
              <td>{r.id === ME.id ? '' : `${r.timeS >= me.timeS ? '+' : '−'}${Math.abs(r.timeS - me.timeS).toFixed(1)} 秒`}</td>
              <td>{Math.round(r.averageW)} W</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

const CONFETTI = ['#d7ff3e', '#38d5ff', '#ff6a3d', '#ffd23f', '#ffffff']

/** 3 位以内のお祝い */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden>
      {Array.from({ length: 36 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI[i % CONFETTI.length],
            animationDelay: `${((i * 53) % 24) / 10}s`,
            animationDuration: `${2.6 + ((i * 29) % 16) / 10}s`,
          }}
        />
      ))}
    </div>
  )
}
