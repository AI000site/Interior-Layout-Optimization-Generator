import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  FileImage,
  LoaderCircle,
  MousePointer2,
  PencilRuler,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import { Dialog, NumberField, Feedback, type Shared } from './ui'
import { SketchBoard, type Drawing, type Mode } from './SketchBoard'
import { readImage, readText, type SketchImage } from '../engine/sketch/reader'
import { applyLabel, suggestions, type Label } from '../engine/sketch/labels'
import {
  angleAt,
  isRectangle,
  rounded,
  scales,
  sketchProject,
  verify,
  type Measures,
  type Unit,
} from '../engine/sketch/calibration'
import { bounds } from '../engine/cad/contours'
import type { Project } from '../engine/model'

type Props = Pick<Shared, 'project'> & { close: () => void; load: (p: Project) => void }
type Result = { image: SketchImage; labels: Label[]; ocrError: boolean }
const photoUrl = (import.meta.env?.BASE_URL ?? '/') + 'sketch.png'
const fields = { width: '外框总宽', depth: '外框总深', angle: '实测内角' }
type Key = keyof typeof fields
export function SketchDialog(props: Props) {
  const chooser = useRef<HTMLInputElement>(null),
    source = useRef<File | null>(null),
    rotation = useRef(0)
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [over, setOver] = useState(false),
    [result, setResult] = useState<Result>()
  const [pending, setPending] = useState<SketchImage>()
  const cancel = () => {
    active.current?.abort()
    active.current = null
    setBusy('')
    setPending(undefined)
  }
  async function start(file: File, turns = 0) {
    cancel()
    setError('')
    setResult(undefined)
    source.current = file
    rotation.current = turns
    const controller = new AbortController()
    active.current = controller
    setBusy('提取墙线与闭合轮廓')
    let timer = 0
    try {
      const image = await readImage(file, controller.signal, turns)
      if (controller.signal.aborted) return
      setPending(image)
      setBusy('正在读取尺寸和角度标注')
      timer = window.setTimeout(() => {
        if (active.current === controller) {
          cancel()
          setResult({ image, labels: [], ocrError: true })
        }
      }, 18000)
      try {
        const labels = await readText(image, controller.signal)
        if (!controller.signal.aborted) setResult({ image, labels, ocrError: false })
      } catch {
        if (!controller.signal.aborted) setResult({ image, labels: [], ocrError: true })
      }
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message)
    } finally {
      clearTimeout(timer)
      if (active.current === controller) cancel()
    }
  }
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  useEffect(() => {
    if (busy || result) return
    function paste(ev: ClipboardEvent) {
      const f = ev.clipboardData?.files[0]
      if (f) {
        ev.preventDefault()
        void start(f)
      }
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [busy, result])
  async function sample() {
    try {
      const r = await fetch(photoUrl)
      if (!r.ok) throw Error()
      await start(new File([await r.blob()], '住宅手绘示例.png', { type: 'image/png' }))
    } catch {
      setError('无法打开示例，请选择 public/sketch.png。')
    }
  }
  if (result)
    return (
      <SketchReview
        {...props}
        {...result}
        reset={() => setResult(undefined)}
        rotate={() => {
          if (source.current) void start(source.current, (rotation.current + 1) % 4)
        }}
      />
    )
  return (
    <Dialog
      title="识别手绘草图"
      sub="从图片提取外框、参考墙线及尺寸标注，校准后再导入。"
      width={608}
      close={props.close}
    >
      {busy ? (
        <div className="ink-busy" role="status">
          <LoaderCircle size={28} className="blue animate-spin" />
          <strong>{busy}…</strong>
          <div className="helper">正在本机处理，原图不会上传。</div>
          <div className="flex gap-4">
            <button className="link-btn" onClick={cancel}>
              取消
            </button>
            {pending && (
              <button
                className="link-btn"
                onClick={() => {
                  cancel()
                  setResult({ image: pending, labels: [], ocrError: true })
                }}
              >
                跳过读数，手动校准
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <input
            type="file"
            ref={chooser}
            accept="image/png,image/jpeg,image/webp,.jpg,.jpeg,.png,.webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void start(f)
            }}
          />
          <button
            className={'ink-upload ' + (over ? 'over' : '')}
            onClick={() => chooser.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              const f = e.dataTransfer.files[0]
              if (f) void start(f)
            }}
          >
            <span>
              <Upload size={23} />
            </span>
            <strong>上传手绘 Sketch</strong>
            <span>点击选择、拖放或粘贴图片 · JPG / PNG / WebP · 最大 16 MB</span>
          </button>
          {error && <Feedback warn>{error}</Feedback>}
          <div className="ink-notice">
            <AlertTriangle size={17} />
            <div>
              <b>请标注真实尺寸，否则无法得到正确面积。</b>
              <p>图片像素不等于实际长度。缺少标注时，请准备实测数据手动补齐。</p>
            </div>
          </div>
          <div className="ink-guide">
            <button onClick={sample} title="载入手绘示例">
              <img src={photoUrl} alt="有总宽、总深和内角标注的草图示例" />
            </button>
            <div>
              <h3>拍摄和标注建议</h3>
              <p>标明总宽、总深和单位，注明转角度数。</p>
              <p>异形外框再标一条边长或已知外框面积。</p>
              <p>纸面放平、正上方拍摄，尽量让外框闭合。</p>
              <button className="link-btn" onClick={sample}>
                试用手绘示例 <ChevronRight size={14} />
              </button>
            </div>
          </div>
          <p className="ink-local">
            <ShieldCheck size={15} />
            本地识别 · 支持手工修正，不保存原图
          </p>
        </>
      )}
    </Dialog>
  )
}

