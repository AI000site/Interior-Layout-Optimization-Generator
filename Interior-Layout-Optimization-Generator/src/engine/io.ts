import {
  area,
  isCadBase,
  polygonArea,
  bottom,
  catalog,
  elementTypes,
  ids,
  right,
  spaces,
  weighted,
  type Boundary,
  type CadAdapter,
  type ElementKind,
  type Feature,
  type Point,
  type Project,
  type Rect,
  type Room,
  type Variant,
} from './model'
import { areaReport } from './areas'
import { example } from './generator'
import { verify } from './sketch/calibration'
import { CadSession } from './cad/session'
import { recognize } from './cad/recognize'
import { connections, snapFeature } from './geometry'
import { evaluate } from './scoring'

export function makeFeature(
  type: ElementKind,
  b: Boundary,
  pos: Point = { x: b.w / 2, y: b.h / 2 },
): Feature {
  const [w, h] = {
    window: [145, 0],
    door: [85, 0],
    main: [100, 0],
    secondary: [90, 0],
    column: [36, 36],
    shaft: [45, 50],
    wall: [200, 16],
    void: [130, 105],
  }[type]
  return snapFeature(
    { id: crypto.randomUUID(), type, x: Math.round(pos.x - w / 2), y: Math.round(pos.y - h / 2), w, h },
    b,
    pos,
  )
}
export function resizeShell(p: Project, w: number, h: number): Project {
  const b = p.boundary
  const sx = (n: number) => Math.round((n * w) / b.w),
    sy = (n: number) => Math.round((n * h) / b.h)
  const ext = b.extension
  const boundary = {
    w,
    h,
    ...(b.polygon ? { polygon: b.polygon.map((pt) => ({ x: sx(pt.x), y: sy(pt.y) })) } : {}),
    extension: { x: sx(ext.x), w: sx(ext.x + ext.w) - sx(ext.x), h: sy(b.h + ext.h) - h },
  }
  const resize = (r: Rect) => ({
    x: sx(r.x),
    y: sy(r.y),
    w: sx(right(r)) - sx(r.x),
    h: sy(bottom(r)) - sy(r.y),
  })
  return {
    ...p,
    boundary,
    features: p.features.map((f) => snapFeature({ ...f, ...resize(f) }, boundary)),
    variants: p.variants.map((v) => ({
      ...v,
      rooms: v.rooms.map((r) => ({
        ...r,
        ...resize(r),
        locked: r.locked ? { ...r.locked, ...resize(r.locked) } : undefined,
      })),
    })),
  }
}
const number = (n: unknown, lo = 0, hi = 5000) =>
  typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
const validRect = (r: Rect, min = 0) =>
  r && number(r.x, -5000) && number(r.y, -5000) && number(r.w, min) && number(r.h, min)
const validId = (s: string) => typeof s === 'string' && /^[a-z0-9_-]{1,70}$/i.test(s)
const unique = (items: { id: string }[], max = 100) =>
  Array.isArray(items) &&
  items.length <= max &&
  new Set(items.map((i) => i.id)).size === items.length &&
  items.every((i) => validId(i.id))
