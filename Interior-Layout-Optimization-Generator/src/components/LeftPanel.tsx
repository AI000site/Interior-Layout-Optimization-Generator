import { useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  CirclePlus,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import {
  catalog,
  defaultWeights,
  elementNames,
  elementTypes,
  shortNames,
  spaces,
  weighted,
  type ElementKind,
  type Requirement,
  type Space,
} from '../engine/model'
import { setWeight } from '../engine/generator'
import { Dialog, featureIcons, NumberField, SpaceIcon, Toggle, type Shared } from './ui'

export function LeftPanel({
  project: p,
  edit,
  open,
  selection,
  select,
  place,
  placing,
  notify,
}: Shared & { place: (k?: ElementKind) => void; placing?: ElementKind }) {
  const [tab, setTab] = useState(0)
  const initialWeights = useRef<typeof p.weights | null>(null)
  const [weightsOpen, setWeightsOpen] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const active = spaces.filter((k) => p.requirements[k].count > 0)
  const count = active.reduce((s, k) => s + p.requirements[k].count, 0)
  function change(k: Space, n: number) {
    const req = p.requirements[k]
    edit({ ...p, requirements: { ...p.requirements, [k]: { ...req, count: n } } })
    if (n === 0) notify(`已移除${catalog[k][0]}需求，生成后更新布局`)
  }
  return (
    <aside className="sidebar left-panel">
      <nav className="tabs">
        {['空间需求', '入口与限制'].map((label, i) => (
          <button
            className={tab === i ? 'active' : ''}
            key={label}
            onClick={() => {
              setTab(i)
              place()
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="side-scroll">
        {tab === 0 ? (
          <section className="room-list">
            <div className="row-heading">
              <button className="section-toggle" onClick={() => setCollapsed(!collapsed)}>
                <ChevronDown size={15} className={collapsed ? 'closed' : ''} />
                空间列表 <span className="counter">{count}</span>
              </button>
              <button className="link-btn" onClick={() => open({ type: 'add' })}>
                <Plus size={16} />
                添加
              </button>
            </div>
            {!collapsed && (
              <div className="space-rows">
                {active.map((k) => {
                  const n = p.requirements[k].count
                  return (
                    <div key={k} className="space-row">
                      <button
                        className="space-name flex-1"
                        title={`编辑${catalog[k][0]}需求`}
                        onClick={() => open({ type: 'needs', space: k })}
                      >
                        <SpaceIcon kind={k} />
                        {catalog[k][0]}
                      </button>
                      <div className="stepper">
                        <button aria-label={`减少${catalog[k][0]}`} onClick={() => change(k, n - 1)}>
                          <Minus size={13} />
                        </button>
                        <span>{n}</span>
                        <button
                          disabled={n >= 6}
                          aria-label={`增加${catalog[k][0]}`}
                          onClick={() => change(k, n + 1)}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      <button
                        className="tiny-btn more"
                        title={`${catalog[k][0]}面积与属性`}
                        onClick={() => open({ type: 'needs', space: k })}
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="feature-list">
            <div className="row-heading">
              <b>建筑要素</b>
              <span className="muted">{p.features.length} 个</span>
            </div>
            <p className="helper">点击要素定位并编辑，点击 ＋ 后在图纸中放置。</p>
            {elementTypes.map((k) => {
              const group = p.features.filter((f) => f.type === k),
                Icon = featureIcons[k]
              return (
                <div key={k} className="feature-group">
                  <div className="flex items-center gap-2">
                    <Icon size={17} />
                    <b className="flex-1">{elementNames[k]}</b>
                    <span className="muted">{group.length}</span>
                    <button
                      className="tiny-btn blue"
                      title={`添加${elementNames[k]}`}
                      disabled={k === 'main' && group.length > 0}
                      onClick={() => {
                        place(placing === k ? undefined : k)
                        select({})
                      }}
                    >
                      {placing === k ? <X size={16} /> : <CirclePlus size={16} />}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {group.map((f, i) => (
                      <button
                        key={f.id}
                        onClick={() => {
                          select({ feature: f.id })
                          place()
                        }}
                        className={'tag-btn ' + (selection.feature === f.id ? 'active' : '')}
                      >
                        {elementNames[k]} {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </section>
        )}
        <section className="weights">
          <div className="row-heading">
            <button className="section-toggle" onClick={() => setWeightsOpen(!weightsOpen)}>
              <ChevronDown size={15} className={weightsOpen ? '' : 'closed'} />
              评分权重
            </button>
            <button
              className="icon-text"
              title="恢复默认权重"
              onClick={() => {
                edit({ ...p, weights: defaultWeights })
                notify('已恢复默认评分权重')
              }}
            >
              <RotateCcw size={13} />
              重置
            </button>
          </div>
          {weightsOpen && (
            <div className="weight-rows">
              {weighted.map((k) => (
                <label key={k} className="weight-row">
                  <span>{shortNames[k]}</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={p.weights[k]}
                    style={{
                      background: `linear-gradient(to right, #3275f7 ${p.weights[k]}%, #e4e8ef ${p.weights[k]}%)`,
                    }}
                    onPointerDown={() => (initialWeights.current = p.weights)}
                    onPointerUp={() => (initialWeights.current = null)}
                    onLostPointerCapture={() => (initialWeights.current = null)}
                    onBlur={() => (initialWeights.current = null)}
                    onChange={(e) =>
                      edit(
                        { ...p, weights: setWeight(initialWeights.current ?? p.weights, k, +e.target.value) },
                        'weight' + k,
                      )
                    }
                  />
                  <span>{p.weights[k]}%</span>
                </label>
              ))}
              <div className="weight-note">
                <SlidersHorizontal size={13} />
                权重自动平衡，总计 100%
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  )
}
export function RequirementDialog({
  space: k,
  close,
  project: p,
  edit,
  notify,
}: Shared & { space: Space; close: () => void }) {
  const [req, setReq] = useState<Requirement>(p.requirements[k])
  const patch = (o: Partial<Requirement>) => setReq((prev) => ({ ...prev, ...o }))
  const valid = req.min <= req.target && req.target <= req.max
  const options = {
    exterior: '必须靠外墙',
    daylight: '需要采光',
    plumbing: '需要上下水',
    passage: '允许其他空间穿越',
  } as const
  function save() {
    if (!valid) return
    edit({ ...p, requirements: { ...p.requirements, [k]: req } })
    notify('已更新空间需求，生成方案以重新布局')
    close()
  }
  return (
    <Dialog
      title={`${catalog[k][0]} · 空间需求`}
      sub="设置单个空间的面积范围和布置条件。"
      close={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!valid} onClick={save}>
            <Check size={16} />
            应用需求
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4 mb-4">
        <NumberField label="数量" value={req.count} max={6} onCommit={(count) => patch({ count })} />
        <label className="field">
          私密等级
          <select
            value={req.privacy}
            onChange={(e) => patch({ privacy: +e.target.value as Requirement['privacy'] })}
          >
            <option value="1">低 · 公共空间</option>
            <option value="2">中 · 半私密</option>
            <option value="3">高 · 私密空间</option>
          </select>
        </label>
      </div>
      <div className="flex gap-3">
        {(['min', 'target', 'max'] as const).map((key, i) => (
          <NumberField
            key={key}
            label={['最小面积', '目标面积', '最大面积'][i]}
            value={req[key]}
            step={0.1}
            min={0.5}
            max={200}
            unit="㎡"
            onCommit={(n) => patch({ [key]: n })}
          />
        ))}
      </div>
      {!valid && <p className="error mt-2">目标面积必须介于最小与最大面积之间。</p>}
      <div className="mt-5">
        {(Object.keys(options) as (keyof typeof options)[]).map((key) => (
          <div className="toggle-row" key={key}>
            {options[key]}
            <Toggle label={options[key]} on={req[key]} toggle={() => patch({ [key]: !req[key] })} />
          </div>
        ))}
      </div>
    </Dialog>
  )
}
