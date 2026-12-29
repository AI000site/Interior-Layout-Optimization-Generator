import { area, catalog, gross, type Boundary, type Kind, type Project, type Variant } from './model'
import { inside, intersect } from './geometry'

export const areaColors: Record<Kind | 'remainder', string> = {
  master: '#376be0',
  bed: '#87abef',
  living: '#e4a148',
  dining: '#e9c283',
  kitchen: '#48ad92',
  ensuite: '#449abd',
  bath: '#81c6da',
  foyer: '#a48bda',
  balcony: '#8ab960',
  laundry: '#6582b1',
  store: '#b69579',
  study: '#9284b6',
  hall: '#9caabc',
  remainder: '#e5eaf0',
}
export type AreaRow = {
  key: string
  name: string
  kind: Kind | 'remainder'
  sqm: number
  share: number | null
  roomId?: string
}
export interface AreaReport {
  total: number
  assigned: number
  issue: string
  rows: AreaRow[]
}
// Geometric floor area, not the sum of requested areas or of the room labels rounded for display.
export function areaReport(b: Boundary, v: Variant, byType = false): AreaReport {
  const total = gross(b),
    assigned = v.rooms.reduce((sum, r) => sum + area(r), 0)
  const overlap = v.rooms.some((r, i) => v.rooms.slice(i + 1).some((other) => intersect(r, other) > 0))
  const outside = v.rooms.some((r) => !inside(r, b))
  const issue = [
    overlap ? '房间重叠' : '',
    outside ? '超出外框' : '',
    !v.rooms.length ? '尚无房间' : '',
    !total ? '外框无效' : '',
  ]
    .filter(Boolean)
    .join('、')
  const grouped = new Map<string, AreaRow>()
  for (const r of v.rooms) {
    const key = byType ? r.type : `${r.type}:${r.id}`
    const row = grouped.get(key) ?? {
      key,
      name: byType ? catalog[r.type][0] : r.name,
      kind: r.type,
      sqm: 0,
      share: null,
      roomId: byType ? undefined : r.id,
    }
    row.sqm += area(r)
    grouped.set(key, row)
  }
  const rows = [...grouped.values()].sort((a, b) => b.sqm - a.sqm)
  if (!issue) {
    if (total - assigned > 1e-7)
      rows.push({ key: 'remainder', name: '未分配', kind: 'remainder', sqm: total - assigned, share: null })
    // Apportion tenths of one percent. Include the unassigned remainder so the visible total is 100.0%.
    const shares = rows.map((row, i) => {
      const exact = (row.sqm / total) * 1000,
        base = Math.floor(exact)
      return { i, base, fraction: exact - base }
    })
    const spare = 1000 - shares.reduce((s, o) => s + o.base, 0)
    shares
      .sort((a, b) => b.fraction - a.fraction)
      .forEach(({ i, base }, j) => (rows[i].share = (base + (j < spare ? 1 : 0)) / 10))
  }
  return { total, assigned, issue, rows }
}
export function areaTable(p: Project, byType = false) {
  const variants = [...p.variants].sort((a, b) => a.id.localeCompare(b.id))
  const reports = variants.map((v) => areaReport(p.boundary, v, byType))
  const all = reports.flatMap((r) => r.rows)
  const keys = [...new Set(all.map((r) => r.key))]
  const rows = keys
    .map((key) => {
      const cells = reports.map((r) => r.rows.find((o) => o.key === key))
      const sample = all.find((r) => r.key === key)!
      const names = [...new Set(cells.flatMap((c) => (c ? [c.name] : [])))]
      return {
        key,
        name: names.join(' / '),
        kind: sample.kind,
        cells,
        largest: Math.max(...cells.map((c) => c?.sqm ?? 0)),
      }
    })
    .sort((a, b) => Number(a.kind === 'remainder') - Number(b.kind === 'remainder') || b.largest - a.largest)
  return { variants, reports, rows }
}
export function percent(n: number | null | undefined) {
  return n == null ? '—' : n.toFixed(1) + '%'
}
export function areaCsv(p: Project, byType = false) {
  const { rows, reports, variants } = areaTable(p, byType)
  const body = [
    ['空间', ...variants.flatMap((v) => [`方案 ${v.id} 面积 (㎡)`, `方案 ${v.id} 占比`])],
    ...rows.map((row) => [
      row.name,
      ...row.cells.flatMap((c) => (c ? [c.sqm.toFixed(2), percent(c.share)] : ['', ''])),
    ]),
    ['外框合计', ...reports.flatMap((r) => [r.total.toFixed(2), r.issue || '100.0%'])],
    ['口径', '按实际外框面积计算，含阳台、过道及未分配面积；遇重叠、越界暂停统计。'],
  ]
  const quote = (value: string) =>
    '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
  return '\uFEFF' + body.map((row) => row.map(quote).join(',')).join('\r\n')
}
