import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlignJustify,
  Armchair,
  Bath,
  BedDouble,
  BedSingle,
  BookOpen,
  Box,
  BrickWall,
  Building,
  Check,
  ChefHat,
  CircleAlert,
  DoorClosed,
  DoorOpen,
  Footprints,
  Grid2X2,
  LockKeyhole,
  MoveDiagonal,
  PanelTop,
  Pipette,
  ShieldCheck,
  Sofa,
  Sun,
  SunMedium,
  TreePine,
  Utensils,
  WashingMachine,
  Wind,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  catalog,
  type Kind,
  type Dimension,
  type ElementKind,
  type Project,
  type Weights,
  type ID,
  type Evaluation,
  type Variant,
  type Space,
} from '../engine/model'
import type { Target } from './Plan'

export type Scored = { variant: Variant; evaluation: Evaluation }
export type ScoreTarget = { id: ID; room?: string; key?: Dimension }
export type ModalState =
  | { type: 'needs'; space: Space }
  | { type: 'score'; target: ScoreTarget }
  | {
      type:
        | 'import'
        | 'export'
        | 'compare'
        | 'areas'
        | 'sketch'
        | 'add'
        | 'project'
        | 'help'
        | 'checks'
        | 'delete'
        | 'reset'
    }
export type Edit = (p: Project, group?: string) => void
export interface Shared {
  project: Project
  edit: Edit
  variant: Variant
  evaluation: Evaluation
  selection: Target
  select: (t: Target) => void
  open: (d: ModalState) => void
  notify: (s: string) => void
}
export const roomIcons: Record<Kind, LucideIcon> = {
  master: BedDouble,
  bed: BedSingle,
  living: Sofa,
  dining: Utensils,
  kitchen: ChefHat,
  ensuite: Bath,
  bath: Bath,
  foyer: DoorOpen,
  balcony: TreePine,
  laundry: WashingMachine,
  store: Box,
  study: BookOpen,
  hall: AlignJustify,
}
export const featureIcons: Record<ElementKind, LucideIcon> = {
  main: DoorOpen,
  secondary: DoorClosed,
  window: PanelTop,
  door: DoorClosed,
  column: Building,
  shaft: Box,
  wall: BrickWall,
  void: Grid2X2,
}
export const scoreIcons: Record<Dimension, LucideIcon> = {
  light: Sun,
  access: Footprints,
  privacy: ShieldCheck,
  efficiency: MoveDiagonal,
  furniture: Armchair,
  ventilation: Wind,
  pipes: Pipette,
}
export const weightIcons: Record<keyof Weights, LucideIcon> = {
  ...scoreIcons,
  light: SunMedium,
  privacy: LockKeyhole,
}
export function SpaceIcon({ kind }: { kind: Kind }) {
  const Icon = roomIcons[kind]
  return (
    <span className="space-icon" style={{ backgroundColor: catalog[kind][1], color: catalog[kind][2] }}>
      <Icon size={17} strokeWidth={1.85} />
    </span>
  )
}
export function NumberField({
  value,
  onCommit,
  min = 0,
  max = 5000,
  step = 1,
  unit,
  label,
  disabled = false,
}: {
  value: number
  onCommit: (n: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  label: string
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  function commit() {
    const n = Number(draft)
    const safe =
      draft.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n / step) * step)) : value
    setDraft(String(Number(safe.toFixed(2))))
    if (safe !== value) onCommit(Number(safe.toFixed(2)))
  }
  return (
    <label className="field flex-1">
      {label}
      <span className="number-wrap">
        <input
          type="number"
          disabled={disabled}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          step={step}
          min={min}
          max={max}
        />
        {unit && <span>{unit}</span>}
      </span>
    </label>
  )
}
export function Dialog({
  title,
  sub,
  children,
  close,
  footer,
  width = 490,
}: {
  title: string
  sub?: string
  children: ReactNode
  close: () => void
  footer?: ReactNode
  width?: number
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="dialog"
      style={{ width }}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="dialog-box">
        <div className="dialog-head">
          <div>
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button className="icon-btn" aria-label="关闭" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="dialog-content">{children}</div>
        {footer && <div className="dialog-footer">{footer}</div>}
      </div>
    </dialog>
  )
}
export function Toggle({ on, toggle, label }: { on: boolean; toggle: () => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={'switch ' + (on ? 'on' : '')}
      onClick={toggle}
    >
      <i />
    </button>
  )
}
export function Feedback({ warn = false, children }: { warn?: boolean; children: ReactNode }) {
  return (
    <div className={`feedback ${warn ? 'warn' : ''}`}>
      {warn ? <CircleAlert size={16} /> : <Check size={16} />}
      <div>{children}</div>
    </div>
  )
}
export function useOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const click = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', key)
    }
  }, [onClose])
  return ref
}
