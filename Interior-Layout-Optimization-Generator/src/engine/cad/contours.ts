import { polygonArea, type Point, type Rect } from '../model'
import { distance } from '../geometry'

export function bounds(points: Point[]): Rect {
  let x = Infinity,
    y = Infinity,
    x2 = -Infinity,
    y2 = -Infinity
  for (const p of points) {
    x = Math.min(x, p.x)
    y = Math.min(y, p.y)
    x2 = Math.max(x2, p.x)
    y2 = Math.max(y2, p.y)
  }
  return { x, y, w: x2 - x, h: y2 - y }
}
export function rectangle({ x, y, w, h }: Rect): Point[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
}
export function simplify(points: Point[]) {
  const clean = points.filter((p, i) => i === 0 || distance(p, points[i - 1]) > 0.05)
  if (clean.length > 1 && distance(clean[0], clean[clean.length - 1]) < 0.6) clean.pop()
  return clean.filter((b, i) => {
    const a = clean[(i + clean.length - 1) % clean.length],
      c = clean[(i + 1) % clean.length]
    return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) > 0.01
  })
}
export interface Segment {
  a: Point
  b: Point
}
export const segments = (points: Point[], closed: boolean): Segment[] =>
  points.slice(0, closed ? undefined : -1).map((a, i) => ({ a, b: points[(i + 1) % points.length] }))

// Snap endpoints within 1 cm. Walk each directed half-edge once in angular order;
// the outer walk survives internal dividing lines and reversed DXF LINE directions.
export function traceLoops(edges: Segment[]) {
  const points: Point[] = [],
    buckets = new Map<string, number>(),
    graph = new Map<number, Set<number>>()
  function vertex(p: Point) {
    const x = Math.round(p.x),
      y = Math.round(p.y)
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++) {
        const n = buckets.get(i + ',' + j)
        if (n !== undefined && distance(p, points[n]) <= 1) return n
      }
    const n = points.push(p) - 1
    buckets.set(x + ',' + y, n)
    graph.set(n, new Set())
    return n
  }
  for (const { a, b } of edges) {
    const u = vertex(a),
      v = vertex(b)
    if (u !== v) {
      graph.get(u)!.add(v)
      graph.get(v)!.add(u)
    }
  }
  const leaves = [...graph.keys()].filter((i) => graph.get(i)!.size < 2)
  for (const i of leaves) {
    for (const n of graph.get(i)!) {
      const links = graph.get(n)!
      links.delete(i)
      if (links.size === 1) leaves.push(n)
    }
    graph.get(i)!.clear()
  }
  const sorted = points.map((p, i) => {
    const angle = (j: number) => Math.atan2(points[j].y - p.y, points[j].x - p.x)
    return [...graph.get(i)!].sort((a, b) => angle(a) - angle(b))
  })
  const visited = new Set<number>(),
    out: Point[][] = []
  const key = (a: number, b: number) => a * points.length + b
  for (let i = 0; i < points.length; i++)
    for (const j of sorted[i]) {
      if (visited.has(key(i, j))) continue
      let a = i,
        b = j
      const ring: Point[] = []
      while (!visited.has(key(a, b))) {
        visited.add(key(a, b))
        ring.push(points[a])
        const around = sorted[b]
        const next = around[(around.indexOf(a) + 1) % around.length]
        a = b
        b = next
      }
      if (
        a === i &&
        b === j &&
        ring.length >= 3 &&
        ring.length <= 4096 &&
        new Set(ring).size === ring.length
      ) {
        const loop = simplify(ring)
        if (loop.length > 2 && polygonArea(loop) > 20) out.push(loop)
      }
    }
  return out
}
