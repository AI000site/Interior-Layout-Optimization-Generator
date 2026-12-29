import { bounds, rectangle, type Segment } from '../cad/contours'
import { distance } from '../geometry'
import { clamp, polygonArea, type Point } from '../model'
import { findCandidates, infer } from './strokes'
import weights from './ink-model.json'

export interface SketchLines {
  polygon: Point[]
  walls: Segment[]
  status: 'closed' | 'estimated' | 'empty'
  letterMask: Uint8Array
  count: number
}
export interface Raster {
  gray: Uint8Array
  w: number
  h: number
}
function integral(data: Uint8Array, w: number, h: number) {
  const stride = w + 1,
    ii = new Uint32Array(stride * (h + 1))
  for (let y = 0; y < h; y++) {
    let sum = 0
    for (let x = 0; x < w; x++) {
      sum += data[y * w + x]
      ii[(y + 1) * stride + x + 1] = ii[y * stride + x + 1] + sum
    }
  }
  return (x: number, y: number, r: number) => {
    const x1 = Math.max(0, x - r),
      y1 = Math.max(0, y - r),
      x2 = Math.min(w, x + r + 1),
      y2 = Math.min(h, y + r + 1)
    return ii[y2 * stride + x2] - ii[y1 * stride + x2] - ii[y2 * stride + x1] + ii[y1 * stride + x1]
  }
}
function localInk({ gray, w, h }: Raster) {
  const mask = new Uint8Array(w * h),
    sum = integral(gray, w, h),
    r = Math.max(9, Math.round(0.035 * Math.min(w, h)))
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const n = (Math.min(w, x + r + 1) - Math.max(0, x - r)) * (Math.min(h, y + r + 1) - Math.max(0, y - r))
      const i = y * w + x
      if (gray[i] < (sum(x, y, r) / n) * 0.89 - 5) mask[i] = 1
    }
  return mask
}
function morph(data: Uint8Array, w: number, h: number, r: number, expand: boolean) {
  const sum = integral(data, w, h),
    out = new Uint8Array(w * h),
    threshold = expand ? 1 : (2 * r + 1) ** 2
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) if (sum(x, y, r) >= threshold) out[y * w + x] = 1
  return out
}
// The same flood fill is used for text components, exterior background and the largest enclosed region.
function fill(mask: Uint8Array, w: number, seed: number, queue: Int32Array, from: number, to: number) {
  let end = 1
  queue[0] = seed
  mask[seed] = to
  for (let i = 0; i < end; i++) {
    const p = queue[i],
      x = p % w
    if (x > 0 && mask[p - 1] === from) {
      mask[p - 1] = to
      queue[end++] = p - 1
    }
    if (x < w - 1 && mask[p + 1] === from) {
      mask[p + 1] = to
      queue[end++] = p + 1
    }
    if (mask[p - w] === from) {
      mask[p - w] = to
      queue[end++] = p - w
    }
    if (mask[p + w] === from) {
      mask[p + w] = to
      queue[end++] = p + w
    }
  }
  return end
}
function separate(ink: Uint8Array, w: number, h: number, queue: Int32Array) {
  const strokes = new Uint8Array(ink.length),
    letters = new Uint8Array(ink.length)
  const limit = Math.min(w, h) * 0.105
  for (let seed = 0; seed < ink.length; seed++) {
    if (ink[seed] !== 1) continue
    const n = fill(ink, w, seed, queue, 1, 2)
    if (n < 4) continue
    let x1 = w,
      x2 = 0,
      y1 = h,
      y2 = 0
    for (let j = 0; j < n; j++) {
      const i = queue[j],
        x = i % w,
        y = Math.floor(i / w)
      x1 = Math.min(x, x1)
      x2 = Math.max(x, x2)
      y1 = Math.min(y, y1)
      y2 = Math.max(y, y2)
    }
    const line = Math.max(x2 - x1, y2 - y1) > limit
    const dst = line ? strokes : letters
    for (let j = 0; j < n; j++) dst[queue[j]] = 1
  }
  return { strokes, letters }
}
function lineDistance(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1), 0, 1)
  return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t)
}
function simplifyChain(points: Point[], accuracy: number, depth = 0): Point[] {
  const a = points[0],
    b = points[points.length - 1]
  let cut = 0,
    largest = accuracy
  for (let i = 1; i < points.length - 1; i++) {
    const d = lineDistance(points[i], a, b)
    if (d > largest) {
      cut = i
      largest = d
    }
  }
  if (cut === 0 || depth > 20) return [a, b]
  return [
    ...simplifyChain(points.slice(0, cut + 1), accuracy, depth + 1).slice(0, -1),
    ...simplifyChain(points.slice(cut), accuracy, depth + 1),
  ]
}
function contour(strokes: Uint8Array, w: number, h: number, r: number, queue: Int32Array) {
  const expanded = morph(strokes, w, h, r, true)
  fill(expanded, w, 0, queue, 0, 2)
  for (let k = 0; k < expanded.length; k++) expanded[k] = expanded[k] === 2 ? 0 : 1
  const closed = morph(expanded, w, h, r + Math.max(2, Math.round(Math.min(w, h) * 0.005)), false)
  let max = 0,
    seed = -1
  for (let k = 0; k < closed.length; k++)
    if (closed[k] === 1) {
      const n = fill(closed, w, k, queue, 1, 2)
      if (n > max) {
        max = n
        seed = k
      }
    }
  if (max < w * h * 0.042) return []
  const n = fill(closed, w, seed, queue, 2, 3)
  // Oriented pixel edges form a clockwise ring in screen coordinates.
  const edges = new Map<number, number>()
  for (let j = 0; j < n; j++) {
    const i = queue[j]
    if (closed[i - w] !== 3) edges.set(i, i + 1)
    if (closed[i + 1] !== 3) edges.set(i + 1, i + w + 1)
    if (closed[i + w] !== 3) edges.set(i + w + 1, i + w)
    if (closed[i - 1] !== 3) edges.set(i + w, i)
  }
  const pts: Point[] = []
  let pt = seed
  while (edges.has(pt)) {
    pts.push({ x: pt % w, y: Math.floor(pt / w) })
    const next = edges.get(pt)!
    edges.delete(pt)
    pt = next
  }
  if (pts.length < 10 || pt !== seed) return []
  const start = pts.reduce((best, p, i) => (p.x + p.y < pts[best].x + pts[best].y ? i : best), 0)
  const ring = pts.slice(start).concat(pts.slice(0, start))
  const split = ring.reduce((k, p, i) => (distance(ring[0], p) > distance(ring[0], ring[k]) ? i : k), 0)
  const tolerance = Math.max(4, Math.min(w, h) * 0.019)
  return [
    ...simplifyChain(ring.slice(0, split + 1), tolerance).slice(0, -1),
    ...simplifyChain([...ring.slice(split), ring[0]], tolerance).slice(0, -1),
  ]
}
export function straighten(points: Point[], degrees = 5) {
  const result = points.map((p) => ({ ...p }))
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length,
      a = points[i],
      b = points[j]
    const tolerance = Math.sin((degrees * Math.PI) / 180) * distance(a, b)
    if (Math.abs(a.x - b.x) < tolerance) result[i].x = result[j].x = Math.round((a.x + b.x) / 2)
    if (Math.abs(a.y - b.y) < tolerance) result[i].y = result[j].y = Math.round((a.y + b.y) / 2)
  }
  return result
}
export function inPolygon(p: Point, ring: Point[]) {
  let inside = false
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
export function analyzeSketch(image: Raster): SketchLines {
  const { w, h } = image,
    queue = new Int32Array(w * h),
    size = Math.min(w, h)
  const { strokes, letters } = separate(localInk(image), w, h, queue)
  const candidates = findCandidates(strokes, w, h).map((c) => ({ ...c, score: infer(c.features, weights) }))
  const structural = candidates.filter((c) => c.score > 0.52)
  // Fill small breaks only on strokes classified as likely walls, not on dimension rules.
  for (const { a, b, vertical } of structural) {
    for (let i = 0; i <= distance(a, b); i++)
      strokes[(a.y + (vertical ? i : 0)) * w + a.x + (vertical ? 0 : i)] = 1
  }
  let polygon: Point[] = []
  for (const radius of [0.011, 0.026, 0.047]) {
    const poly = contour(strokes, w, h, Math.max(2, Math.round(radius * size)), queue)
    if (poly.length >= 3 && poly.length <= 36 && polygonArea(poly) > polygonArea(polygon) * 1.12)
      polygon = poly
    if (polygonArea(polygon) > 0.28 * w * h) break
  }
  let status: SketchLines['status'] = 'closed'
  if (polygon.length < 3) {
    const box = bounds(structural.flatMap((c) => [c.a, c.b]))
    if (structural.length >= 3 && box.w > 0.2 * w && box.h > 0.2 * h) {
      polygon = rectangle(box)
      status = 'estimated'
    } else status = 'empty'
  }
  polygon = straighten(polygon)
  // Inside a verified shell even a thin segment ending at a T-junction is plausible.
  const walls = candidates
    .filter(({ a, b, features, score }) => {
      if (
        score <= 0.52 &&
        !(features[1] > 0.87 && features[2] > 0.24 && (features[4] >= 0.3 || features[5] >= 0.33))
      )
        return false
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      return (
        inPolygon(m, polygon) &&
        polygon.every((pt, i) => lineDistance(m, pt, polygon[(i + 1) % polygon.length]) > size * 0.032)
      )
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 60)
    .map(({ a, b }) => ({ a, b }))
  return { polygon, walls, status, letterMask: letters, count: structural.length }
}
