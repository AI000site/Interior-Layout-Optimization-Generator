import { useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronRight,
  Columns2,
  ChartPie,
  FileSpreadsheet,
  Download,
  FileCode2,
  FileJson2,
  Plus,
} from 'lucide-react'
import {
  activeVariant,
  catalog,
  dimensionNames,
  dimensions,
  isCadBase,
  baseName,
  spaces,
  strategies,
  type ID,
} from '../engine/model'
import { areaCsv } from '../engine/areas'
import { AreaCompare } from './AreaCompare'
import { withAddedRoom } from '../engine/generator'
import { download, serializeProject } from '../engine/io'
import { MiniPlan, PlanSheet } from './Plan'
import { Dialog, Feedback, SpaceIcon, type Shared, type Scored } from './ui'

type Options = Shared & { close: () => void }
type Variants = Shared & { ranked: Scored[]; choose: (id: ID) => void }
export function Candidates({ project: p, ranked, choose, open }: Variants) {
  if (isCadBase(p))
    return (
      <div className="cad-base-footer">
        <Check size={16} />
        <b>{baseName(p)}已载入</b>
        <span>已保留原始边界与建筑要素。设置空间需求后，点击「生成方案」。</span>
      </div>
    )
  return (
    <section className="candidates">
      <div className="candidates-heading">
        <h3>
          候选方案 <span className="counter">{ranked.length}</span>
        </h3>
        <div className="area-tools">
          <button className="compare-btn" onClick={() => open({ type: 'areas' })}>
            <ChartPie size={15} />
            面积占比
          </button>
          <button className="compare-btn" onClick={() => open({ type: 'compare' })}>
            <Columns2 size={15} />
            对比方案
          </button>
        </div>
      </div>
      <div className="candidates-grid">
        {ranked.map(({ variant: v, evaluation: e }) => {
          const strategy = strategies[v.id]
          return (
            <div key={v.id} className={'candidate ' + (p.active === v.id ? 'current' : '')}>
              <button
                className="switch-plan"
                onClick={() => choose(v.id)}
                aria-label={`切换方案 ${v.id}：${strategy.title}`}
                aria-pressed={p.active === v.id}
              >
                <MiniPlan project={p} variant={v} />
                <div className="candidate-name">
                  <b>方案 {v.id}</b>
                  <strong>{strategy.title}</strong>
                  <div className="strategy-desc">
                    <span>
                      <Check size={12} />
                      {strategy.plus}
                    </span>
                    <span>
                      <AlertCircle size={11} />
                      {e.penalty
                        ? `${e.checks.filter((c) => c.errors.length).length} 项约束未通过`
                        : strategy.minus}
                    </span>
                  </div>
                </div>
              </button>
              <button
                className={'candidate-score ' + (e.penalty ? 'bad' : '')}
                onClick={() => open({ type: 'score', target: { id: v.id } })}
                title={`方案 ${v.id} 评分依据`}
              >
                {e.total}
                <small> 分</small>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
export function CompareDialog({
  project: p,
  ranked,
  choose,
  open,
  close,
  areas,
}: Variants & { close: () => void; areas: boolean }) {
  return (
    <Dialog
      title="方案对比"
      sub={
        areas
          ? '逐个对照每个房间的面积和占比，也可合并同类型空间。'
          : '按当前评分权重排序 · 点击任意分数查看依据'
      }
      width={1050}
      close={close}
    >
      <div role="tablist" className="compare-tabs">
        <button role="tab" aria-selected={!areas} onClick={() => open({ type: 'compare' })}>
          <Columns2 size={16} />
          布局与评分
        </button>
        <button role="tab" aria-selected={areas} onClick={() => open({ type: 'areas' })}>
          <ChartPie size={16} />
          面积占比
        </button>
      </div>
      {areas ? (
        <AreaCompare p={p} />
      ) : (
        <div className="comparison">
          {ranked.map(({ variant: v, evaluation: e }) => (
            <article key={v.id}>
              <div className="flex items-center justify-between">
                <h3>
                  方案 {v.id} · {strategies[v.id].title}
                </h3>
                <button
                  className="blue text-lg font-bold"
                  onClick={() => open({ type: 'score', target: { id: v.id } })}
                >
                  {e.total} 分
                </button>
              </div>
              <MiniPlan project={p} variant={v} big />
              <p className="helper">{strategies[v.id].description}</p>
              {dimensions.map((k) => (
                <button
                  key={k}
                  className="explain-row"
                  onClick={() => open({ type: 'score', target: { id: v.id, key: k } })}
                >
                  <span>{dimensionNames[k]}</span>
                  <b className={ranked.every((o) => o.evaluation.scores[k] <= e.scores[k]) ? 'green' : ''}>
                    {e.scores[k]}
                  </b>
                  <ChevronRight size={13} />
                </button>
              ))}
              <Feedback warn={!!e.penalty}>
                {e.penalty ? e.checks.flatMap((c) => c.errors)[0].text : '硬约束全部通过'}
              </Feedback>
              <button
                className={'btn w-full mt-3 ' + (v.id === p.active ? 'tinted' : 'primary')}
                onClick={() => {
                  choose(v.id)
                  close()
                }}
              >
                {p.active === v.id ? '返回当前方案' : `选用方案 ${v.id}`}
              </button>
            </article>
          ))}
        </div>
      )}
    </Dialog>
  )
}
export function AddDialog({ project: p, select, close, edit, notify }: Options) {
  return (
    <Dialog
      close={close}
      title="添加空间"
      sub={
        isCadBase(p)
          ? '添加需要在底图中布置的空间。'
          : '选择空间类型，在当前方案中分割可用空间，并同步数量需求。'
      }
    >
      <div className="grid grid-cols-3 gap-2.5">
        {spaces.map((k) => (
          <button
            className="add-space"
            key={k}
            disabled={p.requirements[k].count >= 6}
            onClick={() => {
              if (isCadBase(p)) {
                const req = p.requirements[k]
                edit({ ...p, requirements: { ...p.requirements, [k]: { ...req, count: req.count + 1 } } })
                close()
                notify('已添加空间需求，生成后可编辑房间')
                return
              }
              const next = withAddedRoom(p, k),
                rooms = activeVariant(next).rooms
              const added = rooms.find(
                (r) => r.type === k && !activeVariant(p).rooms.some((o) => o.id === r.id),
              )
              edit(next)
              close()
              select({ room: added?.id })
              notify(added ? '已添加空间，可拖动调整位置' : '需求已更新，请重新生成或检查剩余面积')
            }}
          >
            <SpaceIcon kind={k} />
            {catalog[k][0]}
            <Plus size={13} />
          </button>
        ))}
      </div>
    </Dialog>
  )
}
export function ExportDialog({ project: p, variant: v, evaluation: e, notify, close }: Options) {
  const ref = useRef<SVGSVGElement>(null)
  const [format, setFormat] = useState<'svg' | 'json' | 'csv'>('svg')
  const save = () => {
    if (format === 'csv') {
      download(p.name + '-面积对比.csv', areaCsv(p), 'text/csv')
      notify('已生成三方案面积对比表')
      close()
      return
    }
    const svg = format === 'svg'
    download(
      `${p.name}-${isCadBase(p) ? baseName(p) : '方案' + v.id}.${format}`,
      svg ? new XMLSerializer().serializeToString(ref.current!) : serializeProject(p),
      svg ? 'image/svg+xml' : 'application/json',
    )
    notify(`已生成 ${format.toUpperCase()} 下载文件`)
    close()
  }
  return (
    <Dialog
      title="导出方案"
      sub={`${p.name} · ${isCadBase(p) ? baseName(p) : '方案 ' + v.id}`}
      width={530}
      close={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={save}>
            <Download size={16} />
            导出 {format.toUpperCase()}
          </button>
        </>
      }
    >
      <PlanSheet project={p} variant={v} evaluation={e} ref={ref} />
      {(['svg', 'json'] as const).map((fmt, i) => (
        <button
          key={fmt}
          className={'format-row ' + (format === fmt ? 'selected' : '')}
          onClick={() => setFormat(fmt)}
        >
          {i ? <FileJson2 size={24} /> : <FileCode2 size={24} />}
          <div className="flex-1">
            <b>{i ? 'JSON 项目文件' : 'SVG 矢量平面图'}</b>
            <p>
              {i
                ? '保留全部方案、需求、面积统计与评分，可重新导入。'
                : isCadBase(p)
                  ? '已识别的外框、要素和面积。'
                  : '含标注、家具、评分摘要与逐房面积占比。'}
            </p>
          </div>
          {format === fmt && <Check size={18} />}
        </button>
      ))}
      {!isCadBase(p) && (
        <button
          className={'format-row ' + (format === 'csv' ? 'selected' : '')}
          onClick={() => setFormat('csv')}
        >
          <FileSpreadsheet size={24} />
          <div className="flex-1">
            <b>CSV 面积对比表</b>
            <p>三个方案的逐房面积与外框占比，可在 Excel 中打开。</p>
          </div>
          {format === 'csv' && <Check size={18} />}
        </button>
      )}
    </Dialog>
  )
}
