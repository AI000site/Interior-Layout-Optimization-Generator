import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Check,
  ChevronRight,
  FileUp,
  Focus,
  Layers3,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import {
  activeVariant,
  clamp,
  elementNames,
  elementTypes,
  gross,
  type ElementKind,
  type Feature,
  type Project,
} from '../engine/model'
import { featureArea } from '../engine/geometry'
import { cadAdapter, makeFeature, resizeShell } from '../engine/io'
import { CadSession } from '../engine/cad/session'
import { roles, units, type Options, type Outcome, type Role, type Unit } from '../engine/cad/recognize'
import { Plan, defaultLayers } from './Plan'
import { FeatureEditor } from './RightPanel'
import { Dialog, Feedback, NumberField, type Shared } from './ui'

const unitNames: Record<Unit, string> = {
  mm: '毫米 mm',
  cm: '厘米 cm',
  m: '米 m',
  in: '英寸 in',
  ft: '英尺 ft',
  dm: '分米 dm',
}
const roleKeys = Object.keys(roles) as Role[]
const unitKeys = Object.keys(units) as Unit[]
const keys: ElementKind[] = ['wall', 'column', 'window', 'door', 'main', 'secondary', 'shaft', 'void']
const origin = { x: 0, y: 0 }
function DrawingPreview({
  draft,
  id,
  select,
  underlay,
  original,
}: {
  draft: Project
  id: string
  select: (id: string) => void
  underlay?: string
  original?: Project
}) {
  const [mode, setMode] = useState(0),
    [zoom, setZoom] = useState(1),
    [offset, setOffset] = useState(origin)
  const drag = useRef<{ x: number; y: number; off: typeof origin }>(null)
  const b = draft.boundary,
    fullH = b.h + b.extension.h
  const canvas = useRef<SVGSVGElement>(null)
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drag.current) return
    const { x, y, off } = drag.current,
      scale = e.currentTarget.getScreenCTM()?.a || 1
    setOffset({ x: off.x + (e.clientX - x) / scale, y: off.y + (e.clientY - y) / scale })
  }
  const pad = Math.max(80, Math.max(b.w, fullH) * 0.07)
  const zoomBy = (f: number) => {
    const k = clamp(zoom * f, 1, 9)
    setZoom(k)
    if (k === 1) setOffset(origin)
  }
  return (
    <div className="cad-view">
      <div className="cad-view-tools">
        {underlay ? (
          <nav>
            {['识别结果', '原始线稿', '叠加'].map((label, i) => (
              <button key={i} className={mode === i ? 'current' : ''} onClick={() => setMode(i)}>
                {label}
              </button>
            ))}
          </nav>
        ) : (
          <b>图纸预览</b>
        )}
        <div>
          <button title="缩小预览" onClick={() => zoomBy(0.72)} disabled={zoom <= 1}>
            <Minus size={15} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button title="放大预览" onClick={() => zoomBy(1.4)}>
            <Plus size={15} />
          </button>
          <button
            title="适应预览"
            onClick={() => {
              setOffset(origin)
              setZoom(1)
            }}
          >
            <Focus size={15} />
          </button>
        </div>
      </div>
      <svg
        ref={canvas}
        aria-label="CAD 识别预览"
        className="cad-paper"
        viewBox={`${-pad} ${-pad} ${b.w + pad * 2} ${fullH + pad * 2}`}
        onPointerDown={(ev) => {
          ev.currentTarget.setPointerCapture(ev.pointerId)
          drag.current = { x: ev.clientX, y: ev.clientY, off: offset }
        }}
        onPointerMove={move}
        onLostPointerCapture={() => (drag.current = null)}
        onPointerUp={() => (drag.current = null)}
      >
        <g
          transform={`translate(${offset.x + b.w / 2} ${offset.y + fullH / 2}) scale(${zoom}) translate(${-b.w / 2} ${-fullH / 2})`}
        >
          {mode !== 1 && (
            <Plan
              project={draft}
              variant={activeVariant(draft)}
              selection={{ feature: id }}
              layers={{ ...defaultLayers, dimensions: false }}
              onStart={(e, t) => {
                if (t.feature) {
                  e.stopPropagation()
                  select(t.feature)
                }
              }}
            />
          )}
          {mode !== 0 && original && (
            <path
              pointerEvents="none"
              transform={`scale(${b.w / original.boundary.w} ${b.h / original.boundary.h})`}
              fill="none"
              stroke={mode === 2 ? '#f48723' : '#334b6b'}
              strokeWidth={mode === 2 ? 1.2 : 1.35}
              opacity={mode === 2 ? 0.87 : 1}
              vectorEffect="non-scaling-stroke"
              d={underlay}
            />
          )}
        </g>
      </svg>
      <div className="cad-legend">
        {mode === 1 ? (
          <span>模型空间线稿 · 含已忽略图层</span>
        ) : (
          <>
            <span>
              <i />
              外框 / 固定墙
            </span>
            <span>
              <i />
              普通墙
            </span>
            <span>
              <i />柱
            </span>
            <span>
              <i />窗
            </span>
            {mode === 2 && (
              <span>
                <i />
                原线稿
              </span>
            )}
          </>
        )}
        <em>拖动空白处平移</em>
      </div>
    </div>
  )
}
function Elements({
  draft,
  edit,
  id,
  select,
}: {
  draft: Project
  edit: (p: Project) => void
  id: string
  select: (id: string) => void
}) {
  const [type, setType] = useState<ElementKind>('main')
  const [active, setActive] = useState<ElementKind>()
  const current = draft.features.find((f) => f.id === id)
  const group = current?.type ?? active
  const list = draft.features.filter((f) => f.type === group)
  const hasMain = draft.features.some((o) => o.type === 'main')
  const value = type === 'main' && hasMain ? 'window' : type
  function update(feature: Feature) {
    edit({ ...draft, features: draft.features.map((f) => (f.id === feature.id ? feature : f)) })
  }
  return (
    <>
      <div className="cad-counts">
        {keys.map((k) => {
          const items = draft.features.filter((f) => f.type === k)
          return (
            <button
              key={k}
              className={group === k ? 'active' : ''}
              onClick={() => {
                setActive(k)
                select(items[0]?.id ?? '')
                setType(k)
              }}
            >
              <span>{elementNames[k]}</span>
              <b>{items.length}</b>
            </button>
          )
        })}
      </div>
      <div className="cad-add">
        <select
          aria-label="要添加的要素"
          value={value}
          className="textbox"
          onChange={(e) => setType(e.target.value as ElementKind)}
        >
          {elementTypes.map((k) => (
            <option key={k} disabled={hasMain && k === 'main'} value={k}>
              {elementNames[k]}
            </option>
          ))}
        </select>
        <button
          className="btn"
          onClick={() => {
            const f = makeFeature(value, draft.boundary)
            edit({ ...draft, features: [...draft.features, f] })
            select(f.id)
          }}
        >
          <Plus size={15} />
          添加
        </button>
      </div>
      {list.length > 0 && (
        <div className="cad-items">
          {list.map((f, i) => (
            <button
              className={'tag-btn ' + (f.id === id ? 'active' : '')}
              key={f.id}
              onClick={() => select(f.id)}
            >
              {elementNames[f.type]} {i + 1}
            </button>
          ))}
        </div>
      )}
      {current ? (
        <FeatureEditor
          f={current}
          key={current.id}
          p={draft}
          update={update}
          remove={() => {
            edit({ ...draft, features: draft.features.filter((f) => f !== current) })
            select(list.find((f) => f !== current)?.id ?? '')
          }}
        />
      ) : (
        <p className="helper mt-4">在预览或分类列表中选中要素，修改类型、尺寸、位置或移除误识别结果。</p>
      )}
    </>
  )
}
export function ImportDialog({
  project,
  close,
  load,
}: Shared & { close: () => void; load: (p: Project) => void }) {
  const [draft, setDraft] = useState<Project>(),
    [outcome, setOutcome] = useState<Outcome>()
  const [fileName, setFileName] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState('')
  const [id, select] = useState(''),
    [tab, setTab] = useState(0),
    [over, setOver] = useState(false)
  const [options, setOptions] = useState<Options>({}),
    [edited, setEdited] = useState(false),
    [ack, setAck] = useState(false)
  const [revision, setRevision] = useState(0)
  const [applied, setApplied] = useState<Options>({})
  const session = useRef(new CadSession()),
    input = useRef<HTMLInputElement>(null),
    request = useRef(0)
  useEffect(
    () => () => {
      request.current++
      session.current.dispose()
    },
    [],
  )
  function reset() {
    session.current.dispose()
    request.current++
    setError('')
    setBusy('')
    setDraft(undefined)
    setOutcome(undefined)
    setOptions({})
    setApplied({})
    setEdited(false)
    select('')
    setAck(false)
    setTab(0)
  }
  function edit(next: Project) {
    setDraft(next)
    setEdited(true)
  }
  async function read(file?: File, opts: Options = {}) {
    if (busy) return
    const token = ++request.current
    setError('')
    setBusy(file ? '正在读取模型空间与图块…' : '正在重新识别图层…')
    if (file) setFileName(file.name)
    try {
      if (file && /\.json$/i.test(file.name)) {
        const json = await cadAdapter.read(file)
        if (request.current === token) {
          setDraft(json)
          select(json.features[0]?.id ?? '')
        }
      } else {
        const result = await session.current.run(file, opts)
        if (request.current !== token) return
        const p = result.report?.project
        setOutcome(result)
        setOptions(opts)
        setApplied(opts)
        setDraft(p ? { ...p, weights: project.weights, requirements: project.requirements } : undefined)
        setTab(p ? 0 : 1)
        setEdited(false)
        setAck(false)
        select('')
        setRevision((r) => r + 1)
      }
    } catch (e) {
      if (token === request.current) {
        setError((e as Error).message)
        setOutcome(undefined)
        setDraft(undefined)
      }
    } finally {
      if (token === request.current) setBusy('')
    }
  }
  async function example() {
    try {
      const response = await fetch(import.meta.env.BASE_URL + 'residence.dxf')
      if (!response.ok) throw Error()
      await read(new File([await response.blob()], '住宅测绘示例.dxf'))
    } catch {
      setError('读取示例图纸失败，请从项目 public 目录选择 residence.dxf。')
    }
  }
  if (!draft && !outcome)
    return (
      <Dialog title="导入 CAD" sub="自动识别住宅边界、墙体、结构柱、门窗及管井。" close={close} width={560}>
        <input
          ref={input}
          type="file"
          accept=".dwg,.dxf,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void read(f)
          }}
        />
        {busy ? (
          <div className="cad-loading">
            <LoaderCircle size={30} className="animate-spin blue" />
            <b>{busy}</b>
            <p>{fileName}</p>
            <button className="link-btn" onClick={reset}>
              取消解析
            </button>
          </div>
        ) : (
          <>
            <button
              className={'drop-zone cad-drop ' + (over ? 'over' : '')}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                const f = e.dataTransfer.files[0]
                if (f) void read(f)
              }}
            >
              <span className="cad-upload">
                <Upload size={25} />
              </span>
              <b>点击上传或拖入 CAD 图纸</b>
              <span>DWG / DXF 最高 32 MB · 项目 JSON 最高 2 MB</span>
            </button>
            {error && <Feedback warn>{error}</Feedback>}
            <div className="cad-privacy">
              <ShieldCheck size={15} />
              浏览器本地解析，图纸不会上传至服务器
            </div>
            <button className="cad-example" onClick={example}>
              <FileUp size={22} />
              <span>
                <b>试用住宅 DXF 示例</b>
                <small>使用真实图元演示图层识别与校对</small>
              </span>
              <ChevronRight size={17} />
            </button>
            <p className="helper mt-4">
              建议选择单层住宅的模型空间。含外部参照、天正等代理对象的图纸，请先绑定参照并转换为普通 CAD
              实体。
            </p>
          </>
        )}
      </Dialog>
    )
  const { meta, report } = outcome ?? {}
  const b = draft?.boundary,
    overrides = options.layers ?? {}
  const locked = !!draft?.cad?.calibration || !!draft?.variants.some((v) => v.rooms.some((r) => r.locked))
  const usable =
    draft && b
      ? gross(b) -
        draft.features
          .filter(
            (o) =>
              o.type === 'column' ||
              o.type === 'shaft' ||
              o.type === 'void' ||
              (o.type === 'wall' && !o.movable),
          )
          .reduce((s, f) => s + featureArea(f), 0) /
          10000
      : 0
  function remap(name: string, role: string) {
    const layers = { ...overrides }
    if (!role) delete layers[name]
    else Object.defineProperty(layers, name, { value: role as Role, enumerable: true, configurable: true })
    setOptions({ ...options, boundary: undefined, layers })
  }
  const dirty = JSON.stringify(options) !== JSON.stringify(applied)
  const feedback =
    report?.warnings.filter(
      (s) => !s.includes('未识别到主入口') || !draft?.features.some((f) => f.type === 'main'),
    ) ?? []
  return (
    <Dialog
      title="识别确认"
      sub={`${fileName}${meta ? ` · ${meta.paths} 条图元路径 · ${meta.layers.length} 个图层` : ' · PlanFlow JSON'}`}
      width={1040}
      close={close}
      footer={
        <>
          {dirty ? (
            <button className="link-btn mr-auto" disabled={!!busy} onClick={() => read(undefined, options)}>
              <ScanLine size={15} />
              应用设置并重新识别
            </button>
          ) : report?.estimated && !ack ? (
            <span className="cad-note mr-auto">请在预览下方核对估算范围</span>
          ) : null}
          <button className="btn" onClick={reset}>
            重新选择
          </button>
          <button
            className="btn primary"
            disabled={!draft || !!busy || dirty || (!!report?.estimated && !ack)}
            onClick={() => {
              if (draft) {
                load(draft)
                close()
              }
            }}
          >
            <Check size={16} />
            确认导入
          </button>
        </>
      }
    >
      <div className="cad-check">
        <div className="cad-left">
          {draft && b ? (
            <>
              <DrawingPreview
                key={revision}
                draft={draft}
                id={id}
                select={(s) => {
                  select(s)
                  setTab(0)
                }}
                original={report?.project}
                underlay={report?.underlay}
              />
              <div className="cad-summary">
                <strong>
                  {gross(b).toFixed(2)} <small>㎡</small>
                </strong>
                <span>
                  {draft.cad?.method ?? '住宅外框'} · {b.polygon?.length ?? (b.extension.h ? 8 : 4)} 个顶点
                </span>
                <em title="扣除柱、管井、固定墙和禁用区，未扣重叠面积">
                  可改造约 {Math.max(0, usable).toFixed(1)} ㎡
                </em>
              </div>
              <div className="flex gap-3">
                <NumberField
                  label="外框宽度"
                  value={b.w}
                  unit="cm"
                  min={b.polygon ? 150 : 550}
                  max={b.polygon ? 5000 : 3500}
                  disabled={locked}
                  onCommit={(w) => edit(resizeShell(draft, w, b.h))}
                />
                <NumberField
                  label="主体进深"
                  value={b.h}
                  unit="cm"
                  min={b.polygon ? 150 : 400}
                  max={b.polygon ? 5000 : 3000}
                  disabled={locked}
                  onCommit={(h) => edit(resizeShell(draft, b.w, h))}
                />
              </div>
              {report?.estimated && (
                <label className="cad-confirm">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  我已核对推测的边界范围与尺寸
                </label>
              )}
              {feedback.length > 0 && (
                <Feedback warn>
                  {feedback.map((s) => (
                    <p key={s}>{s}</p>
                  ))}
                </Feedback>
              )}
              {dirty && <Feedback warn>映射已修改，请先点击「重新识别」。</Feedback>}
              {!feedback.length && !dirty && (
                <p className="helper mt-3">
                  {locked
                    ? draft?.cad?.calibration
                      ? '手绘项目保留原实测尺寸，如需重新校准请导入原图。'
                      : '当前项目含锁定空间，已禁用外框缩放。'
                    : '外框尺寸修改会同步缩放要素。确认前可在右侧检查识别结果。'}
                </p>
              )}
            </>
          ) : (
            <div className="cad-no-result">
              <ScanLine size={35} />
              <h3>需要指定识别范围</h3>
              <p>{outcome?.error}</p>
              <p>请在右侧修改单位、边界或图层映射后重新识别。</p>
            </div>
          )}
        </div>
        <div className="cad-right">
          <div className="cad-nav">
            <button disabled={!draft} onClick={() => setTab(0)} className={tab === 0 ? 'active' : ''}>
              <ScanLine size={16} />
              要素校对 {draft?.features.length ?? ''}
            </button>
            {meta && (
              <button className={tab === 1 ? 'active' : ''} onClick={() => setTab(1)}>
                <Layers3 size={16} />
                图层与单位
              </button>
            )}
          </div>
          {tab === 0 && draft ? (
            <Elements draft={draft} edit={edit} id={id} select={select} />
          ) : (
            meta && (
              <div className="cad-settings">
                <div className="cad-row">
                  <b>图纸单位</b>
                  <select
                    aria-label="图纸单位"
                    value={options.unit ?? ''}
                    onChange={(e) =>
                      setOptions({
                        ...options,
                        boundary: undefined,
                        unit: (e.target.value || undefined) as Unit | undefined,
                      })
                    }
                  >
                    <option value="">
                      {meta.inferred ? '推测' : '文件声明'} · {meta.unit}
                    </option>
                    {unitKeys.map((u) => (
                      <option key={u} value={u}>
                        {unitNames[u]}
                      </option>
                    ))}
                  </select>
                </div>
                {!!meta.outlines?.length && (
                  <label className="field mt-3">
                    边界候选
                    <select
                      aria-label="边界候选"
                      value={options.boundary ?? ''}
                      onChange={(e) =>
                        setOptions({
                          ...options,
                          boundary: e.target.value === '' ? undefined : +e.target.value,
                        })
                      }
                    >
                      <option value="">自动选择{report ? ` · ${report.chosen + 1}` : ''}</option>
                      {meta.outlines.map((t, i) => (
                        <option key={i} value={i}>
                          {i + 1}. {t}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="cad-row cad-layers-head">
                  <b>图层映射</b>
                  <button className="link-btn" onClick={() => setOptions({})}>
                    <RotateCcw size={13} />
                    重置
                  </button>
                </div>
                <div className="cad-layers">
                  {meta.layers.map((l) => (
                    <div className="cad-row" key={l.name}>
                      <span title={l.name}>
                        {l.name} <small>({l.count})</small>
                      </span>
                      <select
                        aria-label={l.name + ' 图层'}
                        value={Object.hasOwn(overrides, l.name) ? overrides[l.name] : ''}
                        onChange={(e) => remap(l.name, e.target.value)}
                      >
                        <option value="">{l.role === 'auto' ? roles.auto : '自动 · ' + roles[l.role]}</option>
                        {roleKeys.map((k) => (
                          <option key={k} value={k}>
                            {roles[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <p className="helper my-2">
                  {edited
                    ? '重新识别会覆盖当前手工校对，请确认后继续。'
                    : `重新识别仅应用到预览。${report ? '已跳过 ' + report.hidden + ' 个无关或不支持的对象。' : ''}`}
                </p>
                <button
                  className="btn tinted w-full"
                  disabled={!!busy}
                  onClick={() => read(undefined, options)}
                >
                  {busy ? <LoaderCircle size={15} className="animate-spin" /> : <ScanLine size={16} />}
                  {busy || '重新识别'}
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </Dialog>
  )
}
