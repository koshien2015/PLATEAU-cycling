import type { Quality } from '../scene/scene'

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

/** 範囲外や数字でないときは null */
export function parseWeight(text: string | null): number | null {
  const kg = Number(text)
  return text?.trim() && kg >= WEIGHT.min && kg <= WEIGHT.max ? kg : null
}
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
