import {
  activeVariant,
  area,
  bottom,
  catalog,
  clamp,
  defaultNeeds,
  defaultWeights,
  ids,
  gross,
  isOpen,
  right,
  spaces,
  weighted,
  type Boundary,
  type Constraint,
  type Feature,
  type ID,
  type Kind,
  type LayoutService,
  type Needs,
  type Project,
  type Rect,
  type Room,
  type Space,
  type Variant,
  type Weighted,
  type Weights,
} from './model'
import { fitSketchRoom, inside, intersect, shared, snapFeature } from './geometry'
import { evaluate } from './scoring'

// Largest-remainder apportionment keeps integer weights at exactly 100, including the 100/0 case.
export function setWeight(weights: Weights, k: Weighted, n: number) {
  n = clamp(Math.round(n), 0, 100)
  const rest = weighted.filter((i) => i !== k)
  const sum = rest.reduce((s, i) => s + weights[i], 0)
  const result = { ...weights, [k]: n }
  const fractions = rest
    .map((i) => {
      const exact = (100 - n) * (sum ? weights[i] / sum : 1 / rest.length)
      result[i] = Math.floor(exact)
      return { i, frac: exact - result[i] }
    })
    .sort((a, b) => b.frac - a.frac)
  const left = 100 - weighted.reduce((s, i) => s + result[i], 0)
  fractions.slice(0, left).forEach((f) => result[f.i]++)
  return result
}
export function parseIntent(text: string): Constraint[] {
  const tests: [RegExp, Constraint['type'], Kind, string, Kind?][] = [
    [/安静|隐私|隔音|私密|动静|远离/, 'quiet', 'master', '提高主卧隐私权重，远离会客区', 'living'],
    [
      /靠近餐厅|餐厨|厨餐|厨房.{0,8}(近|相邻|连通)|餐厅.{0,8}厨房/,
      'near',
      'kitchen',
      '厨房优先与餐厅相邻',
      'dining',
    ],
    [/正对|视线|屏风|遮挡|走廊/, 'screen', 'foyer', '增加视线遮挡，避免厨门直对卧室过道', 'hall'],
    [/采光|阳光|明亮|朝南|日照/, 'light', 'living', '提高采光权重，优先南向开窗'],
    [/客厅|宽敞|开敞|公共|大一点/, 'public', 'living', '扩大客餐厅活动空间', 'dining'],
    [/管线|管井|排水|节约|成本|湿区/, 'plumbing', 'kitchen', '集中厨卫，优先缩短管线', 'bath'],
    [/利用率|效率|浪费|紧凑/, 'efficiency', 'hall', '减少过道面积，提升空间效率'],
    [/家具|收纳|衣柜|摆放/, 'fit', 'master', '提高家具适配权重'],
  ]
  return tests
    .filter(([test]) => test.test(text))
    .map(([, type, sourceRoom, explanation, targetRoom]) => ({
      type,
      sourceRoom,
      targetRoom,
      explanation,
      priority: 2,
    }))
}
export function applyIntent(p: Project, constraints: Constraint[]): Project {
  let weights = p.weights
  const impact: Record<Constraint['type'], Weighted> = {
    quiet: 'privacy',
    near: 'access',
    screen: 'privacy',
    light: 'light',
    public: 'efficiency',
    plumbing: 'pipes',
    efficiency: 'efficiency',
    fit: 'furniture',
  }
  for (const c of constraints) {
    const k = impact[c.type]
    weights = setWeight(
      weights,
      k,
      Math.max(weights[k], Math.min(60, weights[k] + (c.type === 'screen' ? 6 : 14))),
    )
  }
  return { ...p, weights, constraints }
}
export const standardBoundary: Boundary = { w: 1340, h: 780, extension: { x: 280, w: 400, h: 135 } }
export function featuresFor(b: Boundary): Feature[] {
  const items: [Feature['type'], number, number, number, number][] = [
    ['main', 345, 0, 100, 0],
    ['window', 66, 0, 178, 0],
    ['window', 525, 0, 106, 0],
    ['window', 738, 0, 205, 0],
    ['window', 1075, 0, 205, 0],
    ['window', 0, 390, 0, 205],
    ['window', 1340, 350, 0, 75],
    ['window', 1340, 555, 0, 130],
    ['window', 50, 780, 185, 0],
    ['window', 716, 780, 100, 0],
    ['window', 952, 780, 270, 0],
    ['column', 282, 282, 33, 33],
    ['column', 663, 428, 34, 34],
    ['shaft', 636, 246, 42, 52],
  ]
  const list = items.map(([type, x, y, w, h], i) =>
    snapFeature(
      {
        id: `f${i}`,
        type,
        x: Math.round((x * b.w) / 1340),
        y: Math.round((y * b.h) / 780),
        w: Math.round((w * b.w) / 1340),
        h: Math.round((h * b.h) / 780),
      },
      b,
    ),
  )
  const ext = b.extension
  if (ext.h) list.push({ id: 'south', type: 'window', x: ext.x + 15, y: b.h + ext.h, w: ext.w - 30, h: 0 })
  return list
}
const rnd = (seed: number, i: number) =>
  seed === 0 ? 0 : Math.round(Math.sin(seed * 23.47 + i * 19.37) * 3) * 5
