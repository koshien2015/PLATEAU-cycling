import { useState } from 'react'
import { bestOf, type Candidate } from '../history/ghosts'
import { MAX_GHOSTS } from '../ride/ghost'
import { formatTime } from './format'
import { when } from './History'

/** 一緒に走る過去の走行を、手で選ぶ */
export function GhostPicker({ candidates, initial, onDone, onClose }: {
  candidates: Candidate[]
  initial: string[]
  /** null は、おまかせ */
  onDone: (picked: string[] | null) => void
  onClose: () => void
}) {
  const [ids, setIds] = useState(initial)
  const best = bestOf(candidates)
  const full = ids.length >= MAX_GHOSTS
  return (
    <div className="panel dialog history" data-testid="ghost-picker">
      <header>
        <h2>一緒に走る自分を選ぶ</h2>
        <button type="button" onClick={onClose}>閉じる</button>
      </header>
      <p className="note">{MAX_GHOSTS} 人まで選べます。1 人だけ選ぶと 1 対 1 になります。</p>
      <ul className="pick">
        {candidates.map((r) => {
          const on = ids.includes(r.id)
          return (
            <li key={r.id}>
              <button
                type="button" aria-pressed={on} disabled={!on && full} data-testid="ghost-choice"
                onClick={() => setIds(on ? ids.filter((id) => id !== r.id) : [...ids, r.id])}
              >
                <b>{when(r.startedAtMs)}</b>
                <span>{formatTime(r.timeS)}</span>
                <span>{r.averageW === null ? '—' : `${Math.round(r.averageW)} W`}</span>
                <em>{r === best ? '自己ベスト' : r.rerun && '推定'}</em>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="choices">
        <button type="button" onClick={() => onDone(null)}>おまかせに戻す</button>
        <button type="button" className="primary" data-testid="ghost-done" disabled={!ids.length} onClick={() => onDone(ids)}>
          この {ids.length} 人と走る
        </button>
      </div>
    </div>
  )
}