export function SketchReview({
  image,
  labels,
  ocrError,
  project,
  close,
  load,
  reset,
  rotate,
}: Props & Result & { reset: () => void; rotate: () => void }) {
  const { polygon, walls, status } = image.lines
  const initial: Drawing = { ring: polygon, walls }
  const [drawing, setDrawing] = useState(initial),
    [mode, setMode] = useState<Mode>(polygon.length ? 'select' : 'outline')
  const [index, setIndex] = useState(0),
    [page, tab] = useState(0),
    [confirmed, confirm] = useState(false)
  const [m, setM] = useState<Measures>(() => suggestions(labels, polygon))
  const [field, setField] = useState<Key>('width')
  const undo = useRef<Drawing[]>([]),
    redo = useRef<Drawing[]>([])
  const ring = drawing.ring,
    box = bounds(ring),
    v = verify(ring, m),
    nonRect = !isRectangle(ring)
  const positions = v.points[index],
    factor = scales[m.unit]
  const isOpen = mode === 'outline'
  const error = isOpen ? '请先在画布上闭合外框。' : v.error
  function measures(patch: Partial<Measures>) {
    confirm(false)
    setM((old) => ({ ...old, ...patch }))
  }
  function setCorner(corner: number) {
    if (m.corner !== corner) measures({ corner, angle: '', referenceLength: '' })
    setIndex(corner)
  }
  function update(next: Drawing, save = true) {
    if (save) {
      undo.current.push(drawing)
      if (undo.current.length > 60) undo.current.shift()
      redo.current = []
    }
    if (next.ring.length !== ring.length) measures({ corner: 0, angle: '', referenceLength: '' })
    else if (isRectangle(next.ring) && m.referenceLength) measures({ referenceLength: '' })
    setIndex((k) => Math.max(0, Math.min(k, next.ring.length - 1)))
    setDrawing(next)
    confirm(false)
  }
  function step(back: boolean) {
    const source = back ? undo : redo,
      target = back ? redo : undo
    const next = source.current.pop()
    if (next) {
      target.current.push(drawing)
      update(next, false)
      setMode(next.ring.length >= 3 ? 'select' : 'outline')
    }
  }
  function changeUnit(unit: Unit) {
    const convert = (n: string) => (n ? String(Number(((+n * factor) / scales[unit]).toFixed(5))) : '')
    measures({
      unit,
      width: convert(m.width),
      depth: convert(m.depth),
      referenceLength: convert(m.referenceLength),
    })
  }
  function numeric(
    key: keyof Pick<Measures, 'width' | 'depth' | 'angle' | 'referenceArea' | 'referenceLength'>,
    title: string,
    unit: string,
    placeholder: string,
  ) {
    return (
      <label className="field">
        {title}
        <span className="number-wrap">
          <input
            aria-label={title}
            type="number"
            min="0"
            step="any"
            value={m[key]}
            placeholder={placeholder}
            onFocus={() => {
              if (key in fields) setField(key as Key)
            }}
            onChange={(e) => measures({ [key]: e.target.value })}
          />
          <span>{unit}</span>
        </span>
      </label>
    )
  }
  function coordinate(axis: 'x' | 'y', value: number) {
    const width = axis === 'x' ? box.w : box.h,
      total = axis === 'x' ? v.boundary!.w : v.boundary!.h
    const next = ring.map((p, i) =>
      i === index ? { ...p, [axis]: box[axis] + ((value * factor) / total) * width } : p,
    )
    update({ ...drawing, ring: next })
  }
  const suggestionsList = labels.slice(0, 8)
  return (
    <Dialog
      title="手绘识别与校准"
      width={1110}
      sub={`${image.fileName} · ${status === 'closed' ? '已检测到闭合轮廓' : status === 'estimated' ? '外框为线段范围估算，请逐点校正' : '未检测到闭合轮廓，请手动描点'}`}
      close={close}
      footer={
        <>
          <button className="btn" onClick={reset}>
            <FileImage size={15} />
            重选图片
          </button>
          <div className="ink-footer-note">
            {error ? (
              <span>{error}</span>
            ) : (
              <label>
                <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
                我已核对实测尺寸、单位和各段转角
              </label>
            )}
          </div>
          <button
            className="btn primary"
            disabled={!!error || !confirmed}
            onClick={() => {
              load(sketchProject(project, image.fileName, ring, drawing.walls, m, confirmed))
              close()
            }}
          >
            <Check size={16} />
            确认导入底图
          </button>
        </>
      }
    >
      <div className="sketch-work">
        <SketchBoard
          image={image}
          drawing={drawing}
          update={update}
          mode={mode}
          switchMode={setMode}
          index={index}
          focus={setIndex}
          undo={undo.current.length ? () => step(true) : undefined}
          redo={redo.current.length ? () => step(false) : undefined}
          reset={() => {
            update(initial)
            setMode(polygon.length ? 'select' : 'outline')
            setIndex(0)
          }}
          rotate={rotate}
          verified={v}
          corner={m.corner}
        />
        <div className="ink-controls">
          <div className="cad-nav">
            <button className={page === 0 ? 'active' : ''} onClick={() => tab(0)}>
              <PencilRuler size={16} />
              尺寸校准
            </button>
            <button className={page === 1 ? 'active' : ''} onClick={() => tab(1)}>
              <ScanLine size={16} />
              边长与角度
            </button>
          </div>
          {page === 0 ? (
            <>
              <div className="ink-read">
                <b>
                  <Sparkles size={15} />
                  AI 标注候选
                </b>
                {suggestionsList.length ? (
                  <>
                    <div>
                      {suggestionsList.map((l, i) => {
                        const target = l.ax === 'unknown' ? field : l.ax
                        return (
                          <button
                            title={`填入${fields[target]} · OCR 读数需复核`}
                            key={i}
                            onClick={() => measures(applyLabel(m, target, l))}
                          >
                            {l.value}
                            {l.unit}{' '}
                            <small>
                              → {target === 'width' ? '总宽' : target === 'depth' ? '总深' : '内角'}
                            </small>
                          </button>
                        )
                      })}
                    </div>
                    <p>自动填入的读数可能有误，请与原图逐项核对。</p>
                  </>
                ) : (
                  <p>
                    {ocrError ? '本次未自动读取标注。' : '未读出清晰标注。'}请按实测值补全，不要使用图片像素。
                  </p>
                )}
              </div>
              <div className="ink-unit">
                <b>外框实测尺寸</b>
                <select
                  aria-label="尺寸单位"
                  value={m.unit}
                  onChange={(e) => changeUnit(e.target.value as Unit)}
                >
                  <option value="mm">毫米 mm</option>
                  <option value="cm">厘米 cm</option>
                  <option value="m">米 m</option>
                </select>
              </div>
              <div className="ink-fields">
                {numeric('width', '外框总宽', m.unit, '左右最大跨度')}
                {numeric('depth', '外框总深', m.unit, '上下最大跨度')}
                <label className="field">
                  校核角点
                  <select
                    value={m.corner}
                    disabled={!ring.length}
                    onChange={(e) => setCorner(Number(e.target.value))}
                  >
                    {ring.map((_, i) => (
                      <option key={i} value={i}>
                        {i + 1} 号角点
                      </option>
                    ))}
                  </select>
                </label>
                {numeric('angle', '实测内角', '°', '直角填 90')}
                {nonRect &&
                  ring.length >= 3 &&
                  numeric(
                    'referenceLength',
                    `边 ${m.corner + 1} → ${((m.corner + 1) % ring.length) + 1} 实长`,
                    m.unit,
                    '与面积二选一',
                  )}
                {numeric('referenceArea', '复核外框面积', '㎡', nonRect ? '与实长二选一' : '选填')}
              </div>
              {nonRect && ring.length >= 3 && (
                <p className="ink-callout">异形外框请在「边长与角度」核对各段，并补充校核边长或已知面积。</p>
              )}
              {v.warning && <Feedback warn>{v.warning}</Feedback>}
              <div className={'ink-result ' + (!error ? 'pass' : '')}>
                <div>
                  <b>{error ? '外框面积待校准' : '外框面积预览'}</b>
                  <strong>{!error && v.area ? `${v.area.toFixed(2)} ㎡` : '—'}</strong>
                </div>
                <p>
                  {v.angles[m.corner] !== undefined
                    ? `计算内角 ${v.angles[m.corner].toFixed(1)}° · 允许偏差 2°`
                    : '请先确定边界和尺寸'}
                  {!error && <CheckCircle2 size={15} />}
                </p>
              </div>
              {!error && (
                <p className="helper mt-2">
                  面积按校准后的封闭轮廓计算，不能替代实地测量。参考墙厚暂按 12 cm。
                </p>
              )}
            </>
          ) : (
            <>
              <p className="helper">
                点选角点校正位置。坐标相对外框左上角，修改最外侧顶点会重新按总宽、总深缩放。
              </p>
              <div className="ink-edges">
                <div>
                  <span>起点 → 终点</span>
                  <span>边长 (m)</span>
                  <span>起点内角</span>
                </div>
                {ring.map((_, i) => (
                  <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
                    <span>
                      {i + 1} → {((i + 1) % ring.length) + 1}
                      {m.corner === i ? ' · 校核' : ''}
                    </span>
                    <span>{v.lengths[i] ? (v.lengths[i] / 100).toFixed(3) : '待校准'}</span>
                    <span>{(v.angles[i] ?? angleAt(ring, i)).toFixed(1)}°</span>
                  </button>
                ))}
              </div>
              {positions && v.boundary ? (
                <>
                  <div className="ink-unit">
                    <b>
                      <MousePointer2 size={14} />
                      角点 {index + 1}
                    </b>
                    <button
                      className="link-btn"
                      onClick={() => {
                        setCorner(index)
                        tab(0)
                      }}
                    >
                      用此角校核 ›
                    </button>
                  </div>
                  <div className="ink-fields">
                    {(['x', 'y'] as const).map((axis) => (
                      <NumberField
                        key={`${axis}-${index}`}
                        label={axis === 'x' ? '距左边 X' : '距顶边 Y'}
                        unit={m.unit}
                        step={m.unit === 'mm' ? 1 : m.unit === 'cm' ? 0.1 : 0.001}
                        max={(axis === 'x' ? v.boundary!.w : v.boundary!.h) / factor}
                        value={rounded(positions[axis] / factor)}
                        onCommit={(val) => coordinate(axis, val)}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <Feedback warn>
                  请先闭合外框并输入总宽、总深，再调整实测坐标。校准前的角度仅为图片近似值。
                </Feedback>
              )}
              <button className="btn w-full mt-4" onClick={() => tab(0)}>
                返回尺寸校准
              </button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
