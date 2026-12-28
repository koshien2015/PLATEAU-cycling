import type { Quality, Viewpoint } from '../scene/scene'

const QUALITIES: [Quality, string][] = [['low', '低'], ['medium', '中'], ['high', '高']]
const QUALITY_KEY = 'pc.quality'
const WEIGHT_KEY = 'pc.rider-kg'
export const WEIGHT = { min: 30, max: 150, initial: 65 }

function load(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 保存できなくても、この走行には反映される
  }
}

export const loadQuality = (): Quality => QUALITIES.find(([q]) => q === load(QUALITY_KEY))?.[0] ?? 'medium'
export const saveQuality = (q: Quality) => save(QUALITY_KEY, q)

interface Range {
  min: number
  max: number
}
/** 範囲外や数字でないときは null */
const parseIn = ({ min, max }: Range) => (text: string | null): number | null => {
  const value = Number(text)
  return text?.trim() && value >= min && value <= max ? value : null
}
export const parseWeight = parseIn(WEIGHT)

/** 相手の強さ (W)。前回の自分の平均を次の初期値にする */
const RIVAL_KEY = 'pc.rival-w'
export const RIVAL = { min: 30, max: 400, initial: 80 }
export const parseRival = parseIn(RIVAL)
export const loadRival = (): number => parseRival(load(RIVAL_KEY)) ?? RIVAL.initial
export const saveRival = (watts: number) => save(RIVAL_KEY, String(Math.round(watts)))

const VIEW_KEY = 'pc.viewpoint'
export const loadViewpoint = (): Viewpoint => (load(VIEW_KEY) === 'eye' ? 'eye' : 'chase')
export const saveViewpoint = (v: Viewpoint) => save(VIEW_KEY, v)
/** 体重はこの端末の中だけに保存し、PC へも送らない */
export const loadWeight = (): number => parseWeight(load(WEIGHT_KEY)) ?? WEIGHT.initial
export const saveWeight = (kg: number) => save(WEIGHT_KEY, String(kg))

export function QualitySelect(p: { value: Quality; onChange: (q: Quality) => void }) {
  return (
    <label className="quality">
      画質
      <select value={p.value} onChange={(e) => p.onChange(e.target.value as Quality)}>
        {QUALITIES.map(([q, label]) => (
          <option key={q} value={q}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}
