import {
  bottom,
  center,
  clamp,
  isBed,
  isOpen,
  polygonArea,
  right,
  type Boundary,
  type Feature,
  type Kind,
  type Point,
  type Rect,
  type Room,
} from './model'

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const between = (a: Rect, b: Rect) => distance(center(a), center(b)) / 100
export const intersect = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y))
// Clip even concave CAD footprints against an axis-aligned query box. Checking
// only four corners misses notches that cut through the middle of a room.
export function clippedArea(points: Point[], r: Rect) {
  let polygon = points
  for (const [axis, edge, sign] of [
    ['x', r.x, 1],
    ['x', right(r), -1],
    ['y', r.y, 1],
    ['y', bottom(r), -1],
  ] as const) {
    const next: Point[] = []
    polygon.forEach((p, i) => {
      const prev = polygon[(i + polygon.length - 1) % polygon.length]
      const a = (prev[axis] - edge) * sign >= 0,
        b = (p[axis] - edge) * sign >= 0
      if (a !== b) {
        const t = (edge - prev[axis]) / (p[axis] - prev[axis])
        next.push({ x: prev.x + t * (p.x - prev.x), y: prev.y + t * (p.y - prev.y) })
      }
      if (b) next.push(p)
    })
    polygon = next
  }
  return polygon.length >= 3 ? polygonArea(polygon) : 0
}
export function featureArea(f: Feature, r?: Rect) {
  if (f.profile) {
    const shape = f.profile.map((q) => ({ x: f.x + q.x * f.w, y: f.y + q.y * f.h }))
    return r ? clippedArea(shape, r) : polygonArea(shape)
  }
  return r ? intersect(f, r) : f.w * f.h * (f.circle ? Math.PI / 4 : 1)
}
export const inside = (r: Rect, b: Boundary) =>
  (!b.polygon || Math.abs(clippedArea(b.polygon, r) - r.w * r.h) < 0.01) &&
  r.x >= 0 &&
  r.y >= 0 &&
  right(r) <= b.w &&
  (bottom(r) <= b.h ||
    (r.x >= b.extension.x && right(r) <= b.extension.x + b.extension.w && bottom(r) <= b.h + b.extension.h))
export function outline(b: Boundary) {
  if (b.polygon) return 'M' + b.polygon.map((p) => p.x + ',' + p.y).join('L') + 'Z'
  const { w, h, extension: e } = b
  return `M0 0H${w}V${h}` + (e.h ? `H${e.x + e.w}v${e.h}H${e.x}v-${e.h}` : '') + 'H0Z'
}

// Collinear shared edges form the adjacency graph, wall openings and route graph.
export interface Edge {
  horizontal: boolean
  at: number
  from: number
  to: number
  sign: number
}
export interface Link extends Edge {
  a: Room
  b: Room
  style: 'open' | 'slide' | 'door'
}
export const edgeRect = (e: Edge, width: number): Rect =>
  e.horizontal
    ? { x: e.from, y: e.at - width / 2, w: e.to - e.from, h: width }
    : { x: e.at - width / 2, y: e.from, w: width, h: e.to - e.from }
