import { useEffect, useState } from 'react'

interface Scenario {
  powerW: number
  cadenceRpm: number | null
  heartRateBpm: number | null
  sensorSpeedKph: number | null
  dropout: boolean
  outlier: boolean
}

/** 模擬センサーの値を切り替える開発用の操作。mock モードのときだけ表示する。 */
export function MockPanel() {
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    fetch('/api/mock')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setScenario, () => setFailed(true))
  }, [])

  async function change(part: Partial<Scenario>) {
    if (!scenario) return
    const next = { ...scenario, ...part }
    const ok = await fetch('/api/mock', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(next),
    }).then((r) => r.ok, () => false)
    setFailed(!ok)
    if (ok) setScenario(next)
  }

  const toggle = (label: string, on: boolean, part: Partial<Scenario>) => (
    <button type="button" aria-pressed={on} onClick={() => change(part)}>
      {label}
    </button>
  )

  return (
    <details className="panel mock">
      <summary>模擬センサー</summary>
      {failed && <p role="alert" className="error">切り替えられませんでした</p>}
      {scenario && (
        <div className="mock-buttons">
          {[0, 50, 80, 120].map((w) => (
            <button key={w} type="button" aria-pressed={scenario.powerW === w} onClick={() => change({ powerW: w })}>
              {w} W
            </button>
          ))}
          {toggle('途絶', scenario.dropout, { dropout: !scenario.dropout })}
          {toggle('異常値', scenario.outlier, { outlier: !scenario.outlier })}
          {toggle('心拍なし', scenario.heartRateBpm === null, { heartRateBpm: scenario.heartRateBpm === null ? 112 : null })}
          {toggle('速度あり', scenario.sensorSpeedKph !== null, { sensorSpeedKph: scenario.sensorSpeedKph === null ? 20 : null })}
        </div>
      )}
    </details>
  )
}
