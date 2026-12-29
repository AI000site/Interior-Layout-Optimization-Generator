import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  CircleHelp,
  CloudCheck,
  Download,
  FileUp,
  LoaderCircle,
  PanelLeft,
  PanelRight,
  LockKeyhole,
  PenLine,
  PencilRuler,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react'
import {
  activeVariant,
  isCadBase,
  baseName,
  updateVariant,
  type ElementKind,
  type ID,
  type Project,
} from './engine/model'
import { applyIntent, example, localService, parseIntent } from './engine/generator'
import { parseProject } from './engine/io'
import { rank } from './engine/scoring'
import { LeftPanel, RequirementDialog } from './components/LeftPanel'
import { Canvas } from './components/Canvas'
import { ChecksDialog, RightPanel, ScoreDialog } from './components/RightPanel'
import { SketchDialog } from './components/SketchDialog'
import { ImportDialog } from './components/ImportDialog'
import { AddDialog, Candidates, CompareDialog, ExportDialog } from './components/Dialogs'
import { Dialog, useOutside, type ModalState, type Shared } from './components/ui'
import type { Target } from './components/Plan'

const storageKey = 'planflow-project-v1'
function readSaved() {
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw) return parseProject(raw)
  } catch {
    /* Fall back to the demo if storage is blocked. */
  }
  return example()
}
const shortcuts = [
  ['选择 / 移动', 'V'],
  ['平移图纸', 'H / 按住空格'],
  ['测量距离', 'M'],
  ['适应画布', '0'],
  ['暂时关闭吸附', '按住 Alt 拖动'],
  ['撤销 / 重做', 'Ctrl + Z / Y'],
  ['保存至本机', 'Ctrl + S'],
  ['取消选择或操作', 'Esc'],
]
export default function App() {
  const [p, setProject] = useState<Project>(readSaved)
  const [selection, select] = useState<Target>({}),
    [placing, place] = useState<ElementKind>()
  const [modal, open] = useState<ModalState>(),
    [menu, setMenu] = useState(false),
    [renaming, setRenaming] = useState(false)
  const [busy, setBusy] = useState(''),
    [toast, setToast] = useState(''),
    [message, setMessage] = useState('')
  const [resetKey, setResetKey] = useState(0)
  const [drawer, setDrawer] = useState<'left' | 'right'>()
  const [saved, setSaved] = useState<Project | undefined>(() => {
    try {
      return localStorage.getItem(storageKey) ? p : undefined
    } catch {
      return undefined
    }
  })
  const [initial] = useState(p)
  const history = useRef<{ undo: Project[]; redo: Project[]; group?: string; time: number }>({
    undo: [],
    redo: [],
    time: 0,
  })
  const toastTimer = useRef<number>(0),
    msgTimer = useRef<number>(0)
  const ranked = useMemo(() => rank(p), [p])
  const { variant, evaluation } = ranked.find((o) => o.variant.id === p.active)!
  const selectedName = variant.rooms.find((r) => r.id === selection.room)?.name
  const locked = variant.rooms.filter((r) => r.locked).length
  const menuRef = useOutside(() => setMenu(false))
  const close = () => open(undefined)
  const notify = (s: string) => {
    clearTimeout(toastTimer.current)
    setToast(s)
    toastTimer.current = window.setTimeout(() => setToast(''), 2450)
  }
  const clear = () => {
    place(undefined)
    select({})
    setMessage('')
    setDrawer(undefined)
  }
  function edit(next: Project, group?: string) {
    if (next === p) return
    const h = history.current
    if (!group || h.group !== group || Date.now() - h.time > 1400) {
      h.undo.push(p)
      if (h.undo.length > 70) h.undo.shift()
    }
    h.time = Date.now()
    h.group = group
    h.redo = []
    setProject(next)
  }
  function step(redo = false) {
    const h = history.current,
      stack = redo ? h.redo : h.undo,
      target = stack.pop()
    if (!target) return
    h.group = undefined
    ;(redo ? h.undo : h.redo).push(p)
    setProject(target)
    clear()
  }
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(p))
      setSaved(p)
      notify('项目已保存到本机浏览器')
    } catch {
      notify('无法使用本机存储，请导出 JSON 项目')
    }
  }
  function load(next: Project) {
    edit(next)
    clear()
    setResetKey((k) => k + 1)
    notify('项目已载入，原项目可通过撤销恢复')
  }
  function choose(id: ID) {
    if (p.active !== id) edit({ ...p, active: id })
    clear()
  }
  async function generate(local: boolean, text?: string) {
    if (busy) return
    setDrawer(undefined)
    const intents = text ? parseIntent(text) : []
    const current = text ? applyIntent(p, intents) : p
    setBusy(text ? '正在应用设计意图…' : local ? '正在优化未锁定空间…' : '正在生成 3 个候选方案…')
    setMessage('')
    place(undefined)
    try {
      let next = await localService.generate(current, local)
      if (!local) {
        const best = rank(next)[0].variant.id
        next = { ...next, active: best }
        select({})
      } else if (!activeVariant(next).rooms.some((r) => r.id === selection.room)) select({})
      edit(next)
      if (text) {
        clearTimeout(msgTimer.current)
        const before = evaluation.total,
          after = rank(next).find((o) => o.variant.id === next.active)!.evaluation.total
        setMessage(
          `${intents.length ? intents.map((c) => c.explanation).join('；') : '未匹配具体指令，已按当前权重重新布局'}。综合评分 ${before} → ${after} 分。`,
        )
        msgTimer.current = window.setTimeout(() => setMessage(''), 10000)
      } else
        notify(local ? `已保留 ${locked} 个锁定空间并重排其余区域` : '已生成 3 个候选方案，按综合评分排序')
    } catch {
      notify('生成失败，已保留原布局，请检查空间需求。')
    } finally {
      setBusy('')
    }
  }
  function deleteRoom() {
    const room = variant.rooms.find((r) => r.id === selection.room)
    if (!room || room.locked) return
    const rooms = variant.rooms.filter((r) => r !== room)
    edit(updateVariant(p, { rooms }))
    clear()
    close()
    notify('已删除房间，空间需求保持不变')
  }
  useEffect(() => {
    function key(ev: KeyboardEvent) {
      if (busy || modal || renaming) return
      const k = ev.key.toLowerCase()
      if ((ev.ctrlKey || ev.metaKey) && k === 's') {
        ev.preventDefault()
        save()
        return
      }
      if ((ev.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return
      if ((ev.ctrlKey || ev.metaKey) && (k === 'z' || k === 'y')) {
        ev.preventDefault()
        step(k === 'y' || ev.shiftKey)
      }
      if (k === 'delete' && variant.rooms.some((r) => r.id === selection.room && !r.locked))
        open({ type: 'delete' })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const common: Shared = { project: p, variant, evaluation, edit, select, selection, open, notify }
  const opts = { ...common, close }
  const variants = { ...common, ranked, choose }
  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <img src="/mark.svg" alt="" />
          PlanFlow
        </div>
        <i className="divider" />
        <div className="project-menu" ref={menuRef}>
          {renaming ? (
            <input
              className="rename"
              defaultValue={p.name}
              autoFocus
              onFocus={(e) => e.target.select()}
              maxLength={40}
              onBlur={(e) => {
                const name = e.target.value.trim()
                if (name && name !== p.name) edit({ ...p, name })
                setRenaming(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.currentTarget.value = p.name
                  e.currentTarget.blur()
                }
              }}
            />
          ) : (
            <button className="project-name" onClick={() => setMenu(!menu)}>
              <span className="truncate">{p.name}</span>
              <ChevronDown size={15} />
            </button>
          )}
          {menu && (
            <div className="popup project-popup">
              <button
                onClick={() => {
                  setRenaming(true)
                  setMenu(false)
                }}
              >
                <PenLine size={15} />
                重命名项目
              </button>
              <button
                onClick={() => {
                  open({ type: 'reset' })
                  setMenu(false)
                }}
              >
                <RotateCcw size={15} />
                重新载入示例
              </button>
              <button
                onClick={() => {
                  open({ type: 'help' })
                  setMenu(false)
                }}
              >
                <CircleHelp size={15} />
                操作与快捷键
              </button>
            </div>
          )}
        </div>
        <span className={'saved ' + (p === saved ? 'ok' : '')}>
          {p === saved ? (
            <>
              <CloudCheck size={16} />
              已保存
            </>
          ) : p === initial && !saved ? (
            <>
              <i />
              示例项目
            </>
          ) : (
            <>
              <i />
              未保存
            </>
          )}
        </span>
        <div className="grow" />
        <div className="history-buttons">
          <button
            className="icon-btn"
            title="撤销 (Ctrl+Z)"
            disabled={!history.current.undo.length}
            onClick={() => step()}
          >
            <Undo2 size={18} />
          </button>
          <button
            className="icon-btn"
            title="重做 (Ctrl+Y)"
            disabled={!history.current.redo.length}
            onClick={() => step(true)}
          >
            <Redo2 size={18} />
          </button>
        </div>
        <i className="divider" />
        <button
          className="btn ghost sketch-launch"
          title="识别手绘草图"
          onClick={() => open({ type: 'sketch' })}
        >
          <PencilRuler size={17} />
          识别手绘
        </button>
        <button title="导入 CAD" className="btn ghost" onClick={() => open({ type: 'import' })}>
          <FileUp size={17} />
          导入 CAD
        </button>
        <button title="保存" className="btn ghost" onClick={save}>
          <Save size={17} />
          保存
        </button>
        <button title="导出" className="btn export" onClick={() => open({ type: 'export' })}>
          <Download size={16} />
          导出
        </button>
        <button className="btn primary generate" onClick={() => generate(!!locked)}>
          {locked ? <LockKeyhole size={17} /> : <Sparkles size={17} />}
          {locked ? '局部重新生成' : '生成方案'}
        </button>
      </header>
      <nav className="compact-nav">
        <button
          className={drawer === 'left' ? 'active' : ''}
          onClick={() => setDrawer(drawer === 'left' ? undefined : 'left')}
        >
          <PanelLeft size={15} />
          需求与限制
        </button>
        {isCadBase(p) ? (
          <button onClick={() => setDrawer('right')}>{baseName(p)}</button>
        ) : (
          <button onClick={() => open({ type: 'score', target: { id: p.active } })}>
            方案 {p.active} · {evaluation.total} 分
          </button>
        )}
        <button
          className={drawer === 'right' ? 'active' : ''}
          onClick={() => setDrawer(drawer === 'right' ? undefined : 'right')}
        >
          {selectedName ? selectedName + ' 属性' : selection.feature ? '要素属性' : '方案评价'}
          <PanelRight size={15} />
        </button>
      </nav>
      <main className={'editor ' + (drawer ? 'show-' + drawer : '')}>
        {drawer && (
          <button className="drawer-overlay" aria-label="收起侧栏" onClick={() => setDrawer(undefined)} />
        )}
        <LeftPanel
          {...common}
          placing={placing}
          place={(k) => {
            place(k)
            if (k) setDrawer(undefined)
          }}
          select={(t) => {
            select(t)
            if (t.feature && drawer) setDrawer('right')
          }}
        />
        <div className="workspace">
          <Canvas
            {...common}
            placing={placing}
            place={place}
            run={(text) => generate(!!locked, text)}
            message={message}
            dismiss={() => setMessage('')}
            resetKey={resetKey}
          />
          <Candidates {...variants} />
        </div>
        <RightPanel
          {...common}
          generate={() => generate(!!locked)}
          place={(kind) => {
            place(kind)
            setDrawer(undefined)
            select({})
          }}
        />
      </main>
      {toast && (
        <div role="status" className="toast">
          <Check size={16} />
          {toast}
        </div>
      )}
      {busy && (
        <div className="busy" role="status">
          <div>
            <LoaderCircle size={23} className="animate-spin blue" />
            {busy}
          </div>
        </div>
      )}
      {modal?.type === 'needs' && <RequirementDialog {...opts} space={modal.space} />}
      {modal?.type === 'score' && (
        <ScoreDialog
          p={p}
          ranked={ranked}
          target={modal.target}
          close={close}
          drill={(target) => open({ type: 'score', target })}
        />
      )}
      {modal?.type === 'checks' && <ChecksDialog {...opts} />}
      {modal?.type === 'add' && <AddDialog {...opts} />}
      {modal?.type === 'export' && <ExportDialog {...opts} />}
      {modal?.type === 'sketch' && <SketchDialog project={p} load={load} close={close} />}
      {modal?.type === 'import' && <ImportDialog {...opts} load={load} />}
      {(modal?.type === 'compare' || modal?.type === 'areas') && (
        <CompareDialog {...variants} areas={modal.type === 'areas'} close={close} />
      )}
      {modal?.type === 'help' && (
        <Dialog
          title="操作与快捷键"
          sub="选择房间后可拖动，拖动四角控制点调整尺寸。滚轮缩放，中键平移。"
          close={close}
        >
          {shortcuts.map(([label, key]) => (
            <div key={label} className="toggle-row">
              <span>{label}</span>
              <b>{key}</b>
            </div>
          ))}
        </Dialog>
      )}
      {(modal?.type === 'delete' || modal?.type === 'reset') && (
        <Dialog
          title={modal.type === 'delete' ? '删除选中的房间？' : '重新载入示例项目？'}
          close={close}
          width={400}
          footer={
            <>
              <button className="btn" onClick={close}>
                取消
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  if (modal.type === 'delete') deleteRoom()
                  else {
                    load(example())
                    close()
                  }
                }}
              >
                确认
              </button>
            </>
          }
        >
          <p className="helper">
            {modal.type === 'delete'
              ? '仅移除当前方案中的房间，保留空间需求。若不再需要，请同时减少左侧的数量。'
              : '将替换当前布局及需求，确认后仍可撤销。'}
          </p>
        </Dialog>
      )}
    </div>
  )
}
