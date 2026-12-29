import {
  bottom,
  center,
  clamp,
  defaultNeeds,
  defaultWeights,
  ids,
  polygonArea,
  right,
  type Boundary,
  type ElementKind,
  type Feature,
  type Point,
  type Project,
  type Rect,
} from '../model'
import { clippedArea, distance, intersect, shellEdges, snapFeature } from '../geometry'
import { bounds, rectangle, segments, simplify, traceLoops, type Segment } from './contours'
import { TOO_LARGE, type Path, type Source } from './source'

export const roles = {
  auto: '自动判断',
  boundary: '建筑边界',
  wall: '普通墙体',
  fixed: '不可改造墙体',
  column: '结构柱',
  shaft: '管井',
  window: '窗户',
  main: '主入口',
  secondary: '次入口',
  door: '门',
  void: '禁用区域',
  ignore: '忽略',
}
export type Role = keyof typeof roles
export const units = { mm: 0.1, cm: 1, m: 100, in: 2.54, ft: 30.48, dm: 10 }
export type Unit = keyof typeof units
const unitCodes: Record<number, Unit> = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm', 14: 'dm' }
export interface Options {
  unit?: Unit
  layers?: Record<string, Role>
  boundary?: number
}
export interface Meta {
  layers: { name: string; count: number; role: Role }[]
  unit: Unit
  inferred: boolean
  paths: number
  outlines?: string[]
}
export interface Report {
  project: Project
  warnings: string[]
  outlineOptions: string[]
  chosen: number
  estimated: boolean
  underlay: string
  hidden: number
}
export interface Outcome {
  meta: Meta
  report?: Report
  error?: string
}
export function layerRole(name: string): Role {
  const n = name.toUpperCase().replace(/[_ .|]/g, '-')
  if (
    /家具|标注|文字|尺寸|轴线|图框|图签|详图|注释|天花|灯具|铺装|设备|家私|洁具|虚线|TEXT|ANNO|FURN|DIMENSION|DEFPOINT|TITLE|BORDER|GRID|AXIS|(^|-)DIM($|-)/.test(
      n,
    )
  )
    return 'ignore'
  if (/边界|外框|户型轮廓|外轮廓|红线|BOUNDARY|OUTLINE|PERIMETER|SHELL|(^|-)BND(Y)?($|-)/.test(n))
    return 'boundary'
  if (/管井|烟道|风井|水井|电井|竖井|井道|SHAFT|RISER|DUCT/.test(n)) return 'shaft'
  if (/柱|COLUMN|PILLAR|(^|-)COLS?($|-|\d)|(^|-)ZHU($|-)/.test(n)) return 'column'
  if (/主入|入户|大门|户门|MAIN-?(ENTRY|ENTRANCE|DOOR)|ENTRANCE|^ENTRY$/.test(n)) return 'main'
  if (/次入|后门|SECONDARY|EXIT/.test(n)) return 'secondary'
  if (/门窗|DOOR-WINDOW/.test(n)) return 'auto'
  if (/窗|WINDOW|(^|-)WIN(D)?($|-|\d)|GLAZ/.test(n)) return 'window'
  if (/门|DOOR|(^|-)DR($|-)/.test(n)) return 'door'
  if (/不可使用|禁用|VOID|NO-?GO/.test(n)) return 'void'
  if (/承重|剪力|结构墙|固定墙|S-WALL|BEARING|SHEAR|WALL-STR/.test(n)) return 'fixed'
  if (/墙|WALL|PARTITION|(^|-)QIANG($|-)/.test(n)) return 'wall'
  return 'auto'
}
function classify(path: Path, opts: Options): Role {
  if (opts.layers && Object.hasOwn(opts.layers, path.layer)) return opts.layers[path.layer]
  const layer = layerRole(path.layer)
  if (layer === 'ignore') return layer
  const block = layerRole(path.block)
  return block !== 'auto' ? block : layer
}
export function metadata(source: Source): Meta {
  const layers = new Map<string, number>(),
    points: Point[] = [],
    named: Point[] = []
  for (const path of source.paths) {
    layers.set(path.layer, (layers.get(path.layer) ?? 0) + 1)
    const role = classify(path, {})
    if (role !== 'ignore') for (const pt of path.points) points.push(pt)
    if (role === 'boundary' || role === 'wall' || role === 'fixed')
      for (const pt of path.points) named.push(pt)
  }
  if (layers.size > 1000) throw Error(TOO_LARGE)
  const box = bounds(named.length && thin(bounds(named)) > 0 ? named : points),
    extent = Math.max(box.w, box.h)
  const header = unitCodes[source.units]
  return {
    layers: [...layers]
      .map(([name, count]) => ({ name, count, role: layerRole(name) }))
      .sort((a, b) => b.count - a.count),
    unit: header ?? (extent >= 4000 ? 'mm' : extent >= 100 ? 'cm' : 'm'),
    inferred: !header,
    paths: source.paths.length,
  }
}
type Mark = Path & { role: Role; box: Rect }
type Loop = {
  points: Point[]
  area: number
  box: Rect
  role: Role
  layer: string
  method: string
  from: Mark[]
}
const stratum = (r: Role) => (r === 'boundary' ? 3 : r === 'wall' || r === 'fixed' ? 2 : 1)
const round = (n: number) => Math.round(n * 100) / 100
const align = (r: Rect) => {
  const x = Math.round(r.x),
    y = Math.round(r.y)
  return { x, y, w: Math.round(right(r)) - x, h: Math.round(bottom(r)) - y }
}
const thin = (r: Rect) => Math.min(r.w, r.h)
const long = (r: Rect) => Math.max(r.w, r.h)
function findLoops(marks: Mark[]) {
  const loops: Loop[] = [],
    seen = new Set<string>(),
    groups = new Map<string, Mark[]>()
  function add(points: Point[], from: Mark[], method: string) {
    const pts = simplify(points),
      box = bounds(pts),
      area = polygonArea(pts)
    if (pts.length < 3 || area < 20 || thin(box) < 3) return
    const first = from[0]
    const key = [first.role, box.x, box.y, box.w, box.h, Math.round(area)].join('|')
    if (seen.has(key)) return
    seen.add(key)
    loops.push({ points: pts, box, area, role: first.role, layer: first.layer, method, from })
  }
  for (const m of marks) {
    if (m.closed) {
      add(m.points, [m], '闭合轮廓')
      continue
    }
    if (
      m.kind !== 'path' ||
      !['auto', 'wall', 'fixed', 'boundary', 'column', 'shaft', 'void'].includes(m.role)
    )
      continue
    const group = groups.get(m.layer) ?? []
    group.push(m)
    groups.set(m.layer, group)
  }
  for (const group of groups.values()) {
    const edges = group.flatMap((m) => segments(m.points, false))
    if (edges.length > 30000) throw Error(TOO_LARGE)
    for (const ring of traceLoops(edges)) add(ring, [group[0]], '线段拼合')
  }
  return loops
}
function isColumn(box: Rect, loop: Loop) {
  return (
    thin(box) >= 15 && long(box) <= 110 && long(box) / thin(box) <= 2.6 && loop.area >= box.w * box.h * 0.62
  )
}
function axisOf({ a, b }: Segment) {
  return Math.abs(a.x - b.x) < 0.8 ? 'v' : Math.abs(a.y - b.y) < 0.8 ? 'h' : 'd'
}
function lineBox(edge: Segment, t: number) {
  const { a, b } = edge,
    length = distance(a, b)
  const dx = ((b.y - a.y) * t) / (2 * length),
    dy = ((a.x - b.x) * t) / (2 * length)
  return [
    { x: a.x + dx, y: a.y + dy },
    { x: b.x + dx, y: b.y + dy },
    { x: b.x - dx, y: b.y - dy },
    { x: a.x - dx, y: a.y - dy },
  ]
}
function inspect(source: Source, meta: Meta, opts: Options): Report {
  const unit = opts.unit ?? meta.unit,
    factor = units[unit],
    warnings: string[] = []
  // Subtract a nearby datum first: survey coordinates can be millions of drawing units from zero.
  const origin = source.paths[0].points[0]
  const marks: Mark[] = []
  for (const path of source.paths) {
    const role = classify(path, opts)
    if (role === 'ignore') continue
    const points = path.points.map((p) => ({
      x: round((p.x - origin.x) * factor),
      y: round((origin.y - p.y) * factor),
    }))
    const box = bounds(points)
    if (long(box) < 1 || !Number.isFinite(box.x + box.y + box.w + box.h)) continue
    const closed = path.closed || (points.length > 2 && distance(points[0], points[points.length - 1]) < 1)
    marks.push({ ...path, role, points, box, closed, width: (path.width ?? 0) * factor })
  }
  const core = marks.filter((m) => ['wall', 'boundary', 'fixed'].includes(m.role))
  const namedBox = bounds(core.flatMap((m) => m.points))
  const base =
    core.length && thin(namedBox) >= 150
      ? core
      : marks.filter(
          (m) =>
            m.role !== 'ignore' &&
            ['wall', 'fixed', 'boundary', 'auto'].includes(m.role) &&
            m.kind === 'path',
        )
  const extent = bounds(base.flatMap((m) => m.points))
  if (!base.length || thin(extent) < 1)
    throw Error('找不到可用的二维外框。请将外轮廓图层指定为「建筑边界」，或检查模型空间。')
  const loops = findLoops(marks)
  const options = loops
    .filter(
      (l) =>
        ['wall', 'fixed', 'auto', 'boundary'].includes(l.role) &&
        thin(l.box) >= 150 &&
        l.area >= 40000 &&
        l.area >= l.box.w * l.box.h * 0.16 &&
        l.points.length <= 1024,
    )
    .sort(
      (a, b) =>
        Number(b.role === 'boundary') - Number(a.role === 'boundary') ||
        b.area - a.area ||
        stratum(b.role) - stratum(a.role),
    )
  const unique: Loop[] = []
  for (const loop of options) {
    if (!unique.some((o) => Math.abs(o.area - loop.area) < 1 && distance(o.box, loop.box) < 0.5))
      unique.push(loop)
    if (unique.length >= 50) break
  }
  const estimated: Loop = {
    points: rectangle(extent),
    box: extent,
    method: '外接矩形估算',
    area: extent.w * extent.h,
    role: 'boundary',
    layer: '',
    from: [],
  }
  const fallback = unique.length
  unique.push(estimated)
  const leading = unique[0]
  const defaultIndex = leading.role !== 'boundary' && leading.area < estimated.area * 0.47 ? fallback : 0
  const valid = (loop: Loop) => long(loop.box) <= 5000 && thin(loop.box) >= 150
  const nextValid = unique.findIndex(valid)
  const chosen =
    opts.boundary !== undefined && unique[opts.boundary]
      ? opts.boundary
      : valid(unique[defaultIndex]) || nextValid < 0
        ? defaultIndex
        : nextValid
  const shell = unique[chosen]
  const outlineOptions = unique.map(
    (l) => `${l.method}${l.layer ? ' · ' + l.layer : ''} · ${(l.area / 10000).toFixed(1)} ㎡`,
  )
  meta.outlines = outlineOptions
  if (chosen !== defaultIndex && opts.boundary === undefined)
    warnings.push('图纸总范围过大，已选取其中一条闭合轮廓，请核对边界。')
  const w = Math.round(shell.box.w),
    h = Math.round(shell.box.h)
  if (w < 150 || h < 150 || w > 5000 || h > 5000 || !Number.isFinite(w + h))
    throw Error(
      `当前范围为 ${(w / 100).toFixed(2)} × ${(h / 100).toFixed(2)} m。请检查单位或忽略图框及其他楼层，单户范围应在 1.5–50 m。`,
    )
  const local = (p: Point) => ({ x: Math.round(p.x - shell.box.x), y: Math.round(p.y - shell.box.y) })
  const polygon = simplify(shell.points.map(local))
  if (polygonArea(polygon) < 10000) throw Error('外框面积太小，请检查图纸单位。')
  const boundary: Boundary = { w, h, extension: { x: 0, w: 0, h: 0 }, polygon }
  const features: Feature[] = [],
    consumed = new Set<Mark>(),
    keys = new Set<string>()
  let angled = 0,
    omitted = 0
  function add(type: ElementKind, rect: Rect, layer: string, extra: Partial<Feature> = {}) {
    let f: Feature = { ...align(rect), type, sourceLayer: layer, id: `cad-${features.length + 1}`, ...extra }
    if (type === 'wall' || type === 'column' || type === 'shaft' || type === 'void') {
      const x = clamp(f.x, 0, w),
        y = clamp(f.y, 0, h)
      f = { ...f, x, y, w: Math.min(right(f), w) - x, h: Math.min(bottom(f), h) - y }
      if (thin(f) < 2 || !clippedArea(polygon, f)) return
    }
    const key = [type, f.x, f.y, f.w, f.h].join(',')
    if (keys.has(key)) return
    keys.add(key)
    features.push(f)
    if (features.length > 1200) throw Error('识别到超过 1200 个要素。请在图层映射中忽略无关图层后重试。')
  }
  function shape(points: Point[], layer: string, type: ElementKind, extra: Partial<Feature> = {}) {
    const box = bounds(points)
    if (thin(box) < 1) return
    const profile =
      polygonArea(points) < box.w * box.h * 0.996 && !extra.circle
        ? points.map((p) => ({
            x: clamp((p.x - box.x) / box.w, 0, 1),
            y: clamp((p.y - box.y) / box.h, 0, 1),
          }))
        : undefined
    add(type, box, layer, { ...extra, ...(profile ? { profile } : {}) })
  }
  const wallLines: { edge: Segment; mark: Mark }[] = []
  const skipSegments = new Set<string>()
  const keyOf = (s: Segment) =>
    [s.a, s.b]
      .map((p) => [p.x, p.y].join(','))
      .sort()
      .join(':')
  for (const loop of loops) {
    if (!intersect(loop.box, shell.box)) continue
    const { box, role, layer } = loop
    const pillar = role === 'column' || (role === 'auto' && isColumn(box, loop))
    const slender = thin(box) <= 55 && long(box) >= 65 && long(box) > thin(box) * 2.7
    const wall =
      ['fixed', 'wall', 'auto'].includes(role) &&
      (slender || (['wall', 'fixed'].includes(role) && loop.area < box.w * box.h * 0.33))
    if (!pillar && !wall && role !== 'shaft' && role !== 'void') continue
    if (loop.method === '闭合轮廓') consumed.add(loop.from[0])
    else for (const edge of segments(loop.points.map(local), true)) skipSegments.add(keyOf(edge))
    const type = pillar ? 'column' : wall ? 'wall' : role === 'shaft' ? 'shaft' : 'void'
    shape(loop.points.map(local), layer, type, {
      ...(type === 'wall' ? { movable: role !== 'fixed' } : {}),
      ...(loop.from[0].kind === 'circle' ? { circle: true } : {}),
    })
  }
  const openings: Mark[] = []
  const shellKeys = new Set(segments(polygon, true).map(keyOf))
  for (const mark of marks) {
    const { role, kind, layer } = mark
    if (consumed.has(mark) || role === 'boundary') continue
    const pts = mark.points.map(local),
      box = bounds(pts)
    if (right(box) < -25 || bottom(box) < -25 || box.x > w + 25 || box.y > h + 25) continue
    if (['window', 'main', 'secondary', 'door'].includes(role)) {
      openings.push({ ...mark, points: pts, box })
      continue
    }
    if (['column', 'shaft', 'void'].includes(role)) {
      if (thin(box) > 5) add(role as ElementKind, box, layer)
      continue
    }
    if (kind !== 'path') continue
    for (const edge of segments(pts, mark.closed)) {
      if (skipSegments.has(keyOf(edge)) || distance(edge.a, edge.b) < (role === 'auto' ? 85 : 10)) continue
      if (role === 'auto' && (axisOf(edge) === 'd' || shellKeys.has(keyOf(edge)))) continue
      wallLines.push({ edge, mark })
    }
  }
  // Pair parallel wall faces of matching span; a single centre line uses its CAD width or 12 cm.
  if (wallLines.length > 6500) throw Error(TOO_LARGE)
  const used = new Set<number>()
  const lines = wallLines.map(({ mark, edge }) => ({
    mark,
    edge,
    dir: axisOf(edge),
    box: bounds([edge.a, edge.b]),
  }))
  lines.forEach(({ mark, edge, dir, box }, i) => {
    if (used.has(i)) return
    const fixed = mark.role === 'fixed'
    let partner = -1,
      thickness = 46
    if (dir !== 'd' && !mark.width)
      for (let j = i + 1; j < lines.length; j++) {
        const o = lines[j]
        if (used.has(j) || o.dir !== dir || o.mark.layer !== mark.layer) continue
        const gap = Math.abs(dir === 'h' ? box.y - o.box.y : box.x - o.box.x)
        if (
          gap < 5 ||
          gap >= thickness ||
          Math.abs(long(o.box) - long(box)) > 12 ||
          Math.abs(dir === 'h' ? box.x - o.box.x : box.y - o.box.y) > 8
        )
          continue
        thickness = gap
        partner = j
      }
    if (partner >= 0) {
      used.add(partner)
      const other = lines[partner].edge
      add('wall', bounds([edge.a, edge.b, other.a, other.b]), mark.layer, { movable: !fixed })
    } else {
      const width = clamp(mark.width || 12, 5, 80)
      const points = lineBox(edge, width)
      shape(points, mark.layer, 'wall', { movable: !fixed })
      if (dir === 'd') angled++
    }
  })
  // Door symbols often contain several line and arc entities in a single insert.
  const groups = new Map<string, Mark[]>()
  for (const m of openings) {
    const key = m.instance ? `${m.instance}-${m.role}` : `single-${groups.size}`
    const a = groups.get(key) ?? []
    a.push(m)
    groups.set(key, a)
  }
  const outerEdges = shellEdges(boundary).filter((e) => e.to - e.from >= 40)
  let inferredEntry = false
  if (groups.size > 6000) throw Error(TOO_LARGE)
  for (const group of [...groups.values()].sort(
    (a, b) => Number(b[0].role === 'main') - Number(a[0].role === 'main'),
  )) {
    const m = group[0],
      box = bounds(group.flatMap((g) => g.points)),
      len = long(box)
    if (len < 25 || len > Math.max(w, h) || right(box) < 0 || bottom(box) < 0 || box.x > w || box.y > h) {
      omitted++
      continue
    }
    const c = center(box),
      edge = outerEdges
        .map((e) => ({
          e,
          d: Math.hypot(
            Math.max(e.from - (e.horizontal ? c.x : c.y), 0, (e.horizontal ? c.x : c.y) - e.to),
            e.at - (e.horizontal ? c.y : c.x),
          ),
        }))
        .sort((a, b) => a.d - b.d)[0]
    const near = edge && edge.d <= thin(box) / 2 + 30
    const horiz = near ? edge.e.horizontal : box.w >= box.h
    const line = { x: horiz ? box.x : c.x, y: horiz ? c.y : box.y, w: horiz ? len : 0, h: horiz ? 0 : len }
    let type = m.role as ElementKind
    if (type === 'door' && near) {
      type = 'main'
      inferredEntry = true
    }
    if (type === 'main' && features.some((f) => f.type === 'main' && distance(center(f), c) > 48))
      type = 'secondary'
    if (type === 'window' && !near) {
      omitted++
      continue
    }
    const snapped = snapFeature({ ...line, id: '', type }, boundary, c)
    if (
      (type === 'main' && features.some((f) => f.type === 'main')) ||
      features.some((f) => f.type === type && distance(center(f), center(snapped)) < 12)
    )
      continue
    add(type, snapped, m.layer)
  }
  // Keep opening hit areas above walls and columns; give each object a stable id.
  features.sort((a, b) => Number(b.type === 'wall') - Number(a.type === 'wall'))
  if (shell === estimated) warnings.push('未采用闭合轮廓，边界由图元范围估算。请核对外框后再确认。')
  if (meta.inferred && !opts.unit) warnings.push(`未声明受支持的单位，按 ${unit} 推测，请核对尺寸。`)
  if (inferredEntry) warnings.push('外墙上的门按入口识别，请核对主入口。')
  if (!features.some((f) => f.type === 'main')) warnings.push('未识别到主入口，可在右侧补充后再生成方案。')
  if (angled || polygon.length > 4)
    warnings.push('已保留异形轮廓；生成房间仍使用矩形分区，请检查越界与墙体冲突。')
  if (omitted) warnings.push(`${omitted} 个非外墙窗或异常开口未导入。`)
  if (!features.length) warnings.push('仅识别到外框，请检查图层映射或手动补充要素。')
  const project: Project = {
    version: 1,
    boundary,
    name: source.name.replace(/\.(dwg|dxf)$/i, '').slice(0, 50) || '导入住宅',
    features,
    requirements: defaultNeeds(),
    weights: defaultWeights,
    seed: 0,
    active: 'A',
    constraints: [],
    variants: ids.map((id) => ({ id, rooms: [], screen: id === 'B', revision: 0 })),
    cad: {
      fileName: source.name,
      format: source.format,
      unit,
      method: shell.method,
      pathCount: source.paths.length,
    },
  }
  const underlay = source.paths
    .slice(0, 18000)
    .map((m) => {
      const pts = m.points.map((p) => local({ x: (p.x - origin.x) * factor, y: (origin.y - p.y) * factor }))
      if (!pts.length || pts.every((p) => p.x < -w || p.y < -h || p.x > 2 * w || p.y > 2 * h)) return ''
      return 'M' + pts.map((p) => p.x + ',' + p.y).join('L') + (m.closed ? 'Z' : '')
    })
    .join('')
  return {
    project,
    warnings,
    outlineOptions,
    chosen,
    estimated: shell === estimated || (chosen !== defaultIndex && opts.boundary === undefined),
    underlay,
    hidden: source.skipped + source.paths.length - marks.length,
  }
}
export function recognize(source: Source, opts: Options = {}): Outcome {
  const meta = metadata(source)
  try {
    return { meta, report: inspect(source, meta, opts) }
  } catch (error) {
    return { meta, error: (error as Error).message }
  }
}
