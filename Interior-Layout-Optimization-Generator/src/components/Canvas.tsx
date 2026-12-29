import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent } from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Focus,
  Hand,
  Layers3,
  LockKeyhole,
  Minus,
  MousePointer2,
  Network,
  Plus,
  Route,
  Ruler,
  Sparkles,
  Thermometer,
  X,
} from 'lucide-react'
import {
  clamp,
  isCadBase,
  elementNames,
  right,
  bottom,
  updateRoom,
  type ElementKind,
  type Point,
  type Project,
} from '../engine/model'
import { distance, snapFeature } from '../engine/geometry'
import { makeFeature } from '../engine/io'
import { parseIntent } from '../engine/generator'
import { defaultLayers, Plan, type Layers, type Target } from './Plan'
import { useOutside, type Shared } from './ui'

type Tool = 'select' | 'pan' | 'measure'
type Gesture = {
  kind: Tool
  origin: Point
  start: Point
  offset: Point
  target: Target
  original: Project
  group: string
}
const zero = { x: 0, y: 0 }
const layerTitles: Record<keyof Layers, string> = {
  furniture: '家具轮廓',
  labels: '名称与面积',
  dimensions: '尺寸标注',
  features: '入口与限制',
  existing: '现状墙与室内门',
  grid: '画布网格',
  flow: '动线分析',
  heat: '评分热力图',
  adjacency: '相邻关系',
}
const tools = [
  { key: 'select', icon: MousePointer2, title: '选择 / 移动 (V)' },
  { key: 'pan', icon: Hand, title: '平移 (H / 空格)' },
  { key: 'measure', icon: Ruler, title: '测量距离 (M)' },
] as const
function Compass() {
  return (
    <svg className="compass" viewBox="0 0 44 67" fill="none" aria-label="指北针">
      <text x="22" y="13" textAnchor="middle" fontSize="14" fontWeight="650" fill="#354154">
        N
      </text>
      <circle cx="22" cy="42" r="16.5" stroke="#8491a3" strokeWidth="1.2" />
      <path d="M22 19L14.1 55L22 49Z" fill="#364357" />
      <path d="M22 19L30 55L22 49Z" fill="white" stroke="#364357" strokeWidth="1.35" />
      <path d="M2 42h7m26 0h7" stroke="#728095" />
    </svg>
  )
}
function Prompt({
  run,
  message,
  dismiss,
}: {
  run: (text: string) => void
  message: string
  dismiss: () => void
}) {
  const [value, setValue] = useState('')
  const [focused, setFocus] = useState(false)
  const intents = parseIntent(value)
  return (
    <form
      className="prompt"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) {
          run(value)
          setValue('')
          setFocus(false)
        } else e.currentTarget.querySelector('input')?.focus()
      }}
    >
      {((focused && value.trim()) || message) && (
        <div className="intent-preview">
          <div className="flex items-center justify-between">
            <b className="blue">{message ? '优化结果' : '已识别的设计意图'}</b>
            <button
              className="tiny-btn"
              type="button"
              onClick={() => {
                dismiss()
                setFocus(false)
              }}
              aria-label="关闭意图"
            >
              <X size={15} />
            </button>
          </div>
          {message ? (
            <p>{message}</p>
          ) : intents.length ? (
            intents.map((c) => <p key={c.type}>＋ {c.explanation}</p>)
          ) : (
            <p>暂未识别关键词，提交后将按当前权重重新探索布局。</p>
          )}
        </div>
      )}
      <Sparkles size={21} className="blue" strokeWidth={2} />
      <input
        aria-label="AI 设计指令"
        value={value}
        placeholder="输入 AI 设计指令，例如：让主卧更安静，厨房靠近餐厅…"
        onChange={(e) => {
          setValue(e.target.value)
          dismiss()
          setFocus(true)
        }}
        onFocus={() => setFocus(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setFocus(false)
        }}
      />
      <button className="send-btn" title="发送设计指令" type="submit">
        <ArrowUp size={20} strokeWidth={2.2} />
      </button>
    </form>
  )
}
export function Canvas({
  project: p,
  edit,
  open,
  variant: v,
  evaluation: e,
  selection,
  select,
  placing,
  place,
  notify,
  run,
  message,
  dismiss,
  resetKey,
}: Shared & {
  placing?: ElementKind
  place: (k?: ElementKind) => void
  run: (text: string) => void
  message: string
  dismiss: () => void
  resetKey: number
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 840, h: 665 })
  const [zoom, setZoom] = useState(1),
    [offset, setOffset] = useState(zero)
  const [tool, setTool] = useState<Tool>('select'),
    [space, setSpace] = useState(false)
  const [layers, setLayers] = useState(defaultLayers),
    [menu, setMenu] = useState(false)
  const [measure, setMeasure] = useState<[Point, Point]>()
  const gesture = useRef<Gesture | null>(null)
  const menuRef = useOutside(() => setMenu(false))
  const b = p.boundary,
    fullH = b.h + b.extension.h
  const head = isCadBase(p) ? 70 : size.h < 480 ? 43 : 49,
    foot = size.h < 480 ? 54 : 78
  const unit = Math.min(
    (size.w - 24) / (b.w + (layers.dimensions ? 210 : 42)),
    (size.h - head - foot) / (fullH + (layers.dimensions ? 212 : 105)),
  )
  const px = Math.max(0.05, unit * zoom)
  const ox = (size.w - b.w * px) / 2 + offset.x,
    oy = (size.h - fullH * px + head - foot) / 2 + offset.y
  const effective = space ? 'pan' : placing ? 'select' : tool
  const fit = () => {
    setZoom(1)
    setOffset(zero)
  }
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height }),
    )
    observer.observe(svg.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    fit()
    setLayers(defaultLayers)
    setMeasure(undefined)
    setTool('select')
  }, [resetKey])
  useEffect(() => {
    if (placing || selection.feature) setLayers((l) => ({ ...l, features: true }))
  }, [placing, selection.feature])
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.closest('input,select,textarea,dialog,button,[contenteditable]')) return
      const k = ev.key.toLowerCase()
      if (ev.code === 'Space') {
        ev.preventDefault()
        setSpace(true)
      }
      if (k === 'escape') {
        setMeasure(undefined)
        setTool('select')
        place()
        select({})
        dismiss()
      }
      if (!ev.ctrlKey && !ev.metaKey) {
        if (k === 'v') setTool('select')
        if (k === 'h') setTool('pan')
        if (k === 'm') setTool('measure')
        if (k === '0') fit()
      }
    }
    const up = (ev: KeyboardEvent) => {
      if (ev.code === 'Space') setSpace(false)
    }
    const blur = () => setSpace(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [place, select, dismiss])
  function zoomTo(z: number, point: Point = { x: size.w / 2, y: (size.h + head - foot) / 2 }) {
    z = clamp(z, 0.4, 3.5)
    const cx = size.w / 2,
      cy = (size.h + head - foot) / 2
    setOffset({
      x: point.x - cx - ((point.x - cx - offset.x) * z) / zoom,
      y: point.y - cy - ((point.y - cy - offset.y) * z) / zoom,
    })
    setZoom(z)
  }
  function screen(ev: ReactPointerEvent | WheelEvent) {
    const box = svg.current!.getBoundingClientRect()
    return { x: ev.clientX - box.left, y: ev.clientY - box.top }
  }
  function toPlan(m: Point) {
    return { x: Math.round((m.x - ox) / px), y: Math.round((m.y - oy) / px) }
  }
  function start(ev: ReactPointerEvent, target: Target = {}) {
    if (ev.button > 1) return
    ev.stopPropagation()
    ev.preventDefault()
    document.activeElement instanceof HTMLElement && document.activeElement.blur()
    const origin = screen(ev),
      start = toPlan(origin)
    if (placing) {
      const feature = makeFeature(placing, b, start)
      edit({ ...p, features: [...p.features, feature] })
      select({ feature: feature.id })
      place()
      notify(`已添加${elementNames[placing]}`)
      return
    }
    const kind = ev.button === 1 ? 'pan' : effective
    if (kind === 'measure') setMeasure([start, start])
    if (kind === 'select') {
      select({ room: target.room, feature: target.feature })
      if (v.rooms.some((r) => r.id === target.room && r.locked)) return
      if (!target.room && !target.feature) return
    }
    svg.current!.setPointerCapture(ev.pointerId)
    gesture.current = { kind, origin, start, offset, original: p, target, group: crypto.randomUUID() }
  }
  function move(ev: ReactPointerEvent) {
    const g = gesture.current
    if (!g) return
    const m = screen(ev),
      dx = m.x - g.origin.x,
      dy = m.y - g.origin.y
    if (g.kind === 'pan') {
      setOffset({ x: g.offset.x + dx, y: g.offset.y + dy })
      return
    }
    if (g.kind === 'measure') {
      setMeasure([g.start, toPlan(m)])
      return
    }
    if (Math.hypot(dx, dy) < 2) return
    const src = g.original,
      rooms = src.variants.find((o) => o.id === src.active)!.rooms
    const obj =
      rooms.find((r) => r.id === g.target.room) ?? src.features.find((f) => f.id === g.target.feature)
    if (!obj) return
    const step = ev.altKey ? 1 : 5
    const delta = (n: number) => Math.round(n / px / step) * step
    const sx = delta(dx),
      sy = delta(dy)
    if ('angle' in obj) {
      const anchors = rooms.filter((o) => o.id !== obj.id)
      const xs = [0, b.w, ...anchors.flatMap((o) => [o.x, right(o)])],
        ys = [0, b.h, fullH, ...anchors.flatMap((o) => [o.y, bottom(o)])]
      function snap(n: number, anchors: number[], size = 0) {
        if (ev.altKey) return n
        const best = anchors
          .flatMap((a) => [a, a - size])
          .reduce((a, c) => (Math.abs(c - n) < Math.abs(a - n) ? c : a))
        return Math.abs(best - n) < Math.min(12, 5 / px) ? best : n
      }
      const corner = g.target.corner
      let { x, y, w, h } = obj
      if (corner === undefined) {
        x = snap(x + sx, xs, w)
        y = snap(y + sy, ys, h)
      } else {
        if (corner === 0 || corner === 3) {
          x = Math.min(right(obj) - 65, snap(x + sx, xs))
          w = right(obj) - x
        } else w = Math.max(65, snap(right(obj) + sx, xs) - x)
        if (corner === 0 || corner === 1) {
          y = Math.min(bottom(obj) - 65, snap(y + sy, ys))
          h = bottom(obj) - y
        } else h = Math.max(65, snap(bottom(obj) + sy, ys) - y)
      }
      x = clamp(x, -w + 45, b.w - 45)
      y = clamp(y, -h + 45, fullH - 45)
      edit(updateRoom(src, obj.id, { x, y, w, h }), g.group)
    } else {
      const f = snapFeature({ ...obj, x: obj.x + sx, y: obj.y + sy }, b)
      edit({ ...src, features: src.features.map((o) => (o.id === obj.id ? f : o)) }, g.group)
    }
  }
  function toggle(key: keyof Layers) {
    setLayers({
      ...layers,
      ...(key === 'existing' && !layers.existing ? { features: true } : {}),
      [key]: !layers[key],
    })
    if (key === 'features' && selection.feature) select({})
  }
  const locked = v.rooms.filter((r) => r.locked).length
  const issues = isCadBase(p) ? [] : e.checks.filter((c) => c.errors.length)
  return (
    <div
      className={'canvas ' + (layers.grid ? 'grid-paper' : '')}
      style={{
        backgroundPosition: `${ox}px ${oy}px`,
        backgroundSize: `${clamp(px * 50, 14, 58)}px ${clamp(px * 50, 14, 58)}px`,
      }}
    >
      <svg
        className={`drawing tool-${effective} ${placing ? 'placing' : ''}`}
        ref={svg}
        aria-label="住宅平面图编辑画布"
        onPointerDown={(ev) => start(ev)}
        onPointerMove={move}
        onPointerUp={() => (gesture.current = null)}
        onPointerCancel={() => (gesture.current = null)}
        onLostPointerCapture={() => (gesture.current = null)}
        onWheel={(ev) => zoomTo(zoom * (ev.deltaY < 0 ? 1.12 : 1 / 1.12), screen(ev))}
      >
        <g transform={`translate(${ox} ${oy}) scale(${px})`}>
          <Plan
            project={p}
            variant={v}
            layers={layers}
            textScale={clamp(0.45 / px, 0.94, 1.3)}
            selection={selection}
            onStart={start}
            onReadScore={
              effective === 'select' && !placing
                ? (room) => open({ type: 'score', target: { id: v.id, room } })
                : undefined
            }
            evaluation={e}
          />
          {measure && effective === 'measure' && (
            <g pointerEvents="none" stroke="#2468ef" strokeWidth={2 / px} fill="white">
              <line x1={measure[0].x} y1={measure[0].y} x2={measure[1].x} y2={measure[1].y} />
              {measure.map((m, i) => (
                <circle key={i} cx={m.x} cy={m.y} r={4 / px} />
              ))}
              <text
                x={(measure[0].x + measure[1].x) / 2}
                y={(measure[0].y + measure[1].y) / 2 - 10 / px}
                textAnchor="middle"
                fill="#1557ca"
                stroke="white"
                strokeWidth={3 / px}
                paintOrder="stroke"
                fontSize={14 / px}
              >
                {(distance(...measure) / 100).toFixed(2)} m
              </text>
            </g>
          )}
        </g>
      </svg>
      <div className="canvas-toolbar floating">
        {tools.map((t) => (
          <button
            className={effective === t.key && !placing ? 'chosen' : ''}
            key={t.key}
            title={t.title}
            onClick={() => {
              setTool(t.key)
              place()
              setMeasure(undefined)
            }}
          >
            <t.icon size={18} fill={t.key === 'select' && effective === t.key ? 'currentColor' : 'none'} />
          </button>
        ))}
        <i />
        <div ref={menuRef} className="relative">
          <button
            className={'layer-label ' + (menu ? 'chosen' : '')}
            onClick={() => setMenu(!menu)}
            title="图层与分析"
          >
            <Layers3 size={17} />
            图层
            <ChevronDown size={13} />
          </button>
          {menu && (
            <div className="popup layer-menu">
              {(Object.keys(layerTitles) as (keyof Layers)[])
                .filter((k) =>
                  isCadBase(p) ? ['features', 'grid', 'dimensions'].includes(k) : k !== 'existing' || p.cad,
                )
                .map((k) => (
                  <button key={k} onClick={() => toggle(k)}>
                    <span className={'checkmark ' + (layers[k] ? 'on' : '')}>
                      {layers[k] && <Check size={12} />}
                    </span>
                    {layerTitles[k]}
                  </button>
                ))}
            </div>
          )}
        </div>
        {!isCadBase(p) && <i />}
        {!isCadBase(p) &&
          (
            [
              ['flow', Route],
              ['heat', Thermometer],
              ['adjacency', Network],
            ] as const
          ).map(([k, Icon]) => (
            <button
              key={k}
              className={layers[k] ? 'chosen' : ''}
              title={layerTitles[k]}
              onClick={() => toggle(k)}
            >
              <Icon size={17} />
            </button>
          ))}
      </div>
      <div className="canvas-zoom floating">
        <button title="缩小" onClick={() => zoomTo(zoom / 1.15)}>
          <Minus size={16} />
        </button>
        <button className="pct" onClick={fit} title="恢复 100%">
          {Math.round(zoom * 100)}%
        </button>
        <button title="放大" onClick={() => zoomTo(zoom * 1.15)}>
          <Plus size={16} />
        </button>
        <i />
        <button onClick={fit} title="适应画布 (0)">
          <Focus size={17} />
        </button>
      </div>
      <Compass />
      <div className="canvas-info">
        {placing ? (
          <button className="state-pill" onClick={() => place()}>
            点击放置{elementNames[placing]} <X size={13} />
          </button>
        ) : effective === 'measure' ? (
          <button className="state-pill" onClick={() => setTool('select')}>
            拖动测距 <X size={13} />
          </button>
        ) : (
          locked > 0 && (
            <span className="state-pill">
              <LockKeyhole size={13} />
              已锁定 {locked} 个空间
            </span>
          )
        )}
        {issues.length > 0 && (
          <button className="state-pill bad" onClick={() => open({ type: 'checks' })}>
            {issues.length} 项硬约束未通过
          </button>
        )}
        {layers.heat && (
          <span className="state-pill heat-key">
            <i />
            低分 → 高分
          </span>
        )}
      </div>
      <div className="scale" style={{ width: zoom > 1.55 ? px * 100 : px * 200 }}>
        <span>0</span>
        <span>{zoom > 1.55 ? 1 : 2} m</span>
      </div>
      <Prompt run={run} message={message} dismiss={dismiss} />
    </div>
  )
}
