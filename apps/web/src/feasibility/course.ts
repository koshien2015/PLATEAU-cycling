export interface CourseRow {
  fromM: number
  toM: number
  fps: number
  longestMs: number
  cpuMs: number
}

/** 走りながら測った 1 コマごとの時間を、一定の距離ごとにまとめる */
export class CourseRecorder {
  private readonly sections = new Map<number, { frames: number; ms: number; longest: number; cpu: number }>()
  constructor(
    private readonly lengthM: number,
    private readonly sectionM = 100,
  ) {}

  add(distanceM: number, frameMs: number, cpuMs: number) {
    const last = Math.ceil(this.lengthM / this.sectionM) - 1
    const index = Math.min(Math.floor(distanceM / this.sectionM), last)
    const s = this.sections.get(index) ?? { frames: 0, ms: 0, longest: 0, cpu: 0 }
    s.frames++
    s.ms += frameMs
    s.longest = Math.max(s.longest, frameMs)
    s.cpu += cpuMs
    this.sections.set(index, s)
  }

  rows(): CourseRow[] {
    return [...this.sections].sort(([a], [b]) => a - b).map(([i, s]) => ({
      fromM: i * this.sectionM,
      toM: Math.min((i + 1) * this.sectionM, this.lengthM),
      fps: (s.frames * 1000) / s.ms,
      longestMs: s.longest,
      cpuMs: s.cpu / s.frames,
    }))
  }
}
