import { bounds, type Segment } from '../cad/contours'
import { distance } from '../geometry'
import { clamp, ids, polygonArea, type Project, type Point, type Feature, type Boundary } from '../model'
import { inPolygon } from './vision'

export const scales = { mm: 0.1, cm: 1, m: 100 }
export type Unit = keyof typeof scales
export interface Measures {
  width: string
  depth: string
  unit: Unit
  corner: number
  angle: string
  referenceArea: string
  referenceLength: string
}
export interface Verification {
  boundary?: Boundary
  points: Point[]
  angles: number[]
  lengths: number[]
  error: string
  warning: string
  area?: number
}
export const defaultMeasures: Measures = {
  width: '',
  depth: '',
  unit: 'mm',
  corner: 0,
  angle: '',
  referenceArea: '',
  referenceLength: '',
}
export const rounded = (v: number) => Math.round(v * 1000) / 1000
export function angleAt(points: Point[], index: number) {
  const n = points.length
  if (n < 3) return 0
  const a = points[(index + n - 1) % n],
    b = points[index],
    c = points[(index + 1) % n]
  const sign = Math.sign(
    points.reduce((s, p, i) => {
      const q = points[(i + 1) % n]
      return s + p.x * q.y - p.y * q.x
    }, 0),
  )
  const diff = (Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(c.y - b.y, c.x - b.x)) * sign
  return ((diff * 180) / Math.PI + 360) % 360
}
function turns(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}
function overlaps(a: Point, b: Point, c: Point, d: Point) {
  for (const k of ['x', 'y'] as const)
    if (Math.min(a[k], b[k]) > Math.max(c[k], d[k]) || Math.min(c[k], d[k]) > Math.max(a[k], b[k]))
      return false
  return turns(a, b, c) * turns(a, b, d) <= 0 && turns(c, d, a) * turns(c, d, b) <= 0
}
export function validRing(points: Point[]) {
  const n = points.length
  if (n < 3 || n > 64 || points.some((p) => !Number.isFinite(p.x + p.y))) return false
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n]
    if (distance(a, b) < 0.01) return false
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (overlaps(a, b, points[j], points[(j + 1) % n])) return false
    }
  }
  return polygonArea(points) > 0
}
export function scaledPoint(p: Point, ring: Point[], width: number, depth: number) {
  const box = bounds(ring)
  return { x: rounded(((p.x - box.x) * width) / box.w), y: rounded(((p.y - box.y) * depth) / box.h) }
}
export function isRectangle(ring: Point[]) {
  const box = bounds(ring)
  return ring.length === 4 && Math.abs(polygonArea(ring) - box.w * box.h) < 1e-5
}
export function verify(ring: Point[], m: Measures): Verification {
  const invalid = (error: string): Verification => ({
    points: [],
    angles: [],
    lengths: [],
    error,
    warning: '',
  })
  if (ring.length < 3) return invalid('请依次描出至少 3 个外框角点并闭合。')
  if (!validRing(ring)) return invalid('外框交叉、重合或退化，请调整角点后再校准。')
  if (!m.width.trim() || !m.depth.trim())
    return invalid('请填写两个方向的实测总尺寸。不能通过像素推算真实面积。')
  const w = rounded(Number(m.width) * scales[m.unit]),
    h = rounded(Number(m.depth) * scales[m.unit])
  if (!Number.isFinite(w + h) || w < 150 || h < 150 || w > 5000 || h > 5000)
    return invalid('总宽、总深应分别在 1.5–50 m 内，请检查数字和单位。')
  const points = ring.map((p) => scaledPoint(p, ring, w, h))
  const sizes = points.map((p, i) => distance(p, points[(i + 1) % points.length]))
  if (!validRing(points) || Math.min(...sizes) < 5)
    return invalid('外框有重合或不足 5 cm 的短边，请合并相邻点。')
  const angles = points.map((_, i) => angleAt(points, i))
  if (angles.some((n) => n < 5 || n > 355)) return invalid('存在异常尖角，请检查轮廓顺序。')
  const area = polygonArea(points) / 10000
  if (area < 1) return invalid('校准后面积不足 1 ㎡，请检查单位。')
  const box = bounds(ring),
    ratio = w / box.w / (h / box.h)
  const warning =
    Math.max(ratio, 1 / ratio) > 1.1
      ? '横纵比例相差超过 10%，草图可能未按比例绘制或存在透视。已按两个方向分别缩放，请核对各段尺寸。'
      : ''
  let error = ''
  const check = Number(m.angle)
  if (!m.angle.trim() || !(check > 0 && check < 360) || !Number.isFinite(angles[m.corner]))
    error = '请选择校核角并填写实测内角，直角请填 90°。'
  else if (Math.abs(angles[m.corner] - check) > 2)
    error = `角点 ${m.corner + 1} 的计算内角为 ${angles[m.corner].toFixed(1)}°，与实测相差超过 2°。请调整外框或核对标注。`
  else if (!isRectangle(ring) && !m.referenceLength.trim() && !m.referenceArea.trim())
    error = '异形外框需要额外核对一条边长或已知外框面积，不能只用总宽和总深。'
  else if (
    m.referenceLength.trim() &&
    (!(Number(m.referenceLength) > 0) ||
      !Number.isFinite(Number(m.referenceLength)) ||
      Math.abs(sizes[m.corner] - Number(m.referenceLength) * scales[m.unit]) >
        Math.max(2, sizes[m.corner] * 0.01))
  )
    error = '校核边长与图形不符，请对照原图调整角点或实测值。'
  else if (
    m.referenceArea.trim() &&
    (!(Number(m.referenceArea) > 0) ||
      !Number.isFinite(Number(m.referenceArea)) ||
      Math.abs(area / Number(m.referenceArea) - 1) > 0.02)
  )
    error = '外框面积与复核面积不一致（允许偏差 2%）。请核对尺寸和凹凸边界。'
  const boundary: Boundary = { w, h, extension: { x: 0, w: 0, h: 0 }, polygon: points }
  return { boundary, points, angles, lengths: sizes, error, warning, area }
}
export function interiorWalls(segments: Segment[], ring: Point[], b: Boundary) {
  const features: Feature[] = []
  for (const { a, b: end } of segments) {
    const start = scaledPoint(a, ring, b.w, b.h),
      last = scaledPoint(end, ring, b.w, b.h)
    const len = distance(start, last)
    if (len < 15 || !inPolygon({ x: (a.x + end.x) / 2, y: (a.y + end.y) / 2 }, ring)) continue
    const dx = ((last.y - start.y) * 6) / len,
      dy = ((start.x - last.x) * 6) / len
    const pts = [
      { x: start.x + dx, y: start.y + dy },
      { x: last.x + dx, y: last.y + dy },
      { x: last.x - dx, y: last.y - dy },
      { x: start.x - dx, y: start.y - dy },
    ].map((p) => ({ x: clamp(Math.round(p.x), 0, b.w), y: clamp(Math.round(p.y), 0, b.h) }))
    const box = bounds(pts)
    if (box.w < 1 || box.h < 1 || polygonArea(pts) < 1) continue
    const profile = pts.map((q) => ({ x: (q.x - box.x) / box.w, y: (q.y - box.y) / box.h }))
    features.push({
      ...box,
      id: `ink-${features.length + 1}`,
      type: 'wall',
      movable: true,
      sourceLayer: '手绘参考墙',
      ...(Math.abs(dx * dy) > 0.01 ? { profile } : {}),
    })
  }
  return features
}
export function sketchProject(
  p: Project,
  fileName: string,
  ring: Point[],
  walls: Segment[],
  m: Measures,
  confirmed: boolean,
): Project {
  const v = verify(ring, m)
  if (!confirmed || v.error || !v.boundary) throw Error(v.error || '请先复核并确认实测尺寸。')
  const boundary = v.boundary,
    features = interiorWalls(walls, ring, boundary)
  return {
    version: 1,
    active: 'A',
    name: fileName.replace(/\.[^.]+$/, '').slice(0, 50) || '手绘住宅方案',
    seed: 0,
    constraints: [],
    requirements: p.requirements,
    weights: p.weights,
    boundary,
    features,
    cad: {
      fileName,
      format: 'Sketch',
      unit: m.unit,
      method: '手绘轮廓 · 已校准',
      pathCount: features.length + 1,
      calibration: {
        widthCm: boundary.w,
        depthCm: boundary.h,
        corner: m.corner,
        angle: Number(m.angle),
        ...(m.referenceArea ? { referenceArea: Number(m.referenceArea) } : {}),
        ...(m.referenceLength ? { edgeCm: Number(m.referenceLength) * scales[m.unit] } : {}),
      },
    },
    variants: ids.map((id) => ({ id, rooms: [], screen: id === 'B', revision: 0 })),
  }
}