const grid = (n: number) => Math.round(n / 5) * 5
// Use a recognized south projection as the actual balcony, not a rectangular bounding box.
function layoutShell(b: Boundary): Boundary {
  const ring = b.polygon
  if (!ring || ring.length !== 8) return b
  const rows = [...new Set(ring.map((pt) => pt.y))].sort((a, b) => a - b)
  const floor = ring.filter((pt) => pt.y === b.h).map((pt) => pt.x)
  if (rows.length !== 3 || floor.length !== 2 || rows[1] < b.h * 0.6) return b
  const x = Math.min(...floor),
    w = Math.abs(floor[0] - floor[1]),
    h = b.h - rows[1]
  if (Math.abs(gross(b) * 10000 - b.w * rows[1] - w * h) > 0.01) return b
  return { w: b.w, h: rows[1], extension: { x, w, h } }
}
function template(p: Project, id: ID): Room[] {
  const { requirements: req, seed, constraints } = p
  const b = layoutShell(p.boundary)
  const has = (k: Constraint['type']) => constraints.some((c) => c.type === k)
  const defaults = defaultNeeds()
  const adjust = (k: Space) =>
    grid(clamp((clamp(req[k].target, req[k].min, req[k].max) - defaults[k].target) * 12, -50, 50))
  const A = id === 'A',
    B = id === 'B'
  const H = 780
  const publicBottom = b.extension.h || !req.balcony.count ? H : H - clamp(100 + adjust('balcony'), 80, 130)
  // Shared cuts are transformed once per edge, so adjoining rectangles never drift apart.
  const X = (x: number) => (x === 1340 ? b.w : Math.round((x * b.w) / 1340))
  const Y = (y: number) => (y === 780 ? b.h : Math.round((y * b.h) / 780))
  const roomList: Room[] = []
  const add = (type: Kind, x: number, y: number, x2: number, y2: number) => {
    const i = roomList.filter((r) => r.type === type).length + 1
    roomList.push({
      id: `${type}-${i}`,
      type,
      name: catalog[type][0] + (type === 'bed' ? ` ${i}` : ''),
      angle: 0,
      x: X(x),
      y: Y(y),
      w: X(x2) - X(x),
      h: Y(y2) - Y(y),
    })
  }
  const l = clamp(300 + rnd(seed, 1) + adjust(A ? 'kitchen' : 'bed') / 2 - adjust('foyer') / 3, 245, 330)
  const f = clamp(490 + rnd(seed, 2) + adjust('foyer') / 2, 462, 540)
  const cut = clamp(
    (A ? 680 : B ? 715 : 675) +
      rnd(seed, 3) +
      adjust(B ? 'kitchen' : 'bath') / 2 +
      adjust('living') / 2 -
      adjust('master') / 2 +
      (has('public') ? 35 : 0) -
      (has('quiet') ? 15 : 0),
    f + 125,
    820,
  )
  const rightBed = clamp((A ? 1010 : B ? 980 : 971) + rnd(seed, 4) - adjust('bed'), cut + 150, 1070)
  const top = clamp(
    (A ? 295 : B ? 335 : 320) +
      rnd(seed, 5) +
      adjust('kitchen') / 2 -
      adjust('living') / 2 -
      (has('public') ? 25 : 0),
    235,
    370,
  )
  const bedBottom = clamp((A ? 330 : 340) + rnd(seed, 6) + adjust('bed'), top, 390)
  const corridor = clamp(
    bedBottom + (B ? 140 : 115) + rnd(seed, 8) / 2 - (has('efficiency') ? 15 : 0),
    bedBottom + 95,
    H - 260,
  )
  const dd = clamp(
    (A ? 280 : B ? 330 : 365) + rnd(seed, 9) + adjust('dining') / 2 - adjust('living') / 2,
    210,
    cut - 275,
  )
  add(A ? 'kitchen' : 'bed', 0, 0, l, top)
  add('foyer', l, 0, f, top)
  add(B || (!A && has('near')) ? 'kitchen' : 'bath', f, 0, cut, top)
  add(A ? 'bed' : B || has('near') ? 'bath' : 'kitchen', cut, 0, rightBed, bedBottom)
  add('bed', rightBed, 0, 1340, bedBottom)
  const edge = cut
  const reversed = id === 'C' || (B && has('near'))
  if (reversed) {
    add('living', 0, top, dd, H)
    add('dining', dd, top, edge, publicBottom)
  } else {
    add('dining', 0, top, dd, H)
    add('living', dd, top, edge, publicBottom)
  }
  add('hall', edge, bedBottom, 1340, corridor)
  const wet = clamp(175 + adjust('ensuite') / 2 + rnd(seed, 10), 140, 220)
  if (B) {
    add('master', edge, corridor, 1340 - wet, H)
    add('ensuite', 1340 - wet, corridor, 1340, H)
  } else {
    add('ensuite', edge, corridor, edge + wet, H)
    add('master', edge + wet, corridor, 1340, H)
  }
  if (b.extension.h)
    roomList.push({
      type: 'balcony',
      id: 'balcony-1',
      name: '阳台',
      angle: 0,
      x: b.extension.x,
      y: b.h,
      ...{ w: b.extension.w, h: b.extension.h },
    })
  else if (req.balcony.count) add('balcony', dd, publicBottom, cut, H)
  if (p.cad) {
    // Reserve fixed perimeter wall thickness in the net room depth. Never move the CAD object itself.
    for (const f of p.features.filter((f) => f.type === 'wall' && !f.movable && !f.profile)) {
      for (const r of roomList) {
        if (!intersect(f, r) || r.type === 'balcony') continue
        if (
          f.w > f.h * 3 &&
          Math.min(right(f), right(r)) - Math.max(f.x, r.x) >= r.w * 0.6 &&
          f.h < r.h / 3
        ) {
          if (r.y === 0 && f.y <= 15) {
            r.h -= bottom(f)
            r.y = bottom(f)
          } else if (bottom(r) === b.h && bottom(f) >= b.h - 15) r.h = f.y - r.y
        } else if (
          f.h > f.w * 3 &&
          Math.min(bottom(f), bottom(r)) - Math.max(f.y, r.y) >= r.h * 0.6 &&
          f.w < r.w / 3
        ) {
          if (r.x === 0 && f.x <= 15) {
            r.w -= right(f)
            r.x = right(f)
          } else if (right(r) === b.w && right(f) >= b.w - 15) r.w = f.x - r.x
        }
      }
    }
  }
  return roomList
}

