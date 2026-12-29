import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  LockKeyhole,
  LockKeyholeOpen,
  Minus,
  Plus,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  area,
  catalog,
  dimensionNames,
  dimensions,
  elementNames,
  elementTypes,
  isCadBase,
  type ElementKind,
  gross,
  isBed,
  rectOf,
  shortNames,
  spaces,
  strategies,
  updateRoom,
  weighted,
  type Assessment,
  type Dimension,
  type Evaluation,
  type Feature,
  type Project,
  type Room,
  type Space,
} from '../engine/model'
import { AreaSummary } from './AreaCompare'
import { areaReport, percent } from '../engine/areas'
import { grade } from '../engine/scoring'
import { snapFeature } from '../engine/geometry'
import {
  Dialog,
  Feedback,
  NumberField,
  SpaceIcon,
  Toggle,
  featureIcons,
  scoreIcons,
  type Scored,
  type ScoreTarget,
  type Shared,
} from './ui'

function ScoreRows({
  data,
  show,
  room = false,
}: {
  data: Assessment
  show: (k: Dimension) => void
  room?: boolean
}) {
  return (
    <div className="score-rows">
      {dimensions
        .filter((k) => !room || !['ventilation', 'pipes'].includes(k))
        .map((k) => {
          const Icon = scoreIcons[k],
            n = data.scores[k]
          return (
            <button
              key={k}
              className="score-row"
              onClick={() => show(k)}
              title={`查看${dimensionNames[k]}评分依据`}
            >
              <Icon size={16} />
              <span>{dimensionNames[k]}</span>
              <span className="score-track">
                <i
                  style={{ width: n + '%', background: n < 70 ? '#df5a49' : n < 80 ? '#f1a140' : '#397af6' }}
                />
              </span>
              <b>{n}</b>
              <ChevronRight size={14} />
            </button>
          )
        })}
    </div>
  )
}
function ScoreRing({ e }: { e: Evaluation }) {
  const d = 2 * Math.PI * 44
  return (
    <div className={'score-circle ' + (e.penalty ? 'bad' : '')}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" fill="none" stroke="#eaf0f9" strokeWidth="7.4" />
        <circle
          cx="50"
          cy="50"
          r="44"
          transform="rotate(-90 50 50)"
          fill="none"
          stroke="currentColor"
          strokeWidth="7.4"
          strokeLinecap="round"
          strokeDasharray={`${(d * e.total) / 100} ${d}`}
        />
      </svg>
      <strong>{e.total}</strong>
    </div>
  )
}
function Overall({ project: p, variant: v, evaluation: e, open, select }: Shared) {
  const passed = e.checks.filter((c) => !c.errors.length).length
  const show = (key?: Dimension) => open({ type: 'score', target: { id: v.id, key } })
  const suggestions = [
    ...e.checks.flatMap((c) => c.errors).map((o) => ({ ...o, warn: true })),
    ...e.suggestions.map((o) => ({ ...o, warn: false })),
  ].slice(0, 3)
  return (
    <>
      <header className="inspector-title">
        <h2>方案评价</h2>
        <span className="plan-tag">方案 {v.id}</span>
      </header>
      <div className="side-scroll">
        <section className="overview">
          <button className="score-summary" onClick={() => show()} title="查看综合评分依据">
            <ScoreRing e={e} />
            <div>
              <span className="flex gap-1.5 items-center">
                综合评分 <CircleHelp size={14} className="muted" />
              </span>
              <span className={'grade ' + (e.penalty ? 'bad' : '')}>
                {e.penalty ? <AlertTriangle size={14} /> : <CircleCheck size={14} />}
                {grade(e)}
              </span>
            </div>
          </button>
          <div className="plan-facts">
            <div>
              <b>
                {gross(p.boundary).toFixed(2)} <small>㎡</small>
              </b>
              <span>建筑面积</span>
            </div>
            <i />
            <div>
              <b>
                {v.rooms.filter((r) => isBed(r.type)).length}
                <small> 室 </small>
                {v.rooms.filter((r) => ['living', 'dining'].includes(r.type)).length}
                <small> 厅 </small>
                {v.rooms.filter((r) => ['ensuite', 'bath'].includes(r.type)).length}
                <small> 卫</small>
              </b>
              <span>户型结构</span>
            </div>
          </div>
          <AreaSummary p={p} v={v} show={() => open({ type: 'areas' })} />
        </section>
        <section className="scoring">
          <h3>分项评分</h3>
          <ScoreRows data={e} show={show} />
        </section>
        <button
          className={'checks-link ' + (e.penalty ? 'invalid' : '')}
          onClick={() => open({ type: 'checks' })}
        >
          <ShieldCheck size={18} />
          <b>硬约束检查</b>
          <span>
            {passed}/{e.checks.length} 通过
          </span>
          <ChevronRight size={15} />
        </button>
        <section className="insights">
          <h3>
            <Sparkles size={17} className="blue" />
            优化建议
          </h3>
          {suggestions.map((s, i) => (
            <button
              key={i}
              onClick={() => (s.roomId ? select({ room: s.roomId }) : open({ type: 'checks' }))}
              className={'suggestion ' + (s.warn ? 'invalid' : '')}
            >
              <span className="dot" />
              {s.text}
              <ChevronRight size={14} />
            </button>
          ))}
          {!suggestions.length && <p className="helper">当前没有待改善项，可调整权重继续探索布局。</p>}
        </section>
      </div>
    </>
  )
}
function RoomInspector({
  r,
  project: p,
  edit,
  open,
  evaluation: e,
  select,
  variant: v,
  generate,
}: Shared & { r: Room; generate: () => void }) {
  const data = e.rooms[r.id]
  const report = areaReport(p.boundary, v)
  const patch = (o: Partial<Room>, group?: string) => edit(updateRoom(p, r.id, o), group)
  const show = (key?: Dimension) => open({ type: 'score', target: { id: v.id, room: r.id, key } })
  return (
    <>
      <header className="inspector-title">
        <h2>空间属性</h2>
        <button className="tiny-btn" aria-label="关闭空间属性" onClick={() => select({})}>
          <X size={18} />
        </button>
      </header>
      <div className="side-scroll">
        <section className="edit-room">
          <div className="room-heading">
            <SpaceIcon kind={r.type} />
            <h3 className="flex-1 truncate">{r.name}</h3>
            <button
              className={'btn btn-small ' + (r.locked ? 'tinted' : '')}
              onClick={() => patch({ locked: r.locked ? undefined : { ...rectOf(r), angle: r.angle } })}
            >
              {r.locked ? <LockKeyhole size={14} /> : <LockKeyholeOpen size={14} />}
              {r.locked ? '已锁定' : '锁定'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              房间名称
              <input
                className="textbox"
                value={r.name}
                maxLength={12}
                onBlur={() => {
                  if (!r.name.trim()) patch({ name: catalog[r.type][0] })
                }}
                onChange={(ev) => patch({ name: ev.target.value }, 'name' + r.id)}
              />
            </label>
            <label className="field">
              房间类型
              <select
                disabled={!!r.locked}
                value={r.type}
                onChange={(ev) => {
                  const type = ev.target.value as Space
                  patch({ type, name: catalog[type][0] })
                }}
              >
                {[...spaces, 'hall' as const].map((k) => (
                  <option key={k} value={k}>
                    {catalog[k][0]}
                  </option>
                ))}
              </select>
            </label>
            <NumberField
              label="面宽"
              value={r.w / 100}
              disabled={!!r.locked}
              min={0.6}
              max={50}
              unit="m"
              step={0.01}
              onCommit={(n) => patch({ w: Math.round(n * 100) })}
            />
            <NumberField
              label="进深"
              value={r.h / 100}
              disabled={!!r.locked}
              min={0.6}
              max={50}
              unit="m"
              step={0.01}
              onCommit={(n) => patch({ h: Math.round(n * 100) })}
            />
          </div>
          <div className="flex items-center justify-between mt-3">
            <span className="muted">
              面积 <b className="ink ml-1">{area(r).toFixed(2)} ㎡</b>
            </span>
            <div className="flex gap-2">
              <button
                className="tiny-btn"
                disabled={!!r.locked}
                title="顺时针旋转 90°"
                onClick={() => patch({ w: r.h, h: r.w, angle: (r.angle + 90) % 360 })}
              >
                <RotateCw size={16} />
              </button>
              <button
                className="tiny-btn danger-text"
                title="删除房间"
                disabled={!!r.locked}
                onClick={() => open({ type: 'delete' })}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
          <button className="area-percentage" onClick={() => open({ type: 'areas' })}>
            {report.issue
              ? '面积占比待校正'
              : '占外框 ' + percent(report.rows.find((row) => row.roomId === r.id)?.share)}{' '}
            · 方案对比 <ChevronRight size={13} />
          </button>
          {e.checks.some((c) =>
            c.errors.some((error) => error.roomId === r.id || error.related === r.id),
          ) && (
            <button className="room-error" onClick={() => open({ type: 'checks' })}>
              <AlertTriangle size={14} />
              {data.issues[0]}
              <ChevronRight size={14} />
            </button>
          )}
          {v.rooms.some((o) => o.locked) && (
            <button className="btn tinted w-full mt-3" onClick={generate}>
              <Sparkles size={15} />
              局部重新生成
            </button>
          )}
        </section>
        <section className="scoring">
          <button className="section-link" onClick={() => show()}>
            <h3>空间评分</h3>
            <b className="blue">{data.total} 分</b>
            <ChevronRight size={14} />
          </button>
          <ScoreRows data={data} show={show} room />
        </section>
        <section className="side-section">
          <h3>相邻空间</h3>
          <div className="flex flex-wrap gap-2">
            {data.neighbors.map((id) => (
              <button key={id} className="tag-btn" onClick={() => select({ room: id })}>
                {v.rooms.find((r) => r.id === id)?.name}
              </button>
            ))}
            {!data.neighbors.length && <span className="muted">未与其他空间共边</span>}
          </div>
        </section>
        <section className="side-section">
          <h3>问题与建议</h3>
          {data.issues.length ? (
            data.issues.map((s, i) => (
              <Feedback key={i} warn>
                {s}
              </Feedback>
            ))
          ) : (
            <Feedback>暂无明显问题</Feedback>
          )}
          {data.suggestions.map((s) => (
            <p className="helper mt-2" key={s}>
              {s}
            </p>
          ))}
          {data.issues.length > 0 && !data.suggestions.length && (
            <p className="helper">请调整位置或尺寸，并检查门洞与房间边界。</p>
          )}
          {r.type !== 'hall' && (
            <button className="link-btn mt-3" onClick={() => open({ type: 'needs', space: r.type as Space })}>
              编辑空间需求 <ArrowRight size={14} />
            </button>
          )}
        </section>
      </div>
    </>
  )
}
export function FeatureEditor({
  f,
  p,
  update,
  remove,
}: {
  f: Feature
  p: Project
  update: (f: Feature) => void
  remove: () => void
}) {
  function patch(o: Partial<Feature>) {
    update(snapFeature({ ...f, ...o }, p.boundary))
  }
  const line = ['main', 'secondary', 'window', 'door'].includes(f.type)
  function switchType(type: ElementKind) {
    const wasFlat = f.w >= f.h
    const length = Math.max(f.w, f.h, 60)
    const opening = ['window', 'door', 'main', 'secondary'].includes(type)
    const next: Feature = {
      id: f.id,
      x: f.x,
      y: f.y,
      type,
      w: opening ? (wasFlat ? length : 0) : f.w || 15,
      h: opening ? (wasFlat ? 0 : length) : f.h || 15,
      sourceLayer: f.sourceLayer,
    }
    if (type === 'wall') next.movable = true
    update(snapFeature(next, p.boundary))
  }
  return (
    <div>
      <div className="flex justify-between items-center mb-3">
        <h3>{elementNames[f.type]}</h3>
        <button className="tiny-btn danger-text" onClick={remove} title="删除要素">
          <Trash2 size={16} />
        </button>
      </div>
      <label className="field mb-3">
        要素类别
        <select
          aria-label="要素类别"
          value={f.type}
          onChange={(ev) => switchType(ev.target.value as ElementKind)}
        >
          {elementTypes.map((k) => (
            <option
              key={k}
              value={k}
              disabled={k === 'main' && p.features.some((o) => o.type === 'main' && o.id !== f.id)}
            >
              {elementNames[k]}
            </option>
          ))}
        </select>
      </label>
      {f.type === 'wall' && (
        <div className="toggle-row mb-2">
          不可改造
          <Toggle label="不可改造" on={!f.movable} toggle={() => patch({ movable: !f.movable })} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {(['x', 'y', 'w', 'h'] as const).map((k, i) => (
          <NumberField
            key={k}
            label={['X 坐标', 'Y 坐标', '宽度', '高度'][i]}
            value={f[k]}
            unit="cm"
            min={i < 2 ? 0 : line ? 0 : 5}
            max={5000}
            disabled={line && i >= 2 && !f[k]}
            onCommit={(n) => patch({ [k]: n })}
          />
        ))}
      </div>
      <p className="helper mt-4">
        {f.sourceLayer && (
          <span className="cad-layer-name">
            来源图层：{f.sourceLayer}
            <br />
          </span>
        )}
        原点位于外框左上角。
        {line && f.type !== 'door' ? '门窗位置自动吸附到最近的外墙。' : '在主画布中可拖动要素修改位置。'}
      </p>
    </div>
  )
}
export function RightPanel(props: Shared & { generate: () => void; place: (kind: ElementKind) => void }) {
  const { project: p, select, selection, variant: v, edit } = props
  const r = v.rooms.find((r) => r.id === selection.room),
    f = p.features.find((f) => f.id === selection.feature)
  return (
    <aside className="sidebar right-panel">
      {r ? (
        <RoomInspector {...props} key={r.id} r={r} />
      ) : f ? (
        <>
          <header className="inspector-title">
            <h2>要素属性</h2>
            <button className="tiny-btn" aria-label="关闭要素属性" onClick={() => select({})}>
              <X size={18} />
            </button>
          </header>
          <section className="side-section">
            <FeatureEditor
              f={f}
              p={p}
              update={(next) => edit({ ...p, features: p.features.map((o) => (o.id === f.id ? next : o)) })}
              remove={() => {
                edit({ ...p, features: p.features.filter((o) => o.id !== f.id) })
                select({})
              }}
            />
          </section>
          <p className="helper px-5">入口与建筑限制在全部方案间共享。</p>
        </>
      ) : isCadBase(p) ? (
        <>
          <header className="inspector-title">
            <h2>底图信息</h2>
            <span className="plan-tag">{p.cad?.format}</span>
          </header>
          <div className="side-scroll">
            <section className="side-section">
              <h3 className="cad-layer-name">{p.cad?.fileName}</h3>
              <div className="cad-area">
                {gross(p.boundary).toFixed(2)} <small>㎡</small>
              </div>
              <p className="helper">
                {p.cad?.method} · {(p.boundary.w / 100).toFixed(2)} × {(p.boundary.h / 100).toFixed(2)} m
              </p>
            </section>
            {p.cad?.calibration && (
              <section className="side-section">
                <h3>手绘尺寸校准</h3>
                <p className="helper">
                  宽 {(p.cad.calibration.widthCm / 100).toFixed(3)} m · 深{' '}
                  {(p.cad.calibration.depthCm / 100).toFixed(3)} m<br />
                  角点 {p.cad.calibration.corner + 1} · 实测 {p.cad.calibration.angle}°
                </p>
                <p className="helper mt-2">手绘墙线作为参考，不自动推断门窗、管井或承重属性。</p>
              </section>
            )}
            <section className="side-section">
              <h3>
                识别要素 <span className="counter">{p.features.length}</span>
              </h3>
              {elementTypes.map((k) => {
                const list = p.features.filter((o) => o.type === k),
                  Icon = featureIcons[k]
                if (!list.length) return null
                return (
                  <button key={k} className="explain-row" onClick={() => select({ feature: list[0].id })}>
                    <Icon size={15} />
                    {elementNames[k]}
                    <b>{list.length}</b>
                    <ChevronRight size={14} />
                  </button>
                )
              })}
            </section>
            <section className="side-section">
              <h3>下一步</h3>
              <p className="helper">
                点击图中要素检查识别结果。普通墙体作为参考，标记为不可改造的墙体参与冲突检查。
              </p>
              {!p.features.some((f) => f.type === 'main') && (
                <button className="btn w-full mt-3" onClick={() => props.place('main')}>
                  在图上放置主入口
                </button>
              )}
              {!p.features.some((f) => f.type === 'shaft') && (
                <button className="btn w-full mt-2" onClick={() => props.place('shaft')}>
                  在图上放置管井
                </button>
              )}
              <button className="btn primary w-full mt-4" onClick={props.generate}>
                <Sparkles size={16} />
                基于底图生成方案
              </button>
            </section>
          </div>
        </>
      ) : (
        <Overall {...props} />
      )}
    </aside>
  )
}
export function ScoreDialog({
  p,
  ranked,
  target: t,
  close,
  drill,
}: {
  p: Project
  ranked: Scored[]
  target: ScoreTarget
  close: () => void
  drill: (t: ScoreTarget) => void
}) {
  const { variant: v, evaluation: e } = ranked.find((o) => o.variant.id === t.id)!
  const room = v.rooms.find((r) => r.id === t.room),
    data = room ? e.rooms[room.id] : e,
    k = t.key
  const label = room ? room.name : `方案 ${t.id}`
  const title = k ? dimensionNames[k] : '综合评分'
  return (
    <Dialog
      title={`${label} · ${title}`}
      sub={strategies[t.id].title}
      close={close}
      footer={
        <>
          {k && (
            <button className="btn" onClick={() => drill({ ...t, key: undefined })}>
              查看总分
            </button>
          )}
          <button className="btn primary" onClick={close}>
            完成
          </button>
        </>
      }
    >
      <div className="score-explain">
        <strong>
          {k ? data.scores[k] : data.total}
          <small> / 100</small>
        </strong>
        <div>
          {k
            ? k === 'ventilation'
              ? '辅助指标 · 不计入总分'
              : `评分权重 ${p.weights[k]}%`
            : '六项指标加权计算'}
        </div>
      </div>
      {k ? (
        <>
          {(['positive', 'negative'] as const).map((side) => (
            <div className="reason-group" key={side}>
              <h3>{side === 'positive' ? '加分原因' : '扣分原因'}</h3>
              {data.reasons[k][side].length ? (
                data.reasons[k][side].map((s, i) => (
                  <p key={i}>
                    {side === 'positive' ? (
                      <Plus className="green" size={15} />
                    ) : (
                      <Minus className="orange" size={15} />
                    )}
                    {s}
                  </p>
                ))
              ) : (
                <p className="muted">暂无明显{side === 'positive' ? '加分' : '扣分'}项</p>
              )}
            </div>
          ))}
          <p className="helper mt-4">本地规则估算，距离按空间中心直线距离计算，不代表施工校核。</p>
        </>
      ) : (
        <>
          <div className="reason-group">
            {weighted.map((d) => (
              <button key={d} className="explain-row" onClick={() => drill({ ...t, key: d })}>
                <span>{shortNames[d]}</span>
                <b>
                  {data.scores[d]} × {p.weights[d]}%
                </b>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
          {room ? (
            <Feedback warn={e.rooms[room.id].issues.length > 0}>
              {e.rooms[room.id].issues[0] ?? '该空间符合当前基本检查。'}
            </Feedback>
          ) : (
            <Feedback warn={!!e.penalty}>
              {e.penalty
                ? `硬约束惩罚 −${e.penalty} 分，存在未通过项时最高 69 分。`
                : '硬约束全部通过，无额外扣分。'}
            </Feedback>
          )}
          <p className="helper mt-3">
            {room ? '存在硬约束问题的房间最高 69 分。' : '总分按整数四舍五入，通风潜力单列参考。'}
          </p>
        </>
      )}
    </Dialog>
  )
}
export function ChecksDialog({ close, evaluation: e, select }: Shared & { close: () => void }) {
  return (
    <Dialog
      title="硬约束检查"
      sub={`${e.checks.filter((c) => !c.errors.length).length} / ${e.checks.length} 项通过 · 任一未通过项将限制综合评分`}
      close={close}
      footer={
        <button className="btn primary" onClick={close}>
          完成
        </button>
      }
    >
      {e.checks.map((c) => (
        <div className="check-rule" key={c.title}>
          <div className="flex items-center justify-between">
            <b>{c.title}</b>
            {c.errors.length ? (
              <span className="error">需修正</span>
            ) : (
              <span className="green flex gap-1 items-center">
                <Check size={15} />
                通过
              </span>
            )}
          </div>
          {c.errors.map((err, i) => (
            <button
              key={i}
              disabled={!err.roomId}
              className="error mt-1.5 flex items-center gap-1 text-left"
              onClick={() => {
                select({ room: err.roomId })
                close()
              }}
            >
              {err.text}
              {err.roomId && <ChevronRight size={13} />}
            </button>
          ))}
        </div>
      ))}
    </Dialog>
  )
}
