import type { Segment } from '../cad/contours'

export interface Candidate extends Segment {
  features: number[]
  vertical: boolean
}
export interface Model {
  hidden: number[][]
  output: number[]
}
const dot = (v: number[], weights: number[]) => v.reduce((s, x, i) => s + x * weights[i], weights[v.length])
export function infer(input: number[], model: Model) {
  const h = model.hidden.map((row) => Math.tanh(dot(input, row)))
  return 1 / (1 + Math.exp(-dot(h, model.output)))
}

// Collect long runs in overlapping bands rather than requiring perfectly straight ink.
// Features are scale-free: length, coverage, stroke weight, junctions and position.
export function findCandidates(mask: Uint8Array, w: number, h: number) {
  const size = Math.min(w, h),
    band = Math.max(2, Math.round(size * 0.009)),
    gap = Math.round(size * 0.019)
  const found: Candidate[] = []
  for (const vertical of [false, true]) {
    const length = vertical ? h : w,
      depth = vertical ? w : h
    const idx = (x: number, y: number) => (vertical ? x * w + y : y * w + x)
    for (let level = 0; level < depth; level += band) {
      let first = -1,
        last = 0,
        pixels = 0,
        hits = 0,
        sum = 0
      function flush() {
        if (first < 0 || last - first < size * 0.055 || hits / (last - first + 1) < 0.72) return
        const at = Math.round(sum / pixels),
          span = last - first + 1
        const near = found.find(
          (f) =>
            f.vertical === vertical &&
            Math.abs((vertical ? f.a.x : f.a.y) - at) < band * 1.9 &&
            Math.min(last, vertical ? f.b.y : f.b.x) - Math.max(first, vertical ? f.a.y : f.a.x) >
              0.68 * Math.min(span, vertical ? f.b.y - f.a.y : f.b.x - f.a.x),
        )
        if (
          near &&
          near.features[0] >= span / length &&
          near.features[2] >= Math.min(1, pixels / hits / (band * 1.4))
        )
          return
        const reaches = (position: number) => {
          let n = 0
          for (const sign of [-1, 1]) {
            for (let q = 2; q <= 6; q += 2) {
              const y = at + sign * q * band
              if (y < 0 || y >= depth) continue
              for (
                let x = Math.max(0, position - 2 * band);
                x < Math.min(length, position + 2 * band + 1);
                x++
              )
                if (mask[idx(x, y)]) {
                  n++
                  break
                }
            }
          }
          return n / 6
        }
        const start = reaches(first),
          end = reaches(last)
        let joints = 0
        for (let t = first + band * 3; t < last - band * 3; t += band * 3) if (reaches(t) > 0.3) joints++
        const features = [
          span / length,
          hits / span,
          Math.min(1, pixels / hits / (band * 1.4)),
          Math.min(start, end),
          Math.max(start, end),
          Math.min(1, joints / 3),
          (Math.min(at, depth - at) / depth) * 2,
        ]
        const a = vertical ? { x: at, y: first } : { x: first, y: at },
          b = vertical ? { x: at, y: last } : { x: last, y: at }
        const c = { a, b, vertical, features }
        if (near) {
          if (near.features[0] + near.features[2] * 0.24 < features[0] + features[2] * 0.24)
            Object.assign(near, c)
        } else found.push(c)
      }
      for (let x = 0; x <= length; x++) {
        let count = 0,
          total = 0
        if (x < length)
          for (let y = Math.max(0, level - band); y < Math.min(depth, level + band + 1); y++)
            if (mask[idx(x, y)]) {
              count++
              total += y
            }
        if (count) {
          if (first === -1) first = x
          last = x
          pixels += count
          sum += total
          hits++
        } else if (first !== -1 && (x - last > gap || x === length)) {
          flush()
          first = -1
          sum = pixels = hits = 0
        }
      }
    }
  }
  return found
}
