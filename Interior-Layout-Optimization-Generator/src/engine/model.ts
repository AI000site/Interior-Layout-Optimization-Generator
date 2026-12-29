// Coordinates are centimetres in plan space. North is up. Areas are derived, never cached.
export const catalog = {
  master: ['主卧', '#e6effc', '#477ac6'],
  bed: ['次卧', '#eaf2fe', '#477ac6'],
  living: ['客厅', '#fbf0dd', '#bd8032'],
  dining: ['餐厅', '#fcf3e3', '#bd8032'],
  kitchen: ['厨房', '#e3f3ec', '#259677'],
  ensuite: ['主卫', '#e1f2f8', '#3192b1'],
  bath: ['公卫', '#e1f2f8', '#3192b1'],
  foyer: ['玄关', '#f0ecf9', '#8966c3'],
  balcony: ['阳台', '#edf5df', '#669d40'],
  laundry: ['洗衣房', '#e1f2f8', '#3192b1'],
  store: ['储藏室', '#f2ede8', '#9e7757'],
  study: ['书房', '#e9edf9', '#677bb6'],
  hall: ['过道', '#f8f5ee', '#8a8172'],
} as const
export type Kind = keyof typeof catalog
export type Space = Exclude<Kind, 'hall'>
export const spaces = (Object.keys(catalog) as Kind[]).filter((k): k is Space => k !== 'hall')
export const elementNames = {
  main: '主入口',
  secondary: '次入口',
  window: '窗户',
  door: '室内门',
  column: '结构柱',
  shaft: '管井',
  wall: '墙体',
  void: '不可使用区域',
}
export type ElementKind = keyof typeof elementNames
export const elementTypes = Object.keys(elementNames) as ElementKind[]
export interface Point {
  x: number
  y: number
}
export interface Rect extends Point {
  w: number
  h: number
}
export function polygonArea(points: Point[]) {
  const origin = points[0]
  return (
    Math.abs(
      points.reduce((sum, a, i) => {
        const b = points[(i + 1) % points.length]
        return sum + (a.x - origin.x) * (b.y - origin.y) - (b.x - origin.x) * (a.y - origin.y)
      }, 0),
    ) / 2
  )
}
export interface Boundary {
  /** CAD shell, relative to the top-left of the drawing bounds, in cm. */
  polygon?: Point[]
  w: number
  h: number
  extension: { x: number; w: number; h: number }
}
export interface Feature extends Rect {
  id: string
  type: ElementKind
  sourceLayer?: string
  movable?: boolean
  circle?: boolean
  /** Shape coordinates relative to the feature box, normalized to [0,1]. */
  profile?: Point[]
}
export interface Requirement {
  count: number
  min: number
  target: number
  max: number
  exterior: boolean
  daylight: boolean
  privacy: 1 | 2 | 3
  plumbing: boolean
  passage: boolean
}
export type Needs = Record<Space, Requirement>
export interface Room extends Rect {
  id: string
  type: Kind
  name: string
  angle: number
  locked?: Rect & { angle: number }
}
export const dimensionNames = {
  light: '采光',
  access: '动线便捷',
  privacy: '隐私度',
  efficiency: '空间效率',
  furniture: '家具适配',
  ventilation: '通风潜力',
  pipes: '管线经济性',
}
export type Dimension = keyof typeof dimensionNames
export const dimensions = Object.keys(dimensionNames) as Dimension[]
export type Weighted = Exclude<Dimension, 'ventilation'>
export type Weights = Record<Weighted, number>
export const defaultWeights: Weights = {
  light: 20,
  access: 20,
  privacy: 20,
  efficiency: 15,
  furniture: 15,
  pipes: 10,
}
export const weighted = Object.keys(defaultWeights) as Weighted[]
export const shortNames: Record<Weighted, string> = {
  light: '采光',
  access: '便捷',
  privacy: '隐私',
  efficiency: '空间效率',
  furniture: '家具适配',
  pipes: '管线经济',
}
export const strategies = {
  A: {
    title: '公共空间最大化',
    plus: '客餐厅连续开敞',
    minus: '公私分隔较少',
    description: '客厅、餐厅与阳台连续布置，缩短公共动线，把更多面积留给家庭活动。',
  },
  B: {
    title: '隐私优先',
    plus: '入户视线有遮挡',
    minus: '过道面积较大',
    description: '在玄关设置屏风，分散卧室入口，并以较长的过道隔开会客区与休息区。',
  },
  C: {
    title: '管线经济优先',
    plus: '湿区集中布置',
    minus: '客厅面宽受限',
    description: '围绕管井集中布置厨卫，优先压缩给排水距离，餐厅靠近厨房。',
  },
}
export type ID = keyof typeof strategies
export const ids = Object.keys(strategies) as ID[]
export interface Variant {
  id: ID
  rooms: Room[]
  screen: boolean
  revision: number
}
export interface Constraint {
  type: 'quiet' | 'near' | 'screen' | 'light' | 'public' | 'plumbing' | 'efficiency' | 'fit'
  sourceRoom: Kind
  targetRoom?: Kind
  priority: number
  explanation: string
}
export interface CadSource {
  fileName: string
  format: 'DXF' | 'DWG' | 'Sketch'
  calibration?: {
    widthCm: number
    depthCm: number
    corner: number
    angle: number
    referenceArea?: number
    edgeCm?: number
  }
  unit: string
  method: string
  pathCount: number
}
export interface Project {
  cad?: CadSource
  version: 1
  name: string
  boundary: Boundary
  features: Feature[]
  requirements: Needs
  weights: Weights
  variants: Variant[]
  active: ID
  seed: number
  constraints: Constraint[]
}
export type Scores = Record<Dimension, number>
export interface Reason {
  positive: string[]
  negative: string[]
}
export interface Check {
  title: string
  errors: { text: string; roomId?: string; related?: string }[]
}
export interface Assessment {
  scores: Scores
  reasons: Record<Dimension, Reason>
  total: number
}
export interface RoomAssessment extends Assessment {
  neighbors: string[]
  issues: string[]
  suggestions: string[]
}
export interface Evaluation extends Assessment {
  checks: Check[]
  rooms: Record<string, RoomAssessment>
  penalty: number
  suggestions: { text: string; roomId: string }[]
}
export interface LayoutService {
  generate(p: Project, local: boolean): Promise<Project>
}
export interface CadAdapter {
  read(file: File): Promise<Project>
}
export const constraintsLabel = [
  '外框边界',
  '空间重叠',
  '必需空间',
  '入口至客厅可达',
  '卧室通达',
  '门扇冲突',
  '锁定区域',
  '基本家具布置',
  '上下水距离',
  '不可改造区域',
]