export const swing = (e: Edge): Rect => {
  const size = e.to - e.from
  return edgeRect({ ...e, at: e.at + (e.sign * size) / 2 }, size)
}
export function shared(a: Rect, b: Rect): Edge | undefined {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  const x2 = Math.min(right(a), right(b)),
    y2 = Math.min(bottom(a), bottom(b))
  if (x2 > x && y2 === y) return { horizontal: true, at: y, from: x, to: x2, sign: a.y === y ? 1 : -1 }
  if (y2 > y && x2 === x) return { horizontal: false, at: x, from: y, to: y2, sign: a.x === x ? 1 : -1 }
}
export const asEdge = (f: Feature, b: Boundary): Edge => {
  const e =
    f.w >= f.h
      ? { horizontal: true, at: f.y, from: f.x, to: right(f), sign: f.y === 0 ? 1 : -1 }
      : {
          horizontal: false,
          at: f.x,
          from: f.y,
          to: bottom(f),
          sign: f.x === 0 || f.x === b.extension.x ? 1 : -1,
        }
  if (b.polygon) {
    const edge = shellEdges(b).find(
      (o) => o.horizontal === e.horizontal && o.at === e.at && o.from <= e.from && o.to >= e.to,
    )
    if (edge) e.sign = edge.sign
  }
  return e
}
export function overlapEdge(a: Rect, e: Edge) {
  const h = e.horizontal
  if (e.at !== (h ? a.y : a.x) && e.at !== (h ? bottom(a) : right(a))) return 0
  return Math.max(0, Math.min(e.to, h ? right(a) : bottom(a)) - Math.max(e.from, h ? a.x : a.y))
}
export function shellEdges(b: Boundary): Edge[] {
  const polygon = b.polygon
  if (polygon) {
    const sign = Math.sign(
      polygon.reduce((s, p, i) => {
        const q = polygon[(i + 1) % polygon.length]
        return s + p.x * q.y - p.y * q.x
      }, 0),
    )
    return polygon.flatMap((p, i) => {
      const q = polygon[(i + 1) % polygon.length],
        horizontal = p.y === q.y
      if (!horizontal && p.x !== q.x) return []
      const a = horizontal ? p.x : p.y,
        b = horizontal ? q.x : q.y
      return [
        {
          horizontal,
          from: Math.min(a, b),
          to: Math.max(a, b),
          at: horizontal ? p.y : p.x,
          sign: sign * Math.sign(b - a) * (horizontal ? 1 : -1),
        },
      ]
    })
  }
  const { w, h, extension: e } = b
  const hEdge = (at: number, from: number, to: number, sign: number) => ({
    horizontal: true,
    at,
    from,
    to,
    sign,
  })
  const vEdge = (at: number, from: number, to: number, sign: number) => ({
    horizontal: false,
    at,
    from,
    to,
    sign,
  })
  return [
    hEdge(0, 0, w, 1),
    vEdge(0, 0, h, 1),
    vEdge(w, 0, h, -1),
    ...(e.h
      ? [
          hEdge(h, 0, e.x, -1),
          hEdge(h, e.x + e.w, w, -1),
          hEdge(h + e.h, e.x, e.x + e.w, -1),
          vEdge(e.x, h, h + e.h, 1),
          vEdge(e.x + e.w, h, h + e.h, -1),
        ]
      : [hEdge(h, 0, w, -1)]),
  ]
}
export function snapFeature(f: Feature, b: Boundary, cursor = center(f)): Feature {
  if (f.type === 'door') {
    const w = f.w >= f.h ? clamp(f.w, 15, b.w) : 0,
      h = w ? 0 : clamp(f.h, 15, b.h)
    return { ...f, w, h, x: clamp(f.x, 0, b.w - w), y: clamp(f.y, 0, b.h - h) }
  }
  if (!['window', 'main', 'secondary'].includes(f.type)) {
    const min = f.sourceLayer ? 1 : 5
    const w = clamp(f.w, min, b.w),
      h = clamp(f.h, min, b.h)
    return { ...f, w, h, x: clamp(f.x, 0, b.w - w), y: clamp(f.y, 0, b.h + b.extension.h - h) }
  }
  const len = Math.max(f.w, f.h, 45)
  const possible = shellEdges(b)
    .filter((e) => e.to - e.from >= 45)
    .map((e) => {
      const n = Math.min(len, e.to - e.from)
      const p = e.horizontal ? cursor.x : cursor.y
      const start = Math.round(clamp(p - n / 2, e.from, e.to - n))
      const r = edgeRect({ ...e, from: start, to: start + n }, 0)
      return { r, d: distance(center(r), cursor) }
    })
    .sort((a, c) => a.d - c.d)
  return possible.length
    ? { ...f, ...possible[0].r }
    : { ...f, x: clamp(f.x, 0, b.w - f.w), y: clamp(f.y, 0, b.h - f.h) }
}
export function connections(rooms: Room[], cadFeatures?: Feature[]): Link[] {
  const obstructions = cadFeatures?.filter(
    (f) => !f.movable && ['column', 'shaft', 'void', 'wall'].includes(f.type),
  )
  const links: Link[] = []
  for (const a of rooms) {
    const contacts = rooms.flatMap((b) => {
      const edge = shared(a, b)
      return edge && edge.to - edge.from >= 75 ? [{ ...edge, a, b }] : []
    })
    if (isOpen(a.type)) {
      contacts.forEach((e) => {
        if (isOpen(e.b.type) && e.a.id < e.b.id) links.push({ ...e, style: 'open' })
      })
      continue
    }
    const prefer: Kind[] =
      a.type === 'ensuite'
        ? ['master', 'hall', 'foyer', 'living']
        : a.type === 'kitchen'
          ? ['dining', 'living', 'foyer', 'hall']
          : a.type === 'balcony'
            ? ['living', 'dining', 'hall', 'study', 'laundry', 'master', 'bed', 'kitchen', 'store']
            : a.type === 'bath'
              ? ['hall', 'living', 'dining', 'foyer']
              : ['hall', 'foyer', 'living', 'dining']
    const edge = contacts
      .filter((e) => prefer.includes(e.b.type))
      .sort(
        (a, b) => prefer.indexOf(a.b.type) - prefer.indexOf(b.b.type) || b.to - b.from - (a.to - a.from),
      )[0]
    if (!edge) continue
    const len = edge.to - edge.from
    const sliding = a.type === 'balcony' || a.type === 'kitchen'
    const size = sliding
      ? Math.min(len - 16, Math.max(78, len * (a.type === 'balcony' ? 0.86 : 0.62)))
      : Math.min(85, len - 10)
    const end = isBed(a.type) && a.x === 0
    const margin = Math.min(end ? 57 : 18, (len - size) / 2)
    const from = sliding
      ? (edge.to + edge.from - size) / 2
      : end
        ? edge.to - size - margin
        : edge.from + margin
    const opening: Link = { ...edge, from, to: from + size, style: sliding ? 'slide' : 'door' }
    if (obstructions?.length && !sliding) {
      // Search the same wall for a clear swing before reporting an unavoidable collision.
      const free = (slot: Edge) =>
        !obstructions.some(
          (f) => featureArea(f, swing(slot)) > 220 || featureArea(f, edgeRect(slot, 12)) > 500,
        )
      if (!free(opening)) {
        const count = Math.ceil((len - size) / 10)
        for (let j = 1; j <= count; j++) {
          const start = clamp(from + (end ? -1 : 1) * j * 10, edge.from + 5, edge.to - size - 5)
          const slot = { ...opening, from: start, to: start + size }
          if (free(slot)) {
            Object.assign(opening, slot)
            break
          }
        }
      }
    }
    links.push(opening)
  }
  return links
}
export function reachable(rooms: Room[], links: Link[], start: Edge, canCross: (room: Room) => boolean) {
  const reached = new Set(rooms.filter((r) => overlapEdge(r, start) >= 65).map((r) => r.id))
  let changed = true
  while (changed) {
    changed = false
    for (const { a, b } of links) {
      if (reached.has(a.id) === reached.has(b.id)) continue
      const [origin, target] = reached.has(a.id) ? [a, b] : [b, a]
      if (canCross(origin)) {
        reached.add(target.id)
        changed = true
      }
    }
  }
  return reached
}

