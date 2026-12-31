import { useState } from 'react'
import { comparisonsOf, type Comparison, type FitnessKey, type Insight } from '../history/insights'
import { formatTime } from './format'

const day = (ms: number) => new Date(ms).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })

const ABOUT: Record<FitnessKey, { title: string; unit: string; digits: number; good: string }> = {
  heartRate: { title: '同じパワーでの心拍', unit: 'bpm', digits: 0, good: '体力がつくと下がる' },
  wattsPerBeat: { title: '心拍 1 拍あたりのパワー', unit: 'W', digits: 2, good: '体力がつくと上がる' },
  drift: { title: '後半の心拍の上がり方', unit: 'bpm', digits: 0, good: '体力がつくと小さくなる' },
  recovery: { title: 'ゴール後 1 分で下がる心拍', unit: 'bpm', digits: 0, good: '体力がつくと大きくなる' },
}

/** 値がないわけ */
function missing(key: FitnessKey, { steady, recovery }: Insight): string {
  if (key === 'recovery') return recovery ? '' : 'ゴール後の 1 分を測っていません'
  if (steady.state === 'short') return '計算に使える時間が 4 分に足りません。最初の 3 分と、センサーの途切れや一時停止のあとの 2 分は除きます'
  if (steady.state === 'no-heart-rate') return '心拍の記録が足りません'
  return '前半と後半でパワーが違うため、比べられません'
}
function conditions(key: FitnessKey, { steady, recovery }: Insight): string {
  if (key === 'recovery') return recovery ? `${recovery.fromBpm} → ${recovery.toBpm} bpm${recovery.pedaling ? '・ゴール後もこいでいたため比べません' : ''}` : ''
  if (!('powerW' in steady)) return ''
  if (key === 'drift' && steady.drift) {
    const { firstBpm, secondBpm, firstW, secondW } = steady.drift
    return `${Math.round(firstBpm)} → ${Math.round(secondBpm)} bpm（${Math.round(firstW)} → ${Math.round(secondW)} W）`
  }
  return `平均 ${Math.round(steady.powerW)} W`
}
const signed = (v: number, digits: number) => {
  const size = Math.abs(v).toFixed(digits)
  return Number(size) === 0 ? '±0' : `${v > 0 ? '＋' : '−'}${size}`
}

const [WIDTH, HEIGHT, PAD] = [260, 64, 10]

function Trend({ points, id, unit, digits }: { points: Comparison['points']; id: string; unit: string; digits: number }) {
  const [pointed, setPointed] = useState<string | null>(null)
  const values = points.map((p) => p.value)
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const x = (i: number) => PAD + ((WIDTH - 2 * PAD) * i) / (points.length - 1)
  const y = (v: number) => (high === low ? HEIGHT / 2 : PAD + ((HEIGHT - 2 * PAD) * (high - v)) / (high - low))
  const p = points.find((q) => q.id === pointed) ?? points.find((q) => q.id === id)!
  return (
    <div className="trend">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`条件が近い ${points.length} 回の変化`} onPointerLeave={() => setPointed(null)}>
        <path d={points.map((q, i) => `${i ? 'L' : 'M'}${x(i)},${y(q.value)}`).join('')} />
        {points.map((q, i) => (
          <g key={q.id} onPointerEnter={() => setPointed(q.id)} onPointerDown={() => setPointed(q.id)}>
            <circle className="hit" cx={x(i)} cy={y(q.value)} r={14} />
            <circle cx={x(i)} cy={y(q.value)} r={q.id === id ? 6 : 4} data-now={q.id === id} />
          </g>
        ))}
      </svg>
      <p><b>{p.value.toFixed(digits)}</b> {unit}　{day(p.startedAtMs)}{p.id === id && '（この走行）'}・全 {points.length} 回</p>
    </div>
  )
}

/** 心拍とパワーの関係から見る、体力の目安 */
export function Fitness({ all, ride }: { all: Insight[]; ride: Insight }) {
  const { steady } = ride
  return (
    <div data-testid="fitness">
      {steady.state === 'check' && (
        <p className="doubt" role="note" data-testid="doubt">
          <b>要確認</b>パワーが同じなのに、心拍が急に上がっています。心拍センサーが途中まで正しく測れていなかった可能性があるので、ほかの走行とは比べません。
        </p>
      )}
      <div className="fitness">
        {comparisonsOf(all, ride.id).map(({ key, value, points, change }) => {
          const { title, unit, digits, good } = ABOUT[key]
          return (
            <section key={key} data-testid={`fitness-${key}`}>
              <h4>{title}</h4>
              {value === null ? <p className="note">{missing(key, ride)}</p> : (
                <>
                  <p className="figure"><b>{value.toFixed(digits)}</b> {unit}</p>
                  <p className="note">{conditions(key, ride)}</p>
                  {change && (
                    <p className="change" data-better={change.better}>
                      {day(change.sinceMs)} より <b>{signed(change.by, digits)}</b> {unit}
                    </p>
                  )}
                  {points.length > 1 ? <Trend points={points} id={ride.id} unit={unit} digits={digits} /> : <p className="too-few">比較データ不足</p>}
                </>
              )}
              <p className="note">{good}</p>
            </section>
          )
        })}
      </div>
      <p className="note">
        {'powerW' in steady && `計算に使った時間 ${formatTime(steady.seconds)}（心拍を測れた割合 ${Math.round(steady.coverage * 100)}%）。`}
        最初の 3 分と、途切れや一時停止のあと 2 分は除いています。比べるのは、平均パワーの差が 10% 以内で、長さが半分から 2 倍までの走行です。
        医療的な測定ではなく、自分の変化を見る目安です。心拍は、睡眠、気温、薬などでも変わります。
      </p>
    </div>
  )
}
