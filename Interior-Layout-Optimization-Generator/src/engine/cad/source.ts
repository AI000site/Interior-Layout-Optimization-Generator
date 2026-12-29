import type { Point } from '../model'

export type Vertex = Point & { bulge?: number }
export interface Stroke {
  points: Vertex[]
  closed: boolean
  kind: 'path' | 'circle' | 'arc'
  width?: number
}
export interface Reference {
  name: string
  origin: Point
  scaleX: number
  scaleY: number
  angle: number
  columns: number
  rows: number
  columnGap: number
  rowGap: number
}
export type Node = { layer: string } & (Stroke | Reference)
export interface Drawing {
  units: number
  model: Node[]
  blocks: Map<string, { base: Point; nodes: Node[] }>
  hidden: Set<string>
  skipped: number
}
export interface Path extends Stroke {
  layer: string
  block: string
  instance: number
}
export interface Source {
  paths: Path[]
  units: number
  skipped: number
  name: string
  format: 'DWG' | 'DXF'
}
export const MAX_BYTES = 32 * 1024 * 1024
export const TOO_LARGE = '图纸过于复杂，请只保留一个住宅单元的模型空间、清理无关图层后重试。'
export function drawing(): Drawing {
  return { units: 0, model: [], blocks: new Map(), hidden: new Set(), skipped: 0 }
}
export function arc(layer: string, c: Point, r: number, start = 0, end = 2 * Math.PI, full = true): Node {
  if (end < start) end += Math.PI * 2
  const count = full ? 32 : 12
  const points = Array.from({ length: full ? count : count + 1 }, (_, i) => {
    const theta = start + ((end - start) * i) / count
    return { x: c.x + r * Math.cos(theta), y: c.y + r * Math.sin(theta) }
  })
  return { layer, kind: full ? 'circle' : 'arc', closed: full, points }
}
function expandArcs(s: Stroke) {
  const points: Point[] = []
  for (let i = 0; i < s.points.length; i++) {
    const a = s.points[i],
      b = s.points[(i + 1) % s.points.length]
    points.push(a)
    if (!a.bulge || (!s.closed && i === s.points.length - 1)) continue
    const k = (1 / a.bulge - a.bulge) / 4
    const cx = (a.x + b.x) / 2 - (b.y - a.y) * k,
      cy = (a.y + b.y) / 2 + (b.x - a.x) * k
    const theta = 4 * Math.atan(a.bulge)
    for (let step = 1; step < 12; step++) {
      const cos = Math.cos((theta * step) / 12),
        sin = Math.sin((theta * step) / 12)
      points.push({
        x: cx + cos * (a.x - cx) - sin * (a.y - cy),
        y: cy + sin * (a.x - cx) + cos * (a.y - cy),
      })
    }
  }
  return points
}
// Resolve block base points, layer 0 inheritance, MINSERT arrays and nested, mirrored transforms.
export function flatten(doc: Drawing, name: string, format: Source['format']): Source {
  const paths: Path[] = []
  let skipped = doc.skipped,
    serial = 0,
    visits = 0,
    total = 0
  const chain = new Set<string>()
  function visit(nodes: Node[], map: (p: Point) => Point, parent = '0', block = '', instance = 0, scale = 1) {
    for (const node of nodes) {
      if (++visits > 150000) throw Error(TOO_LARGE)
      const layer = node.layer === '0' ? parent : node.layer
      if (doc.hidden.has(layer)) continue
      if ('name' in node) {
        const key = node.name.toUpperCase(),
          def = doc.blocks.get(key)
        if (!def || chain.has(key) || chain.size > 12) {
          skipped++
          continue
        }
        if (!Number.isFinite(node.rows * node.columns) || node.rows * node.columns > 5000)
          throw Error(TOO_LARGE)
        chain.add(key)
        const cos = Math.cos(node.angle),
          sin = Math.sin(node.angle)
        for (let row = 0; row < node.rows; row++)
          for (let col = 0; col < node.columns; col++) {
            const transform = (p: Point) => {
              const x = (p.x - def.base.x) * node.scaleX + col * node.columnGap,
                y = (p.y - def.base.y) * node.scaleY + row * node.rowGap
              return map({ x: node.origin.x + cos * x - sin * y, y: node.origin.y + sin * x + cos * y })
            }
            visit(def.nodes, transform, layer, node.name, ++serial, scale * Math.abs(node.scaleX))
          }
        chain.delete(key)
        continue
      }
      if (node.points.length > 12000) throw Error(TOO_LARGE)
      const pts = expandArcs(node).map(map)
      total += pts.length
      if (total > 350000 || paths.length >= 60000) throw Error(TOO_LARGE)
      if (pts.length < 2 || pts.some((p) => !Number.isFinite(p.x + p.y))) {
        skipped++
        continue
      }
      paths.push({
        layer,
        block,
        instance,
        points: pts,
        closed: node.closed,
        kind: node.kind,
        width: (node.width || 0) * scale,
      })
    }
  }
  visit(doc.model, (p) => p)
  if (!paths.length)
    throw Error('模型空间内没有可用的二维线段、轮廓或图块。请检查图层是否可见，或将代理对象分解后再导入。')
  return { paths, units: doc.units, skipped, name, format }
}
