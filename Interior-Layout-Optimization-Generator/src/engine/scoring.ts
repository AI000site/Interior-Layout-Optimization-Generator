import {
  area,
  bottom,
  catalog,
  center,
  clamp,
  constraintsLabel,
  dimensions,
  findRoom,
  gross,
  isBed,
  right,
  spaces,
  weighted,
  type Assessment,
  type Check,
  type Dimension,
  type Evaluation,
  type Project,
  type Reason,
  type Room,
  type RoomAssessment,
  type Scores,
  type Variant,
  type Weights,
} from './model'
import {
  featureArea,
  asEdge,
  between,
  connections,
  edgeRect,
  inside,
  intersect,
  overlapEdge,
  reachable,
  shared,
  shellEdges,
  swing,
} from './geometry'

const average = (list: number[], fallback = 75) =>
  list.length ? list.reduce((s, v) => s + v, 0) / list.length : fallback
const score = (n: number) => clamp(Math.round(n), 0, 100)
const total = (s: Scores, w: Weights) => score(weighted.reduce((sum, k) => sum + (s[k] * w[k]) / 100, 0))
const reason = (positive: (string | false)[], negative: (string | false)[]): Reason => ({
  positive: positive.filter(Boolean) as string[],
  negative: negative.filter(Boolean) as string[],
})
const furnMin = {
  master: [245, 300],
  bed: [215, 245],
  living: [235, 295],
  dining: [185, 215],
  kitchen: [145, 205],
  bath: [115, 170],
  ensuite: [115, 170],
  foyer: [105, 125],
  balcony: [80, 150],
  hall: [70, 70],
  laundry: [85, 115],
  store: [70, 85],
  study: [135, 175],
}
function roomData(p: Project, v: Variant, r: Room, checks: Check[]): RoomAssessment {
  const { rooms } = v,
    b = p.boundary
  const req = r.type === 'hall' ? null : p.requirements[r.type]
  const unit = area(r),
    bed = isBed(r.type)
  const others = rooms.filter((o) => o !== r)
  const neighbors = others.filter((o) => shared(r, o))
  const outer = shellEdges(b).some((edge) => overlapEdge(r, edge) > 0)
  const windows = p.features
    .filter((f) => f.type === 'window')
    .map((f) => asEdge(f, b))
    .filter((e) => overlapEdge(r, e) > 20)
  const length = windows.reduce((s, e) => s + overlapEdge(r, e), 0) / 100
  const glazed = neighbors.some(
    (n) =>
      n.type === 'balcony' && p.features.some((f) => f.type === 'window' && overlapEdge(n, asEdge(f, b)) > 0),
  )
  const south = windows.some((e) => e.horizontal && e.sign < 0) || glazed
  const sideCount = new Set(windows.map((e) => String(e.horizontal) + e.sign)).size
  const day = length > 0 || glazed
  const light = score(
    !day
      ? req?.daylight
        ? 42
        : outer
          ? 72
          : 64
      : 77 +
          (south ? 10 : 0) +
          Math.min(13, (12 * (length + (glazed ? 2.5 : 0))) / Math.max(1, unit * 0.15)) -
          Math.max(0, r.h / 100 - 4) * 4,
  )
  const ventilation = score(
    day ? 82 + Math.min(10, length * 3) + (sideCount >= 2 ? 9 : 0) + (glazed ? 6 : 0) : outer ? 60 : 55,
  )
  const entry = p.features.find((f) => f.type === 'main')
  const entryDist = entry ? between(r, entry) : 12
  const targetType = (
    {
      kitchen: 'dining',
      living: 'foyer',
      master: 'ensuite',
      bed: 'bath',
      dining: 'kitchen',
      balcony: 'living',
      bath: 'bed',
      ensuite: 'master',
      foyer: 'living',
      laundry: 'balcony',
      store: 'kitchen',
      study: 'living',
      hall: 'living',
    } as const
  )[r.type]
  const target = findRoom(rooms, targetType)
  const dist = target ? between(r, target) : 10
  const direct = !!target && neighbors.includes(target)
  const access = score(
    98 -
      Math.max(0, dist - 2) * 3.6 -
      (direct ? 0 : 5) -
      (r.type === 'kitchen' ? Math.max(0, entryDist - 3) * 2 : 0) -
      (r.type === 'living' ? Math.max(0, entryDist - 4) * 2 : 0),
  )
  const shafts = p.features.filter((f) => f.type === 'shaft')
  const pipeDist = shafts.length ? Math.min(...shafts.map((f) => between(r, f))) : Infinity
  const pipes = req?.plumbing ? score(108 - 6.8 * pipeDist) : 100
  const visible =
    !!entry &&
    !v.screen &&
    (entry.h === 0
      ? center(entry).x >= r.x && center(entry).x <= right(r)
      : center(entry).y >= r.y && center(entry).y <= bottom(r))
  const publicEdge = neighbors.some((n) => n.type === 'living' || n.type === 'dining')
  const living = findRoom(rooms, 'living')
  const separation = living ? between(r, living) : 0
  const privacy = score(
    (bed || req?.privacy === 3 ? 77 + Math.min(12, separation * 1.9) : 87) +
      (v.screen ? 10 : 0) -
      (visible ? 10 : 0) -
      (publicEdge && bed ? 12 : 0) -
      (bed && entryDist < 4 ? 7 : 0) -
      (bed && req?.passage ? 12 : 0),
  )
  const [minSide, maxSide] = furnMin[r.type]
  const short = Math.min(r.w, r.h),
    long = Math.max(r.w, r.h)
  const ratio = long / short
  const fit = short >= minSide && long >= maxSide
  const furniture = score(
    fit
      ? 79 + Math.min(15, (short - minSide) * 0.18 + (long - maxSide) * 0.05)
      : 55 - Math.max(minSide - short, maxSide - long) * 0.3,
  )
  const range = !req || (unit >= req.min && unit <= req.max)
  const efficiency = score(
    100 -
      (req ? (Math.abs(unit - req.target) / req.target) * 24 : 12) -
      Math.max(0, ratio - 1.5) * 12 -
      (range ? 0 : 12),
  )
  const scores = { light, access, privacy, efficiency, furniture, ventilation, pipes }
  const issues: string[] = [],
    suggestions: string[] = []
  function note(text: string, tip: string) {
    issues.push(text)
    suggestions.push(tip)
  }
  if (!fit) checks[7].errors.push({ text: `${r.name} 净尺寸不足，基本家具无法布置`, roomId: r.id })
  if (req?.plumbing && pipeDist > 7.5)
    checks[8].errors.push({
      text: `${r.name} ${shafts.length ? `距管井 ${pipeDist.toFixed(1)} m，超过 7.5 m` : '缺少可用管井'}`,
      roomId: r.id,
    })
  if (!range && req) note(`面积不在 ${req.min}–${req.max} ㎡ 范围内`, `将${r.name}调整到约 ${req.target} ㎡`)
  if (req?.exterior && !outer && !glazed) note('没有接触外墙', `将${r.name}移至外墙一侧`)
  if (req?.daylight && !day) note('缺少自然采光', `为${r.name}增设外窗或引入借光`)
  if (req?.plumbing && pipeDist > 4) note('排水路径偏长', `缩短${r.name}与管井的距离`)
  if (bed && !v.screen && (publicEdge || entryDist < 6))
    note('公共区域对卧室有干扰', `在${r.name}的入口增加视线遮挡`)
  if (r.type === 'bed' && dist > 5) note(`到公卫约 ${dist.toFixed(1)} m`, `缩短${r.name}至公卫的动线`)
  if (r.type === 'kitchen' && !direct) note('厨房与餐厅不直接相邻', '将厨房调整到餐厅旁边')
  if (r.type === 'living' && !v.screen) note('入户与起居区缺少遮挡', '在玄关增设屏风，改善客厅隐私')
  const reasons: RoomAssessment['reasons'] = {
    light: reason(
      [
        outer && '与住宅外墙相连',
        length > 0 && `有效窗宽约 ${length.toFixed(1)} m`,
        glazed && '可经阳台通透开口借光',
        south && '朝向主要采光面（南）',
      ],
      [
        !day && '没有直接窗洞或阳台借光',
        !south && '没有南向开口',
        r.h > 400 && '房间进深超过 4 米，内部照度可能较低',
      ],
    ),
    access: reason(
      [
        direct && `与${target?.name}共用边界`,
        !!target && dist <= 5 && `到${target.name}中心约 ${dist.toFixed(1)} m`,
        entryDist <= 4 && '靠近主入口',
      ],
      [
        !target && `缺少关联空间：${catalog[targetType][0]}`,
        !!target && !direct && `与${target.name}之间需经过其他空间`,
        dist > 5 && !!target && `到${target.name}中心约 ${dist.toFixed(1)} m`,
        entryDist > 5 && '距离入户位置较远',
      ],
    ),
    privacy: reason(
      [
        !visible && '主入口与房间不在同一开口轴线，或有屏风遮挡',
        v.screen && '玄关设置了视线遮挡',
        entryDist >= 4 && `距主入口约 ${entryDist.toFixed(1)} m`,
        bed && !publicEdge && '与会客区之间有过渡空间',
      ],
      [
        visible && '位于主入口视线上',
        bed && publicEdge && '卧室紧邻公共活动区',
        !v.screen && '玄关没有额外的视线遮挡',
        bed && !!req?.passage && '允许其他空间穿越，私密性降低',
      ],
    ),
    efficiency: reason(
      [range && `实际面积 ${unit.toFixed(1)} ㎡，在需求范围内`, ratio <= 1.8 && '长宽比紧凑，有利于布置家具'],
      [
        !range && '面积超出需求范围',
        ratio > 1.5 && `长宽比 ${ratio.toFixed(1)} : 1，存在狭长空间`,
        !!req &&
          Math.abs(unit - req.target) > 1 &&
          `与目标面积相差 ${Math.abs(unit - req.target).toFixed(1)} ㎡`,
      ],
    ),
    furniture: reason(
      [
        fit && `能容纳基本家具，参考净尺寸 ${minSide} × ${maxSide} cm`,
        short >= minSide + 50 && '短边有不少于 50 cm 的布置余量',
      ],
      [
        !fit && `需要至少 ${minSide} × ${maxSide} cm 的净空间`,
        fit && short < minSide + 50 && '家具布置后的通行余量有限',
      ],
    ),
    ventilation: reason(
      [day && '有可利用的外窗或阳台开口', sideCount >= 2 && '有不同朝向的窗，可形成对流'],
      [!day && '依赖机械通风或相邻空间', sideCount === 1 && '仅有单侧直接开窗'],
    ),
    pipes: reason(
      [
        !req?.plumbing && '该房间不需要单独接入给排水，不纳入管线均值',
        !!req?.plumbing && pipeDist <= 4 && `距最近管井约 ${pipeDist.toFixed(1)} m，接入较短`,
      ],
      [
        !!req?.plumbing && !shafts.length && '外框中未设置管井',
        !!req?.plumbing &&
          pipeDist > 4 &&
          !!shafts.length &&
          `距最近管井约 ${pipeDist.toFixed(1)} m，支管较长`,
      ],
    ),
  }
  return {
    scores,
    total: total(scores, p.weights),
    neighbors: neighbors.map((n) => n.id),
    reasons,
    issues,
    suggestions,
  }
}
export function evaluate(p: Project, v: Variant): Evaluation {
  const checks: Check[] = constraintsLabel.map((title) => ({ title, errors: [] }))
  const fail = (idx: number, text: string, r?: Room, related?: Room) =>
    checks[idx].errors.push({ text, roomId: r?.id, related: related?.id })
  const { rooms } = v,
    b = p.boundary
  const record: Record<string, RoomAssessment> = Object.create(null)
  rooms.forEach((r, i) => {
    if (!inside(r, b)) fail(0, `${r.name} 超出外框`, r)
    for (const o of rooms.slice(i + 1))
      if (intersect(r, o) > 0)
        fail(1, `${r.name} 与 ${o.name} 重叠 ${(intersect(r, o) / 10000).toFixed(2)} ㎡`, r, o)
    if (r.locked && (['x', 'y', 'w', 'h', 'angle'] as const).some((k) => r[k] !== r.locked![k]))
      fail(6, `${r.name} 已偏离锁定时的位置或尺寸`, r)
    if (
      p.features.some(
        (f) =>
          (f.type === 'void' && featureArea(f, r) > 0) ||
          (f.type === 'wall' && !f.movable && featureArea(f, r) > featureArea(f) * 0.6),
      )
    )
      fail(9, `${r.name} 占用不可改造墙体或禁用区`, r)
    record[r.id] = roomData(p, v, r, checks)
  })
  for (const k of spaces) {
    const n = p.requirements[k].count - rooms.filter((r) => r.type === k).length
    if (n > 0) fail(2, `缺少 ${n} 个${catalog[k][0]}`)
  }
  const entry = p.features.find((f) => f.type === 'main')
  const links = connections(rooms, p.cad ? p.features : undefined)
  const doors = [
    ...links.filter((l) => l.style === 'door'),
    ...p.features.filter((f) => f.type === 'main' || f.type === 'secondary').map((f) => asEdge(f, b)),
  ]
  const obstacles = p.features.filter(
    (f) => !f.movable && ['column', 'shaft', 'void', 'wall'].includes(f.type),
  )
  doors.forEach((d, i) => {
    if (
      obstacles.some((f) => featureArea(f, swing(d)) > 220) ||
      doors.slice(i + 1).some((e) => intersect(swing(e), swing(d)) > 600)
    ) {
      const r = 'a' in d ? (d.a as Room) : undefined
      fail(5, `${r?.name ?? '入口'} 门扇开启范围与障碍物或其他门扇冲突`, r)
    }
  })
  const paths = links.filter((l) => !obstacles.some((f) => featureArea(f, edgeRect(l, 12)) > 500))
  const reached = entry
    ? reachable(rooms, paths, asEdge(entry, b), (r) => r.type === 'hall' || p.requirements[r.type].passage)
    : new Set()
  if (!entry || !rooms.some((r) => r.type === 'living' && reached.has(r.id)))
    fail(3, entry ? '主入口与客厅间没有连续通路' : '缺少主入口')
  for (const r of rooms) if (isBed(r.type) && !reached.has(r.id)) fail(4, `${r.name} 无法从主入口合理到达`, r)
  const mean = (key: Dimension, filter: (r: Room) => boolean = () => true) =>
    average(rooms.filter(filter).map((r) => record[r.id].scores[key]))
  const circulation = rooms.filter((r) => r.type === 'hall').reduce((s, r) => s + area(r), 0) / gross(b)
  const wet = (r: Room) => r.type !== 'hall' && p.requirements[r.type].plumbing
  const kitchen = findRoom(rooms, 'kitchen'),
    dining = findRoom(rooms, 'dining')
  const detour = kitchen && dining && !shared(kitchen, dining) ? 4 : 0
  const living = findRoom(rooms, 'living'),
    foyer = findRoom(rooms, 'foyer')
  const indirect =
    !!living && !!foyer && !links.some((l) => [l.a, l.b].includes(living) && [l.a, l.b].includes(foyer))
  const scores: Scores = {
    light: score(mean('light', (r) => r.type !== 'hall' && p.requirements[r.type].daylight)),
    access: score(
      mean('access') +
        5 -
        circulation * 50 -
        detour -
        (indirect ? 7 : 0) -
        (checks[3].errors.length + checks[4].errors.length) * 10,
    ),
    privacy: score(mean('privacy', (r) => isBed(r.type) || r.type === 'living') - (v.screen ? 0 : 4)),
    efficiency: score(
      mean('efficiency', (r) => r.type !== 'hall') +
        5 -
        circulation * 95 -
        Math.max(0, 1 - rooms.reduce((s, r) => s + area(r), 0) / gross(b)) * 45,
    ),
    furniture: score(mean('furniture', (r) => r.type !== 'hall')),
    ventilation: score(mean('ventilation', (r) => r.type !== 'hall')),
    pipes: rooms.some(wet) ? score(mean('pipes', wet)) : 100,
  }
  const reasons = {} as Assessment['reasons']
  for (const k of dimensions) {
    const list = rooms
      .filter(
        (r) =>
          r.type !== 'hall' &&
          (k !== 'privacy' || isBed(r.type) || r.type === 'living') &&
          (k !== 'pipes' || wet(r)) &&
          (k !== 'light' || p.requirements[r.type].daylight),
      )
      .sort((a, b) => record[b.id].scores[k] - record[a.id].scores[k])
    const lines = (side: 'positive' | 'negative') =>
      (side === 'positive' ? list : [...list].reverse())
        .flatMap((r) => {
          const line = record[r.id].reasons[k][side][0]
          return line ? [`${r.name}：${line}`] : []
        })
        .slice(0, 3)
    reasons[k] = { positive: lines('positive'), negative: lines('negative') }
  }
  if (indirect) reasons.access.negative.unshift('玄关与客厅之间没有足够宽的直接开口')
  if (detour) reasons.access.negative.unshift('厨房与餐厅没有共边，高频备餐路线需绕行')
  reasons.efficiency.negative.unshift(`过道占外框面积的 ${(circulation * 100).toFixed(1)}%`)
  const penalty = checks.filter((c) => c.errors.length).length * 8
  const suggestions = rooms.flatMap((r) => record[r.id].suggestions.map((text) => ({ text, roomId: r.id })))
  for (const c of checks)
    for (const error of c.errors)
      for (const id of [error.roomId, error.related]) {
        if (!id) continue
        record[id].issues.unshift(error.text)
        record[id].total = Math.min(69, record[id].total)
      }
  return {
    scores,
    checks,
    penalty,
    rooms: record,
    reasons,
    total: clamp(total(scores, p.weights) - penalty, 0, penalty ? 69 : 100),
    suggestions,
  }
}
export const rank = (p: Project) =>
  p.variants
    .map((v) => ({ variant: v, evaluation: evaluate(p, v) }))
    .sort((a, b) => b.evaluation.total - a.evaluation.total || a.variant.id.localeCompare(b.variant.id))
export const grade = (e: Evaluation) =>
  e.penalty ? '需修正' : e.total >= 85 ? '优秀' : e.total >= 75 ? '良好' : '可优化'
