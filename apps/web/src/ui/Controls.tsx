import type { Quality } from '../scene/scene'

const QUALITIES: [Quality, string][] = [['low', '低'], ['medium', '中'], ['high', '高']]
const KEY = 'pc.quality'

export function loadQuality(): Quality {
  try {
    const saved = localStorage.getItem(KEY)
    return QUALITIES.find(([q]) => q === saved)?.[0] ?? 'medium'
  } catch {
    return 'medium'
  }
}

export function saveQuality(q: Quality) {
  try {
    localStorage.setItem(KEY, q)
  } catch {
    // 保存できなくても、この走行には反映される
  }
}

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