/** A schematic trip crosses the exact openings used by the accessibility check. */
export function trip(start: Room, end: Room, links: Link[], canCross: (r: Room) => boolean): Point[] {
  const queue: { room: Room; points: Point[] }[] = [{ room: start, points: [center(start)] }]
  const seen = new Set([start.id])
  for (const { room, points } of queue) {
    if (room === end) return [...points, center(end)]
    if (room !== start && !canCross(room)) continue
    for (const link of links) {
      const next = link.a === room ? link.b : link.b === room ? link.a : null
      if (!next || seen.has(next.id)) continue
      const portal = center(edgeRect(link, 0))
      const last = points[points.length - 1]
      // Dogleg within a room before crossing a wall, rather than drawing through the wall.
      const turn = link.horizontal ? { x: portal.x, y: last.y } : { x: last.x, y: portal.y }
      const path =
        distance(last, turn) > 15 && distance(turn, portal) > 15
          ? [...points, turn, portal]
          : [...points, portal]
      seen.add(next.id)
      queue.push({ room: next, points: path })
    }
  }
  return []
}
// The editor stores rectangular rooms. For a sketch with a notch or bevel, search for the
// largest fully contained subrectangle on a small grid aligned with the sketch vertices.
// Leave the leftover strips unassigned rather than counting them as floor space twice.
export function fitSketchRoom(room: Room, boundary: Boundary): Room[] {
  const poly = boundary.polygon
  if (!poly || room.locked || inside(room, boundary)) return [room]
  if (clippedArea(poly, room) < 100) return []
  const cuts = (start: number, size: number, axis: 'x' | 'y') => {
    const step = Array.from({ length: 9 }, (_, i) => start + Math.round((size * (i + 1)) / 10))
    const vertices = poly
      .map((p) => p[axis])
      .filter((t) => t > start && t < start + size)
      .slice(0, 24)
    return [...new Set([start, ...step, ...vertices, start + size])].sort((a, b) => a - b)
  }
  const xs = cuts(room.x, room.w, 'x'),
    ys = cuts(room.y, room.h, 'y')
  let best: Room | undefined,
    largest = 0
  const first = Array<number>(xs.length - 1).fill(0)
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const cell = { x: xs[i], y: ys[j], w: xs[i + 1] - xs[i], h: ys[j + 1] - ys[j] }
      if (!inside(cell, boundary)) {
        first[i] = j + 1
        continue
      }
      let start = 0
      for (let k = i; k >= 0; k--) {
        start = Math.max(start, first[k])
        if (start > j) break
        const w = xs[i + 1] - xs[k],
          h = ys[j + 1] - ys[start]
        if (w < 30 || h < 30 || w * h <= largest) continue
        const candidate = { ...room, x: xs[k], y: ys[start], w, h }
        if (inside(candidate, boundary)) {
          largest = w * h
          best = candidate
        }
      }
    }
  }
  return best ? [best] : []
}