function validRoom(r: Room) {
  return (
    validRect(r, 1) &&
    Object.hasOwn(catalog, r.type) &&
    typeof r.name === 'string' &&
    r.name.length <= 48 &&
    [0, 90, 180, 270].includes(r.angle) &&
    (!r.locked || (validRect(r.locked, 1) && number(r.locked.angle)))
  )
}
export function parseProject(data: string): Project {
  let o: Project
  try {
    o = JSON.parse(data)
  } catch {
    throw new Error('JSON 语法错误，请检查文件内容。')
  }
  if (
    !o ||
    !o.boundary ||
    !number(o.boundary.w, o.boundary.polygon ? 150 : 550, o.boundary.polygon ? 5000 : 3500) ||
    !number(o.boundary.h, o.boundary.polygon ? 150 : 400, o.boundary.polygon ? 5000 : 3000)
  )
    throw new Error('需要 boundary.w（550–3500）和 boundary.h（400–3000），单位为 cm。')
  const { w, h, extension: ext } = o.boundary
  const b: Boundary = { w, h, extension: ext ?? { x: 0, w: 0, h: 0 } }
  if (
    !number(b.extension.x, 0, w) ||
    !number(b.extension.w, 0, w - b.extension.x) ||
    !number(b.extension.h, 0, 600) ||
    (b.extension.h && b.extension.w < 80)
  )
    throw new Error('阳台外框数据无效。')
  const validPoints = (pts: Point[], w: number, h: number, max = 1024) =>
    Array.isArray(pts) &&
    pts.length >= 3 &&
    pts.length <= max &&
    pts.every((pt) => pt && number(pt.x, 0, w) && number(pt.y, 0, h)) &&
    polygonArea(pts) > 0
  if (o.boundary.polygon !== undefined) {
    if (b.extension.h || !validPoints(o.boundary.polygon, w, h)) throw Error('无效的 CAD 外轮廓坐标。')
    b.polygon = o.boundary.polygon
  }
  if (o.cad?.format === 'Sketch') {
    const c = o.cad.calibration
    const fail = () => new Error('手绘项目的校准记录与外框不一致，请使用原始草图重新校准。')
    if (
      !c ||
      c.widthCm !== w ||
      c.depthCm !== h ||
      !b.polygon ||
      !Number.isInteger(c.corner) ||
      !number(c.angle, 0.001, 359.999) ||
      (c.edgeCm !== undefined && !number(c.edgeCm, 0, 10000)) ||
      (c.referenceArea !== undefined && !number(c.referenceArea, 0, 3000))
    )
      throw fail()
    const checked = verify(b.polygon, {
      width: String(w),
      depth: String(h),
      unit: 'cm',
      corner: c.corner,
      angle: String(c.angle),
      referenceLength: String(c.edgeCm ?? ''),
      referenceArea: String(c.referenceArea ?? ''),
    })
    if (checked.error || checked.points.some((q, i) => q.x !== b.polygon![i].x || q.y !== b.polygon![i].y))
      throw fail()
  }
  const p = example(b)
  if (
    o.cad &&
    typeof o.cad.fileName === 'string' &&
    ['DWG', 'DXF', 'Sketch'].includes(o.cad.format) &&
    typeof o.cad.unit === 'string' &&
    typeof o.cad.method === 'string' &&
    number(o.cad.pathCount, 0, 60000)
  )
    p.cad = o.cad
  if (typeof o.name === 'string' && o.name.trim()) p.name = o.name.slice(0, 50)
  if (o.features !== undefined) {
    if (
      !Array.isArray(o.features) ||
      o.features.length > 1500 ||
      o.features.some(
        (f) =>
          !validRect(f) ||
          !elementTypes.includes(f.type) ||
          (!f.w && !f.h) ||
          (f.profile !== undefined && !validPoints(f.profile, 1, 1, 12000)) ||
          (f.sourceLayer !== undefined && typeof f.sourceLayer !== 'string'),
      )
    )
      throw new Error('要素格式不正确，需要 type、x、y、w、h。')
    p.features = o.features.map((f, i) => snapFeature({ ...f, id: f.id ?? `feature-${i}` }, b))
    if (!unique(p.features, 1500) || p.features.filter((f) => f.type === 'main').length > 1)
      throw new Error('请检查要素编号，主入口最多设置一个。')
  }
  if (o.variants !== undefined) {
    if (
      o.version !== 1 ||
      !ids.includes(o.active) ||
      !Array.isArray(o.variants) ||
      o.variants.length !== 3 ||
      !ids.every((id) => o.variants.some((v) => v.id === id && unique(v.rooms) && v.rooms.every(validRoom)))
    )
      throw new Error('方案数据无效，需要 A、B、C 三个有效方案。')
    if (
      !weighted.every((k) => number(o.weights?.[k], 0, 100)) ||
      weighted.reduce((n, k) => n + o.weights[k], 0) !== 100
    )
      throw new Error('评分权重合计应为 100%。')
    for (const k of spaces) {
      const n = o.requirements?.[k]
      if (
        !n ||
        !number(n.count, 0, 6) ||
        !Number.isInteger(n.count) ||
        !number(n.min, 0.1) ||
        !number(n.target, n.min) ||
        !number(n.max, n.target) ||
        !number(n.privacy, 1, 3) ||
        ![n.exterior, n.passage, n.plumbing, n.daylight].every((t) => typeof t === 'boolean')
      )
        throw new Error('空间需求数据无效。')
    }
    p.requirements = o.requirements
    p.weights = o.weights
    p.active = o.active
    p.seed = number(o.seed) ? o.seed : 0
    p.variants = o.variants.map((v) => ({
      id: v.id,
      rooms: v.rooms,
      revision: number(v.revision) ? v.revision : 0,
      screen: !!v.screen,
    }))
    if (
      Array.isArray(o.constraints) &&
      o.constraints.every((c) => typeof c?.explanation === 'string' && typeof c.type === 'string')
    )
      p.constraints = o.constraints
  }
  return p
}
export const cadAdapter: CadAdapter = {
  async read(file) {
    if (/\.(dxf|dwg)$/i.test(file.name)) {
      if (file.size > 32 * 1024 * 1024) throw Error('CAD 文件不能超过 32 MB。')
      if (typeof Worker === 'undefined' && /\.dxf$/i.test(file.name)) {
        const { readDxf } = await import('./cad/dxf')
        const result = recognize(readDxf(new Uint8Array(await file.arrayBuffer()), file.name))
        if (!result.report) throw Error(result.error)
        return result.report.project
      }
      const session = new CadSession()
      try {
        const result = await session.run(file)
        if (!result.report) throw Error(result.error)
        return result.report.project
      } finally {
        session.dispose()
      }
    }
    if (!/\.json$/i.test(file.name)) throw Error('请选择 DWG、DXF 或 PlanFlow JSON 文件。')
    if (file.size > 2 * 1024 * 1024) throw new Error('JSON 文件请控制在 2 MB 以内。')
    return parseProject(await file.text())
  },
}
function extras(p: Project, v: Variant) {
  const e = evaluate(p, v)
  const areas = areaReport(p.boundary, v)
  return {
    areaSummary: isCadBase(p)
      ? null
      : {
          basis: 'gross',
          totalM2: areas.total,
          unallocatedM2: areas.issue ? null : Math.max(0, areas.total - areas.assigned),
          issue: areas.issue,
        },
    rooms: v.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      area: Number(area(r).toFixed(2)),
      areaPercent: areas.rows.find((row) => row.roomId === r.id)?.share ?? null,
      polygon: [
        [r.x, r.y],
        [right(r), r.y],
        [right(r), bottom(r)],
        [r.x, bottom(r)],
      ],
      furniture: { symbol: r.type, rotation: r.angle },
      score: e.rooms[r.id].total,
    })),
    doors: connections(v.rooms, p.cad ? p.features : undefined)
      .filter((l) => l.style !== 'open')
      .map(({ a, b, ...edge }) => ({ ...edge, rooms: [a.id, b.id] })),
    summary: isCadBase(p) ? null : { score: e.total, dimensions: e.scores, checks: e.checks },
  }
}
export function serializeProject(p: Project) {
  return JSON.stringify(
    {
      ...p,
      unit: 'cm',
      orientation: 'N',
      drawings: Object.fromEntries(p.variants.map((v) => [v.id, extras(p, v)])),
    },
    null,
    2,
  )
}
export function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type: `${type};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 8000)
}