export function newRoom(rooms: Room[], type: Space, rect: Rect): Room {
  let n = 1
  while (rooms.some((r) => r.id === `${type}-${n}`)) n++
  return { ...rect, id: `${type}-${n}`, name: catalog[type][0] + (n > 1 ? ` ${n}` : ''), type, angle: 0 }
}
function fitCounts(rooms: Room[], needs: Needs) {
  const result = [...rooms]
  for (const k of spaces) {
    const matches = result.filter((r) => r.type === k).sort((a, b) => Number(!!b.locked) - Number(!!a.locked))
    for (const extra of matches.slice(needs[k].count))
      if (!extra.locked) result.splice(result.indexOf(extra), 1)
  }
  for (const k of spaces) {
    const missing = needs[k].count - result.filter((r) => r.type === k).length
    for (let i = 0; i < missing; i++) {
      const slot = rooms.find((r) => !result.includes(r) && !result.some((s) => intersect(r, s) > 0))
      if (slot) {
        result.push(newRoom(result, k, { x: slot.x, y: slot.y, w: slot.w, h: slot.h }))
        continue
      }
      const host = result
        .filter((r) => !r.locked && r.type !== 'hall' && Math.max(r.w, r.h) >= 240)
        .sort((a, b) => area(b) - area(a))[0]
      if (!host) break
      const wide = host.w >= host.h
      const size = grid(
        clamp((needs[k].target * 10000) / (wide ? host.h : host.w), 110, (wide ? host.w : host.h) * 0.5),
      )
      // Split on the far side so the host retains the approach from the main entrance.
      const rect = {
        x: wide ? right(host) - size : host.x,
        y: wide ? host.y : bottom(host) - size,
        w: wide ? size : host.w,
        h: wide ? host.h : size,
      }
      if (wide) host.w -= size
      else host.h -= size
      result.push(newRoom(result, k, rect))
    }
  }
  // A removed requirement can be absorbed by a full-edge neighbor without creating an L-shaped room.
  for (const vacancy of rooms.filter(
    (r) => !result.includes(r) && !result.some((s) => intersect(r, s) > 0),
  )) {
    const neighbor = result
      .filter(
        (r) =>
          !r.locked &&
          r.type !== 'balcony' &&
          shared(r, vacancy) &&
          ((r.x === vacancy.x && r.w === vacancy.w) || (r.y === vacancy.y && r.h === vacancy.h)),
      )
      .sort((a, b) => Number(isOpen(b.type)) - Number(isOpen(a.type)))[0]
    if (!neighbor || vacancy.type === 'balcony') continue
    const x = Math.min(neighbor.x, vacancy.x),
      y = Math.min(neighbor.y, vacancy.y)
    Object.assign(neighbor, {
      x,
      y,
      w: Math.max(right(neighbor), right(vacancy)) - x,
      h: Math.max(bottom(neighbor), bottom(vacancy)) - y,
    })
  }
  return result
}
// Local optimization moves only a complete common seam. Locked coordinates are never reconstructed.
function redistribute(p: Project, source: Variant, id: ID) {
  const rooms = structuredClone(source.rooms)
  const candidates: [Room, Room, boolean][] = []
  for (const a of rooms)
    for (const b of rooms) {
      if (a.locked || b.locked || a.type === 'balcony' || b.type === 'balcony') continue
      const edge = shared(a, b)
      if (!edge || edge.sign > 0) continue
      if (edge.horizontal ? a.x === b.x && a.w === b.w : a.y === b.y && a.h === b.h)
        candidates.push([a, b, edge.horizontal])
    }
  candidates.forEach(([a, b, horizontal], i) => {
    const key = horizontal ? 'h' : 'w',
      axis = horizontal ? 'y' : 'x'
    const gap = (r: Room) => (r.type === 'hall' ? 0 : p.requirements[r.type].target - area(r))
    const preference =
      id === 'A'
        ? Number(isOpen(a.type)) - Number(isOpen(b.type))
        : id === 'B'
          ? Number(a.type === 'master') - Number(b.type === 'master')
          : Number(a.type === 'kitchen') - Number(b.type === 'kitchen')
    const d =
      grid(clamp((gap(a) - gap(b)) * 5 + preference * 12 + rnd(p.seed, i + ids.indexOf(id)), -25, 25)) ||
      (p.seed % 2 ? 10 : -10)
    if (a[key] + d < 110 || b[key] - d < 110) return
    const a2 = { ...a, [key]: a[key] + d },
      b2 = { ...b, [key]: b[key] - d, [axis]: b[axis] + d }
    if (!inside(a2, p.boundary) || !inside(b2, p.boundary)) return
    Object.assign(a, a2)
    Object.assign(b, b2)
  })
  return rooms
}
export function solve(p: Project, local = false): Project {
  const source = p.variants.find((v) => v.id === p.active)
  const variants = ids.map((id) => {
    const old = p.variants.find((v) => v.id === id)
    if (local && old && id !== p.active) return old
    const base = source?.rooms.some((r) => r.locked)
      ? source
      : old?.rooms.some((r) => r.locked)
        ? old
        : undefined
    const rooms = base ? redistribute(p, base, id) : template(p, id)
    // Keep the user's room labels when the corresponding room survives regeneration.
    if (!base && old) for (const r of rooms) r.name = old.rooms.find((o) => o.id === r.id)?.name ?? r.name
    const fitted = fitCounts(rooms, p.requirements)
    return {
      id,
      rooms:
        !base && p.cad?.format === 'Sketch' ? fitted.flatMap((r) => fitSketchRoom(r, p.boundary)) : fitted,
      screen: id === 'B' || p.constraints.some((c) => c.type === 'screen' || c.type === 'quiet'),
      revision: p.seed,
    }
  })
  return { ...p, variants }
}
// Compare a small deterministic population for each strategy; never substitute a different strategy.
export function optimize(p: Project, local: boolean): Project {
  const seed = p.seed + 1
  const population = Array.from({ length: 5 }, (_, i) => solve({ ...p, seed: seed * 5 - 4 + i }, local))
  const variants = ids.map((id) => {
    const old = p.variants.find((v) => v.id === id)!
    if (local && id !== p.active) return old
    const candidates = population.map((candidate) => {
      const variant = candidate.variants.find((v) => v.id === id)!
      const assessment = evaluate(candidate, variant)
      const utility = weighted.reduce((sum, k) => sum + (assessment.scores[k] * p.weights[k]) / 100, 0)
      const gaps = variant.rooms.reduce(
        (sum, r) => sum + (r.type === 'hall' ? 0 : Math.abs(area(r) - p.requirements[r.type].target)),
        0,
      )
      const violations = assessment.checks.flatMap((c) => c.errors).length
      return { variant, objective: utility - violations * 125 - gaps * 0.08 }
    })
    const best = candidates.sort((a, b) => b.objective - a.objective)[0].variant
    return { ...best, revision: seed }
  })
  return { ...p, variants, seed }
}
export const localService: LayoutService = {
  async generate(p, local) {
    await new Promise((resolve) => setTimeout(resolve, 680))
    return optimize(p, local)
  },
}
export function example(boundary: Boundary = standardBoundary): Project {
  return solve({
    version: 1,
    name: '三室两厅住宅方案',
    boundary,
    features: featuresFor(boundary),
    weights: defaultWeights,
    requirements: defaultNeeds(),
    variants: [],
    active: 'A',
    seed: 0,
    constraints: [],
  })
}
export function withAddedRoom(p: Project, k: Space): Project {
  const v = activeVariant(p),
    req = p.requirements[k]
  const needs = {
    ...p.requirements,
    [k]: { ...req, count: Math.max(req.count, v.rooms.filter((r) => r.type === k).length + 1) },
  }
  const rooms = fitCounts(structuredClone(v.rooms), needs)
  return { ...p, requirements: needs, variants: p.variants.map((o) => (o === v ? { ...o, rooms } : o)) }
}
