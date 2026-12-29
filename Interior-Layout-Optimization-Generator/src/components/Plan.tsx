import { useId, type Ref, type PointerEvent as ReactPointerEvent } from 'react'
import {
  bottom,
  isCadBase,
  baseName,
  dimensionNames,
  dimensions,
  gross,
  catalog,
  center,
  right,
  area,
  clamp,
  type Boundary,
  type Project,
  type Room,
  type Variant,
  type Feature,
  type Evaluation,
  type Point,
} from '../engine/model'
import { asEdge, connections, outline, shared, trip, overlapEdge, type Edge } from '../engine/geometry'
import { areaColors, areaReport, percent } from '../engine/areas'
import { Furniture } from './Furniture'

export const defaultLayers = {
  furniture: true,
  dimensions: true,
  labels: true,
  features: true,
  existing: false,
  flow: false,
  heat: false,
  adjacency: false,
  grid: true,
}
export type Layers = typeof defaultLayers
export type Target = { room?: string; feature?: string; corner?: number }
export type PlanProps = {
  project: Project
  variant: Variant
  layers?: Layers
  evaluation?: Evaluation
  thumbnail?: boolean
  selection?: Target
  onStart?: (e: ReactPointerEvent, target: Target) => void
  onReadScore?: (id: string) => void
  textScale?: number
}
const wall = '#374352'
const blue = '#2268ee'
const stroke = '#667488'
const font = 'Inter, Arial, "Microsoft YaHei", "PingFang SC", sans-serif'
const labelPositions: Record<Room['type'], [number, number]> = {
  master: [0.34, 0.53],
  bed: [0.572, 0.826],
  living: [0.49, 0.195],
  dining: [0.515, 0.795],
  kitchen: [0.596, 0.572],
  foyer: [0.6, 0.584],
  ensuite: [0.5, 0.456],
  bath: [0.5, 0.456],
  balcony: [0.5, 0.5],
  hall: [0.5, 0.5],
  study: [0.58, 0.62],
  store: [0.5, 0.6],
  laundry: [0.55, 0.64],
}
export function labelPoint(r: Room) {
  const [u, v] = r.type === 'bed' && r.x === 0 ? [0.4, 0.825] : labelPositions[r.type]
  const [x, y] = [
    [u, v],
    [1 - v, u],
    [1 - u, 1 - v],
    [v, 1 - u],
  ][r.angle / 90]
  return { x: r.x + r.w * x, y: r.y + r.h * y }
}
function Label({ r, scale, heat, score }: { r: Room; scale: number; heat: boolean; score?: number }) {
  if (r.type === 'hall') return null
  const { x, y } = labelPoint(r)
  const max = Math.min(31 * scale, (r.w * 0.78) / Math.max(Array.from(r.name).length, 3), r.h * 0.34)
  const size = clamp(max, 14, 42)
  return (
    <g transform={`translate(${x} ${y})`} fill="#273649" textAnchor="middle" fontFamily={font}>
      <text y={-size * 0.15} fontSize={size} fontWeight="600">
        {r.name}
      </text>
      <text y={size * 0.93} fontSize={size * 0.84} fontWeight="500" fill="#455366">
        {heat ? `${score} 分` : `${area(r).toFixed(1)} m²`}
      </text>
      {r.locked && (
        <g transform={`translate(${-size * 0.55} ${-size * 2.6}) scale(${size / 24})`}>
          <circle cx="12" cy="12" r="17" fill={blue} />
          <rect x="4" y="10" width="16" height="12" rx="3" fill="white" />
          <path d="M7 10V7a5 5 0 0110 0V10" fill="none" stroke="white" strokeWidth="2.7" />
        </g>
      )}
    </g>
  )
}
function Door({
  edge: e,
  reverse = false,
  sliding = false,
  entry = false,
}: {
  edge: Edge
  reverse?: boolean
  sliding?: boolean
  entry?: boolean
}) {
  const w = e.to - e.from
  const transform = `${e.horizontal ? `translate(0 ${e.at})` : `translate(${e.at} 0) matrix(0 1 1 0 0 0)`} translate(${reverse ? e.to : e.from} 0) scale(${reverse ? -1 : 1} ${e.sign})`
  return (
    <g transform={transform} stroke="#566374" fill="none">
      <path d={`M0 0H${w}`} stroke="#fff" strokeWidth={entry ? 20 : 13} />
      {sliding ? (
        <>
          <path d={`M0 -6H${w}V6H0Z`} strokeWidth="2.5" fill="#edeff0" />
          <path d={`M0 -2H${w * 0.53}V2H${w}`} strokeWidth="2" />
        </>
      ) : (
        <>
          <path d={`M0 ${w}A${w} ${w} 0 0 0 ${w} 0`} strokeWidth="2.4" />
          <path d={`M0 -5V${w}h5V-5Z`} fill="#fcfcfa" strokeWidth="2.2" />
        </>
      )}
    </g>
  )
}
function FeatureShape({ f, b, small }: { f: Feature; b: Boundary; small?: boolean }) {
  const { x, y, w, h, type } = f
  if (type === 'door') return <Door edge={{ ...asEdge(f, b), sign: 1 }} />
  if (type === 'wall' || type === 'column') {
    const fill = type === 'wall' ? (f.movable ? '#8997aa' : '#39485c') : f.sourceLayer ? '#365aa0' : '#293543'
    return (
      <g
        transform={`translate(${x} ${y})`}
        fill={fill}
        stroke={type === 'column' ? '#263956' : fill}
        strokeWidth={type === 'column' ? 2 : 1}
      >
        {f.circle ? (
          <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} />
        ) : f.profile ? (
          <polygon points={f.profile.map((q) => q.x * w + ',' + q.y * h).join(' ')} />
        ) : (
          <rect width={w} height={h} />
        )}
      </g>
    )
  }
  if (type === 'window') {
    const len = w || h
    return (
      <g
        transform={`translate(${x} ${y}) rotate(${w ? 0 : 90})`}
        stroke="#428cbb"
        strokeWidth={small ? 5 : 2.8}
      >
        <rect y="-9" width={len} height="18" fill="#e1f5ff" />
        <path d={`M0 0H${len}M${len / 2} -9V9M5 -9V9M${len - 5} -9V9`} fill="none" />
      </g>
    )
  }
  if (type === 'main' || type === 'secondary') {
    const e = asEdge(f, b),
      length = w || h
    return (
      <>
        <Door edge={e} entry />
        {!small && (
          <g
            transform={`translate(${x + w / 2} ${y + h / 2}) rotate(${w ? (e.sign === 1 ? 0 : 180) : e.sign === 1 ? -90 : 90})`}
          >
            <path d="M-15 -31H15L0 -11Z" fill={blue} />
            <text
              transform={
                w
                  ? `translate(0 -38) rotate(${e.sign === 1 ? 0 : 180})`
                  : `translate(0 -65) rotate(${e.sign === 1 ? 90 : -90})`
              }
              textAnchor="middle"
              fill={blue}
              fontWeight="600"
              stroke="#f8fafd"
              strokeWidth="6"
              paintOrder="stroke"
              fontFamily={font}
              fontSize={Math.min(23, length / 3.3)}
            >
              {type === 'main' ? '主入口' : '次入口'}
            </text>
          </g>
        )}
      </>
    )
  }
  const pipe = type === 'shaft',
    empty = type === 'void'
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect
        width={w}
        height={h}
        fill={empty ? '#fdd9d7' : pipe ? '#e0e4e8' : '#293543'}
        stroke={empty ? '#e25851' : '#2a3849'}
        strokeWidth={empty ? 4 : 2}
      />
      {(pipe || empty) && (
        <path d={`M0 0L${w} ${h}M${w} 0L0 ${h}`} stroke={empty ? '#e25851' : '#5d6a78'} strokeWidth="3" />
      )}
    </g>
  )
}
function DimensionLine({
  values,
  offset,
  vertical = false,
  dir = 1,
  scale,
}: {
  values: number[]
  offset: number
  vertical?: boolean
  dir?: number
  scale: number
}) {
  const length = values[values.length - 1]
  const pad = dir * directionGap(values)
  function directionGap(v: number[]) {
    return v.length === 2 ? 103 : vertical ? 62 : 73
  }
  return (
    <g
      transform={vertical ? `matrix(0 1 1 0 ${offset} 0)` : `translate(0 ${offset})`}
      stroke={stroke}
      strokeWidth="1.25"
      fill="none"
    >
      <path d={`M-13 ${pad}H${length + 13}`} />
      {values.map((n, i) => {
        const prev = values[i - 1] ?? 0,
          diff = n - prev,
          tx = n - diff / 2,
          ty = pad - 9
        return (
          <g key={n}>
            <path d={`M${n} ${dir * 18}V${pad + dir * 12}M${n - 7} ${pad + 7}l14 -14`} />
            {diff > 86 && (
              <text
                transform={`translate(${tx} ${ty}) ${vertical ? 'matrix(-1 0 0 1 0 0)' : ''}`}
                fontSize={Math.min(22 * scale, diff / 2.8)}
                textAnchor="middle"
                fontFamily={font}
                fill="#526174"
                stroke="none"
              >
                {Math.round(diff * 10)}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}
function Dimensions({ b, rooms, scale }: { b: Boundary; rooms: Room[]; scale: number }) {
  const h = b.h + b.extension.h
  const cuts = (list: number[], end: number) => [
    0,
    ...[...new Set(list)].filter((n) => n > 0 && n < end).sort((a, c) => a - c),
    end,
  ]
  const top = cuts(
    rooms.filter((r) => r.y === 0).flatMap((r) => [r.x, right(r)]),
    b.w,
  )
  const rightSide = cuts([...rooms.filter((r) => right(r) === b.w).flatMap((r) => [r.y, bottom(r)]), b.h], h)
  const leftSide = cuts([...rooms.filter((r) => r.x === 0).flatMap((r) => [r.y, bottom(r)]), b.h], h)
  return (
    <g opacity=".88">
      <DimensionLine values={top} offset={0} dir={-1} scale={scale} />
      <DimensionLine values={leftSide} offset={0} vertical dir={-1} scale={scale} />
      <DimensionLine values={rightSide} offset={b.w} vertical scale={scale} />
      <DimensionLine values={[0, b.w]} offset={h - 37} scale={scale} />
    </g>
  )
}
function heatFill(n: number) {
  return n >= 90 ? '#b9e9cb' : n >= 80 ? '#e4efbd' : n >= 70 ? '#ffe3ab' : '#f7b9b5'
}
export function Plan({
  project: p,
  variant: v,
  layers = defaultLayers,
  evaluation: ev,
  thumbnail = false,
  selection,
  onStart,
  onReadScore,
  textScale = 1,
}: PlanProps) {
  const uid = useId().replace(/:/g, '')
  const b = p.boundary,
    rooms = v.rooms
  const links = connections(rooms, p.cad ? p.features : undefined)
  const visibleFeatures =
    !rooms.length || !p.cad || layers.existing
      ? p.features
      : p.features.filter((f) => f.id === selection?.feature || (!f.movable && f.type !== 'door'))
  const selected =
    rooms.find((r) => r.id === selection?.room) ?? p.features.find((f) => f.id === selection?.feature)
  const bed = rooms.find((r) => r.type === 'master'),
    dining = rooms.find((r) => r.type === 'dining'),
    living = rooms.find((r) => r.type === 'living'),
    entry = p.features.find((f) => f.type === 'main')
  const flow: Point[][] = []
  if (layers.flow && living) {
    const pass = (r: Room) => r.type === 'hall' || p.requirements[r.type].passage
    if (entry) {
      const foyer = rooms.find((r) => overlapEdge(r, asEdge(entry, b)) >= 65)
      const path = foyer ? trip(foyer, living, links, pass) : []
      if (path.length) flow.push([center(entry), ...path])
    }
    for (const goal of [dining, bed, rooms.find((r) => r.type === 'balcony')]) {
      if (!goal) continue
      const path = trip(living, goal, links, pass)
      if (path.length) flow.push(path)
    }
  }
  const outlinePath = outline(b)
  const furniture = layers.furniture
  const adjacent = rooms.flatMap((a, i) =>
    rooms
      .slice(i + 1)
      .flatMap((o) =>
        shared(a, o) && (!selection?.room || a.id === selection.room || o.id === selection.room)
          ? [[a, o]]
          : [],
      ),
  )
  return (
    <g fontFamily={font}>
      <defs>
        <pattern id={uid + 'tile'} width="42" height="42" patternUnits="userSpaceOnUse">
          <path d="M0 42V0H42" stroke="#7693a3" opacity=".18" strokeWidth="1.4" fill="none" />
        </pattern>
        <marker id={uid + 'arrow'} markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto">
          <path d="M0 0L6 3L0 6Z" fill={blue} />
        </marker>
      </defs>
      <g pointerEvents="none">
        <path fill="#fff" d={outlinePath} />
        {rooms.map((r) => (
          <g key={r.id}>
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={layers.heat && ev ? heatFill(ev.rooms[r.id].total) : catalog[r.type][1]}
            />
            {!thumbnail && ['balcony', 'kitchen', 'ensuite', 'bath', 'laundry'].includes(r.type) && (
              <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={`url(#${uid}tile)`} />
            )}
            {furniture && (
              <Furniture room={r} screen={v.screen} flipBath={r.type === 'ensuite' && right(r) === b.w} />
            )}
          </g>
        ))}
        {rooms.map((r) => (
          <rect
            key={r.id}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            fill="none"
            stroke={wall}
            strokeWidth={thumbnail ? 17 : 11}
          />
        ))}
        {links
          .filter((l) => l.style === 'open')
          .map((l, i) => {
            const d = l.horizontal
              ? `M${l.from + 5} ${l.at}H${l.to - 5}`
              : `M${l.at} ${l.from + 5}V${l.to - 5}`
            return (
              <g key={i}>
                <path d={d} stroke={catalog[l.b.type][1]} strokeWidth={thumbnail ? 19 : 12} />
                {!thumbnail && (
                  <path d={d} stroke="#ac9a82" strokeWidth="1.4" strokeDasharray="8 8" opacity=".6" />
                )}
              </g>
            )
          })}
        {onStart &&
          rooms.flatMap((r, i) =>
            rooms.slice(i + 1).map((other) => {
              const x = Math.max(r.x, other.x),
                y = Math.max(r.y, other.y),
                w = Math.min(right(r), right(other)) - x,
                h = Math.min(bottom(r), bottom(other)) - y
              return w > 0 && h > 0 ? (
                <rect
                  key={r.id + other.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill="#ff634944"
                  stroke="#df563d"
                  strokeWidth="3"
                  strokeDasharray="7 5"
                />
              ) : null
            }),
          )}
        <path d={outlinePath} stroke={wall} fill="none" strokeWidth={thumbnail ? 24 : 18} />
        {links
          .filter((l) => l.style !== 'open')
          .map((l) => (
            <Door
              edge={l}
              key={l.a.id}
              reverse={l.a.type === 'bed' && l.a.x === 0}
              sliding={l.style === 'slide'}
            />
          ))}
        {layers.features &&
          visibleFeatures.map((f) => (
            <g
              key={f.id}
              opacity={
                rooms.length && (f.movable || f.type === 'door') && f.id !== selection?.feature ? 0.48 : 1
              }
            >
              <FeatureShape f={f} b={b} small={thumbnail} />
            </g>
          ))}
        {layers.dimensions && !thumbnail && <Dimensions b={b} rooms={rooms} scale={textScale} />}
        {layers.adjacency && (
          <g>
            {adjacent.map(([a, o]) => (
              <g key={a.id + o.id} stroke="#7956c7" strokeWidth="4">
                <line
                  x1={center(a).x}
                  y1={center(a).y}
                  x2={center(o).x}
                  y2={center(o).y}
                  strokeDasharray="10 5"
                />
                <circle cx={center(a).x} cy={center(a).y} r="7" fill="white" />
                <circle cx={center(o).x} cy={center(o).y} r="7" fill="white" />
              </g>
            ))}
          </g>
        )}
        {layers.flow &&
          flow.map((pts, i) => (
            <polyline
              key={i}
              points={pts.map((pt) => `${pt.x},${pt.y}`).join(' ')}
              stroke={blue}
              fill="none"
              strokeWidth="6"
              strokeDasharray="13 9"
              markerEnd={`url(#${uid}arrow)`}
              opacity=".85"
            />
          ))}
        {!thumbnail &&
          layers.labels &&
          rooms.map((r) => {
            const q = labelPoint(r)
            return (
              <g key={r.id}>
                {(layers.flow || layers.adjacency) && r.type !== 'hall' && (
                  <rect
                    x={q.x - 65 * textScale}
                    y={q.y - 42 * textScale}
                    width={130 * textScale}
                    height={82 * textScale}
                    rx="10"
                    fill={layers.heat && ev ? heatFill(ev.rooms[r.id].total) : catalog[r.type][1]}
                    opacity=".91"
                  />
                )}
                <Label r={r} scale={textScale} heat={layers.heat} score={ev?.rooms[r.id]?.total} />
              </g>
            )
          })}
      </g>
      {onStart && (
        <>
          {rooms.map((r) => (
            <rect
              key={r.id}
              className="room-hit"
              data-room={r.id}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill="transparent"
              onPointerDown={(e) => onStart(e, { room: r.id })}
            >
              <title>{`${r.name} · ${area(r).toFixed(1)} ㎡${r.locked ? ' · 已锁定' : ''}`}</title>
            </rect>
          ))}
          {layers.features &&
            visibleFeatures.map((f) =>
              f.profile ? (
                <polygon
                  key={f.id}
                  className="feature-hit"
                  data-feature={f.id}
                  points={f.profile.map((pt) => f.x + f.w * pt.x + ',' + (f.y + f.h * pt.y)).join(' ')}
                  fill="transparent"
                  onPointerDown={(e) => onStart(e, { feature: f.id })}
                />
              ) : (
                <rect
                  key={f.id}
                  className="feature-hit"
                  data-feature={f.id}
                  x={f.x - (f.w ? 0 : 13)}
                  y={f.y - (f.h ? 0 : 13)}
                  height={f.h || 26}
                  width={f.w || 26}
                  fill="transparent"
                  onPointerDown={(e) => onStart(e, { feature: f.id })}
                />
              ),
            )}
          {layers.heat &&
            layers.labels &&
            onReadScore &&
            rooms
              .filter((r) => r.type !== 'hall')
              .map((r) => {
                const q = labelPoint(r)
                return (
                  <rect
                    key={r.id}
                    role="button"
                    tabIndex={0}
                    aria-label={r.name + ' 评分依据'}
                    x={q.x - 48 * textScale}
                    y={q.y}
                    width={96 * textScale}
                    height={32 * textScale}
                    fill="transparent"
                    className="heat-score"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onReadScore(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onReadScore(r.id)
                    }}
                  />
                )
              })}
          {selected && (
            <g>
              <rect
                x={selected.x - (selected.w ? 0 : 12)}
                y={selected.y - (selected.h ? 0 : 12)}
                width={selected.w || 24}
                height={selected.h || 24}
                pointerEvents="none"
                fill="#286bff16"
                stroke={blue}
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
              {'angle' in selected &&
                !selected.locked &&
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 1],
                ].map(([u, v], i) => (
                  <rect
                    key={i}
                    x={selected.x + selected.w * u - 10 * textScale}
                    y={selected.y + selected.h * v - 10 * textScale}
                    width={20 * textScale}
                    height={20 * textScale}
                    fill="white"
                    stroke={blue}
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                    style={{ cursor: i % 2 ? 'nesw-resize' : 'nwse-resize' }}
                    onPointerDown={(e) => onStart(e, { room: selected.id, corner: i })}
                  />
                ))}
            </g>
          )}
        </>
      )}
    </g>
  )
}
export function MiniPlan({
  project,
  variant,
  big = false,
}: {
  project: Project
  variant: Variant
  big?: boolean
}) {
  const b = project.boundary
  return (
    <svg
      className={big ? 'big-plan' : 'mini-plan'}
      aria-label={`方案 ${variant.id} 缩略图`}
      viewBox={`-28 -28 ${b.w + 56} ${b.h + b.extension.h + 56}`}
    >
      <Plan
        project={project}
        variant={variant}
        thumbnail={!big}
        layers={{ ...defaultLayers, dimensions: false }}
      />
    </svg>
  )
}

// This is also rendered on the command line for the sample SVG and the export test.
export function PlanSheet({
  project: p,
  variant: v,
  evaluation: e,
  ref,
}: {
  project: Project
  variant: Variant
  evaluation: Evaluation
  ref?: Ref<SVGSVGElement>
}) {
  const b = p.boundary,
    h = b.h + b.extension.h
  const report = areaReport(b, v),
    cols = b.w >= 1000 ? 3 : 2
  const fullHeight =
    h + 465 + (isCadBase(p) ? 0 : report.issue ? 60 : 78 + Math.ceil(report.rows.length / cols) * 45)
  return (
    <svg
      ref={ref}
      className="file-preview"
      xmlns="http://www.w3.org/2000/svg"
      width={b.w + 300}
      height={fullHeight}
      viewBox={`-150 -240 ${b.w + 300} ${fullHeight}`}
      fontFamily="Arial, Microsoft YaHei, sans-serif"
    >
      <rect x={-150} y={-240} width={b.w + 300} height={fullHeight} fill="#fff" />
      <text
        y={-160}
        fontSize={Math.min(40, (b.w - 145) / (p.name.length + 6))}
        fontWeight="bold"
        fill="#1d2c40"
      >
        {p.name} · {isCadBase(p) ? baseName(p) : '方案 ' + v.id}
      </text>
      <text y={-160} x={b.w} textAnchor="end" fontSize="30" fill="#1c66ef">
        PlanFlow
      </text>
      <Plan project={p} variant={v} />
      {isCadBase(p) ? (
        <text y={h + 137} fontSize={Math.min(29, b.w / 32)} fill="#203650">
          外框 {gross(b).toFixed(2)} ㎡　建筑要素 {p.features.length} 个　{p.cad?.method}
        </text>
      ) : (
        <>
          <text y={h + 137} fontSize={Math.min(29, b.w / 32)} fill="#203650">
            {gross(b).toFixed(2)} ㎡　综合评分 {e.total}　硬约束{' '}
            {e.checks.filter((c) => !c.errors.length).length}/{e.checks.length} 通过
          </text>
          <text y={h + 184} fontSize={Math.min(24, b.w / 52)} fill="#405067">
            {dimensions.map((k) => `${dimensionNames[k]} ${e.scores[k]}`).join('　')}
          </text>
          <text y={h + 244} fontSize={Math.min(26, b.w / 28)} fill="#253c5b" fontWeight="bold">
            {report.issue ? '占比暂停：' + report.issue : '房间面积与占比　/　按外框面积'}
          </text>
          {!report.issue &&
            report.rows.map((r, i) => (
              <g
                key={r.key}
                transform={`translate(${((i % cols) * b.w) / cols} ${h + 290 + Math.floor(i / cols) * 45})`}
              >
                <rect y={-16} width={14} height={14} fill={areaColors[r.kind]} />
                <text x={22} fill="#3c526d" fontSize={Math.min(23, (b.w / cols - 34) / (r.name.length + 12))}>
                  {r.name}　{r.sqm.toFixed(2)} ㎡　{percent(r.share)}
                </text>
              </g>
            ))}
        </>
      )}
    </svg>
  )
}
