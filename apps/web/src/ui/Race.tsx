import { DRAFT_MAX, ME, type RaceResult, type Standing } from '../ride/race'
import { Digits } from './Digits'
import type { Announcement } from './events'
import { resultMessage } from './events'
import { formatGap, formatTime } from './format'

const Dot = ({ color }: { color: string }) => <i className="dot" style={{ background: color }} />

const ROW_PX = 32

/** 名前の先頭の「CPU」は小さな札にして、選手の呼び名を読みやすくする */
function Name({ name }: { name: string }) {
  const [, cpu, rest] = /^(CPU )?(.*)$/.exec(name)!
  return <span className="name">{cpu && <small>{cpu}</small>}{rest}</span>
}

/** 走行中の全員の順位と、自分とのタイム差 */
export function RaceBoard({ list, draft }: { list: Standing[]; draft: number }) {
  const i = list.findIndex((r) => r.id === ME.id)
  const ahead = list[i - 1]
  return (
    <div className="race" data-testid="race">
      <div className="rank" data-lead={i === 0}>
        <strong key={i} data-testid="rank">{i + 1}</strong>
        <span>位<small> / {list.length} 人</small></span>
        <em>タイム差（秒）</em>
      </div>
      <ol className="tower" style={{ height: list.length * ROW_PX }}>
        {/* 並び順で動かすので、要素の順番は変えない */}
        {[...list].sort((a, b) => (a.id < b.id ? -1 : 1)).map((r) => (
          <li key={r.id} className={r.id === ME.id ? 'me' : undefined} data-near={Math.abs(r.rank - 1 - i) === 1} style={{ transform: `translateY(${(r.rank - 1) * ROW_PX}px)` }}>
            <b>{r.rank}</b>
            <i style={{ background: r.color }} />
            <Name name={r.name} />
            <span className="gap" data-testid={`gap-${r.id}`}>{r.id === ME.id ? '' : <Digits text={formatGap(r.gapS)} />}</span>
          </li>
        ))}
      </ol>
      {ahead && (
        <div className="draft" data-on={draft > 0.05}>
          <span>風よけ</span>
          <div><i style={{ width: `${(draft / DRAFT_MAX) * 100}%` }} /></div>
          <span>{draft > 0.05 ? `抵抗 −${Math.round(draft * 100)}%` : ahead.gapM < 100 ? `前まで ${Math.ceil(ahead.gapM)} m` : '前が遠い'}</span>
        </div>
      )}
    </div>
  )
}

export type BannerProps = Omit<Announcement, 'kind'> & { kind: Announcement['kind'] | 'go' }

export function Banner({ title, detail, kind }: BannerProps) {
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
              <td><Dot color={r.color} /><Name name={r.name} /></td>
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

const CONFETTI = ['#d7ff3e', '#38c6ff', '#ff8a3d', '#ffd23f', '#ffffff']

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