export function defaultNeeds(): Needs {
  const need = (
    count: number,
    min: number,
    target: number,
    max: number,
    privacy: 1 | 2 | 3,
    exterior = false,
    daylight = false,
    plumbing = false,
    passage = false,
  ): Requirement => ({ count, min, target, max, privacy, exterior, daylight, plumbing, passage })
  return {
    master: need(1, 13, 16, 23, 3, true, true),
    bed: need(2, 9, 11, 16, 3, true, true),
    living: need(1, 16, 20, 32, 1, true, true, false, true),
    dining: need(1, 8, 12, 18, 1, false, true, false, true),
    kitchen: need(1, 5, 9, 13, 2, true, true, true),
    ensuite: need(1, 3, 5, 8, 3, false, false, true),
    bath: need(1, 3, 5, 8, 2, false, false, true),
    foyer: need(1, 2, 5, 8, 1, false, false, false, true),
    balcony: need(1, 3, 6, 10, 1, true, true),
    laundry: need(0, 2, 4, 7, 2, false, false, true),
    store: need(0, 1, 3, 6, 2),
    study: need(0, 5, 8, 14, 2, true, true),
  }
}
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const area = (r: Rect) => (r.w * r.h) / 10000
export const gross = (b: Boundary) =>
  (b.polygon ? polygonArea(b.polygon) : b.w * b.h + b.extension.w * b.extension.h) / 10000
export const baseName = (p: Project) => (p.cad?.format === 'Sketch' ? '手绘底图' : 'CAD 底图')
export const isCadBase = (p: Project) => !!p.cad && p.variants.every((v) => !v.rooms.length)
export const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })
export const right = (r: Rect) => r.x + r.w
export const bottom = (r: Rect) => r.y + r.h
export const isBed = (k: Kind) => k === 'bed' || k === 'master'
export const isOpen = (k: Kind) => ['living', 'dining', 'foyer', 'hall'].includes(k)
export const activeVariant = (p: Project) => p.variants.find((v) => v.id === p.active)!
export const rectOf = ({ x, y, w, h }: Rect) => ({ x, y, w, h })
export const findRoom = (rooms: Room[], k: Kind) => rooms.find((r) => r.type === k)
export function updateVariant(p: Project, patch: Partial<Variant>): Project {
  return { ...p, variants: p.variants.map((v) => (v.id === p.active ? { ...v, ...patch } : v)) }
}
export function updateRoom(p: Project, id: string, patch: Partial<Room>): Project {
  return updateVariant(p, {
    rooms: activeVariant(p).rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
  })
}
