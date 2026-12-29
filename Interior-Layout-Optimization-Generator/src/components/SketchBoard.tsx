import { useRef, useState, type PointerEvent } from 'react'
import {
  Check,
  Focus,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  SquareDashed,
  Trash2,
  Undo2,
  Waypoints,
} from 'lucide-react'
import { bounds, rectangle, type Segment } from '../engine/cad/contours'
import { distance } from '../engine/geometry'
import { clamp, type Point } from '../engine/model'
import { straighten } from '../engine/sketch/vision'
import type { SketchImage } from '../engine/sketch/reader'
import { angleAt, validRing, type Verification } from '../engine/sketch/calibration'

export type Drawing = { ring: Point[]; walls: Segment[] }
export type Mode = 'select' | 'outline' | 'wall'
const modes = [
  ['select', MousePointer2, '调整角点'],
  ['outline', Waypoints, '重描外框'],
  ['wall', PenLine, '补画墙线'],
] as const
const zero = { x: 0, y: 0 }
type Gesture = { start: Point; pan: Point; vertex?: number; source: Drawing; shift: boolean }
export function SketchBoard({
  image,
  drawing,
  update,
  index,
  focus,
  mode,
  switchMode,
  undo,
  redo,
  rotate,
  reset,
  verified,
  corner,
}: {
  image: SketchImage
  drawing: Drawing
  update: (d: Drawing) => void
  index: number
  focus: (n: number) => void
  mode: Mode
  switchMode: (m: Mode) => void
  undo?: () => void
  redo?: () => void
  rotate: () => void
  reset: () => void
  verified: Verification
  corner: number
}) {
  const { w, h } = image,
    { ring, walls } = drawing
  const [view, setView] = useState<'叠加' | '原图' | '线稿'>('叠加')
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState(zero),
    [from, startWall] = useState<Point>()
  const [floating, preview] = useState<Point[]>(),
    [wall, selectWall] = useState<number>()
  const svg = useRef<SVGSVGElement>(null),
    gesture = useRef<Gesture | null>(null)
  const points = floating ?? ring,
    scale = Math.max(w / 635, h / 414) / zoom
  const point = (e: PointerEvent) => {
    const matrix = svg.current!.getScreenCTM()!.inverse(),
      p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix)
    return { x: p.x, y: p.y }
  }
  const local = (e: PointerEvent) => {
    const p = point(e)
    return {
      x: clamp(Math.round((p.x - w / 2 - pan.x) / zoom + w / 2), 0, w),
      y: clamp(Math.round((p.y - h / 2 - pan.y) / zoom + h / 2), 0, h),
    }
  }
  const fit = () => {
    setZoom(1)
    setPan(zero)
  }
  const changeZoom = (factor: number) => {
    const z = clamp(zoom * factor, 1, 6)
    setPan(z === 1 ? zero : { x: (pan.x * z) / zoom, y: (pan.y * z) / zoom })
    setZoom(z)
  }
  const select = (n: number) => {
    selectWall(undefined)
    focus(n)
  }
  const finish = () => {
    if (validRing(ring)) {
      switchMode('select')
      select(0)
    }
  }
  function setTool(tool: Mode) {
    startWall(undefined)
    selectWall(undefined)
    setView('叠加')
    if (tool === 'outline' && mode !== 'outline') {
      update({ ...drawing, ring: [] })
      select(0)
    }
    switchMode(tool)
  }
  function start(e: PointerEvent, vertex?: number) {
    e.stopPropagation()
    e.preventDefault()
    const loc = local(e)
    if (e.button === 0 && view !== '原图') {
      if (mode === 'outline') {
        if (vertex === 0 && ring.length >= 3) {
          finish()
          return
        }
        if (ring.length >= 64) return
        const prev = ring.at(-1)
        if (prev && !e.altKey) {
          if (Math.abs(loc.x - prev.x) < scale * 6) loc.x = prev.x
          if (Math.abs(loc.y - prev.y) < scale * 6) loc.y = prev.y
        }
        if (!prev || distance(prev, loc) > scale * 2) {
          update({ ...drawing, ring: [...ring, loc] })
          select(ring.length)
        }
        return
      }
      if (mode === 'wall') {
        if (!from) {
          startWall(loc)
          return
        }
        if (!e.altKey) {
          if (Math.abs(from.x - loc.x) < scale * 8) loc.x = from.x
          if (Math.abs(from.y - loc.y) < scale * 8) loc.y = from.y
        }
        if (distance(from, loc) > scale * 5) update({ ...drawing, walls: [...walls, { a: from, b: loc }] })
        startWall(undefined)
        return
      }
      if (vertex !== undefined) select(vertex)
      else selectWall(undefined)
    }
    gesture.current = {
      start: point(e),
      pan,
      source: drawing,
      vertex: e.button === 0 ? vertex : undefined,
      shift: e.altKey,
    }
    svg.current!.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    const drag = gesture.current
    if (!drag) return
    const pos = point(e),
      dx = pos.x - drag.start.x,
      dy = pos.y - drag.start.y
    if (Math.abs(dx) + Math.abs(dy) < scale * 0.5 && !floating) return
    if (drag.vertex === undefined) {
      setPan({
        x: clamp(drag.pan.x + dx, -w * zoom * 0.43, w * zoom * 0.43),
        y: clamp(drag.pan.y + dy, -h * zoom * 0.43, h * zoom * 0.43),
      })
      return
    }
    const verts = drag.source.ring,
      at = drag.vertex,
      old = verts[at]
    const next = {
      x: clamp(Math.round(old.x + dx / zoom), 0, w),
      y: clamp(Math.round(old.y + dy / zoom), 0, h),
    }
    if (!drag.shift && !e.altKey) {
      for (const adj of [verts[(at + 1) % verts.length], verts[(at + verts.length - 1) % verts.length]]) {
        if (Math.abs(next.x - adj.x) < 6 * scale) next.x = adj.x
        if (Math.abs(next.y - adj.y) < 6 * scale) next.y = adj.y
      }
    }
    preview(verts.map((p, i) => (i === at ? next : p)))
  }
  function end() {
    if (gesture.current && floating) update({ ...drawing, ring: floating })
    gesture.current = null
    preview(undefined)
  }
  const hint =
    mode === 'outline'
      ? '依次点击外框顶点，点回 1 号点或点击「闭合」'
      : mode === 'wall'
        ? from
          ? '点击墙线终点'
          : '点击起点，再点击终点'
        : '拖动蓝点调整外框，点击边上 ＋ 插点；选中墙线可删除。'
  return (
    <div className="ink-board">
      <div className="ink-tools">
        {modes.map(([key, Icon, label]) => (
          <button key={key} title={label} aria-pressed={mode === key} onClick={() => setTool(key)}>
            <Icon size={15} />
            {label}
          </button>
        ))}
        <i />
        <button
          title="撤销草图修改"
          disabled={!undo}
          onClick={() => {
            startWall(undefined)
            selectWall(undefined)
            undo?.()
          }}
        >
          <Undo2 size={16} />
        </button>
        <button
          title="重做草图修改"
          disabled={!redo}
          onClick={() => {
            selectWall(undefined)
            redo?.()
          }}
        >
          <Redo2 size={16} />
        </button>
        <button title="旋转图片并重新识别" onClick={rotate}>
          <RotateCw size={16} />
        </button>
        <button
          title="恢复自动识别的轮廓和墙线"
          onClick={() => {
            reset()
            startWall(undefined)
            selectWall(undefined)
            fit()
          }}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="ink-paper">
        <svg
          aria-label="草图轮廓校对画布"
          ref={svg}
          viewBox={`0 0 ${w} ${h}`}
          className={view === '原图' || mode === 'select' ? 'ink-grab' : 'ink-draw'}
          onPointerDown={(e) => start(e)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={() => {
            gesture.current = null
            preview(undefined)
          }}
          onWheel={(e) => changeZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15)}
        >
          <g
            transform={`translate(${pan.x + w / 2} ${pan.y + h / 2}) scale(${zoom}) translate(${-w / 2} ${-h / 2})`}
          >
            {view !== '线稿' && (
              <image
                width={w}
                height={h}
                href={image.url}
                opacity={view === '原图' ? 1 : 0.72}
                pointerEvents="none"
              />
            )}
            {view !== '原图' && (
              <>
                <path
                  pointerEvents="none"
                  d={
                    points.length
                      ? 'M' +
                        points.map((p) => `${p.x} ${p.y}`).join('L') +
                        (mode !== 'outline' && points.length >= 3 ? 'Z' : '')
                      : ''
                  }
                  stroke={!floating && mode !== 'outline' && !validRing(points) ? '#d7523c' : '#246af5'}
                  strokeWidth={scale * 2.7}
                  fill={mode === 'outline' ? 'none' : '#226cf511'}
                  strokeLinejoin="round"
                />
                {walls.map(({ a, b }, i) => (
                  <g
                    key={i}
                    className="ink-wall"
                    onPointerDown={(e) => {
                      if (mode === 'select') {
                        e.stopPropagation()
                        selectWall(i)
                      }
                    }}
                  >
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={i === wall ? '#eb7044' : '#10997f'}
                      strokeWidth={scale * (wall === i ? 5 : 3)}
                      strokeLinecap="round"
                    />
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={scale * 12} />
                  </g>
                ))}
                {points.map((p, i) => {
                  const q = points[(i + 1) % points.length],
                    mid = { x: (q.x + p.x) / 2, y: (q.y + p.y) / 2 }
                  return (
                    <g key={i}>
                      {mode === 'select' && points.length < 64 && distance(p, q) > 65 * scale && (
                        <g
                          className="ink-mid"
                          transform={`translate(${mid.x} ${mid.y}) scale(${scale})`}
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            const ring = [...points]
                            ring.splice(i + 1, 0, mid)
                            update({ ...drawing, ring })
                            select(i + 1)
                          }}
                        >
                          <circle r="7.5" fill="white" stroke="#236af4" strokeWidth="1.3" />
                          <path d="M-4 0H4M0 -4V4" stroke="#236af4" strokeWidth="1.6" />
                        </g>
                      )}
                      <g
                        transform={`translate(${p.x} ${p.y}) scale(${scale})`}
                        className="ink-node"
                        onPointerDown={(e) => start(e, i)}
                      >
                        {i === corner && <circle r="14" stroke="#3078ff" fill="#246af51f" strokeWidth="1" />}
                        <circle
                          r={i === index ? 10 : 8.5}
                          fill={i === index ? '#1e60e8' : 'white'}
                          stroke="#2567ec"
                          strokeWidth="1.8"
                        />
                        <text
                          y="3.8"
                          textAnchor="middle"
                          fill={i === index ? 'white' : '#2056af'}
                          fontSize="10.5"
                          fontWeight="650"
                        >
                          {i + 1}
                        </text>
                      </g>
                    </g>
                  )
                })}
                {from && <circle cx={from.x} cy={from.y} r={scale * 5} fill="#14a582" />}
              </>
            )}
          </g>
        </svg>
        <nav>
          {(['叠加', '原图', '线稿'] as const).map((t) => (
            <button key={t} aria-pressed={t === view} onClick={() => setView(t)}>
              {t}
            </button>
          ))}
        </nav>
        <div className="ink-zoom">
          <button title="缩小草图" disabled={zoom === 1} onClick={() => changeZoom(1 / 1.2)}>
            <Minus size={14} />
          </button>
          {Math.round(zoom * 100)}%
          <button title="放大草图" onClick={() => changeZoom(1.2)}>
            <Plus size={14} />
          </button>
          <button title="适应草图" onClick={fit}>
            <Focus size={15} />
          </button>
        </div>
      </div>
      <div className="ink-legend">
        <span>
          <i />
          外框 · {ring.length} 个角点
        </span>
        <span>
          <i />
          参考墙 · {walls.length} 段
        </span>
        {mode === 'outline' ? (
          <button className="link-btn ml-auto" disabled={!validRing(ring)} onClick={finish}>
            <Check size={15} />
            闭合外框
          </button>
        ) : wall !== undefined && walls[wall] ? (
          <button
            className="link-btn ml-auto"
            onClick={() => {
              update({ ...drawing, walls: walls.filter((_, i) => i !== wall) })
              selectWall(undefined)
            }}
          >
            <Trash2 size={14} />
            删除墙线
          </button>
        ) : (
          <>
            <button
              className="link-btn ml-auto"
              disabled={ring.length < 3}
              title="将接近水平、垂直的边规整到直角"
              onClick={() => update({ ...drawing, ring: straighten(ring, 13) })}
            >
              直角规整
            </button>
            <button
              className="link-btn"
              disabled={ring.length < 3 || bounds(ring).w === 0 || bounds(ring).h === 0}
              title="按轮廓的外接矩形重建"
              onClick={() => {
                update({ ...drawing, ring: rectangle(bounds(ring)) })
                select(0)
              }}
            >
              <SquareDashed size={14} />
              矩形框
            </button>
          </>
        )}
      </div>
      <p className="ink-hint">{view === '原图' ? '原图模式仅查看，切回叠加后可编辑。' : hint}</p>
      {ring.length >= 3 && mode !== 'outline' && (
        <div className="ink-inspect">
          <b>角点 {index + 1}</b>
          <span>
            内角 <strong>{(verified.angles[index] ?? angleAt(ring, index)).toFixed(1)}°</strong>
          </span>
          <span>
            至 {((index + 1) % ring.length) + 1} 号点{' '}
            <strong>
              {verified.lengths[index] ? `${(verified.lengths[index] / 100).toFixed(3)} m` : '待校准'}
            </strong>
          </span>
          <button
            className="tiny-btn ml-auto"
            title="删除选中角点"
            disabled={ring.length <= 3}
            onClick={() => {
              update({ ...drawing, ring: ring.filter((_, i) => i !== index) })
              select(0)
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
