import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { areaReport, areaTable, areaCsv } from '../src/engine/areas'
import { example } from '../src/engine/generator'
import { activeVariant, area, gross, updateRoom, updateVariant } from '../src/engine/model'
import { serializeProject } from '../src/engine/io'
import { evaluate } from '../src/engine/scoring'
import { PlanSheet } from '../src/components/Plan'

test('使用实际外框作为分母，逐房与合并统计均为 100%，次卧分开且与方案排序无关', () => {
  const p = example(),
    total = gross(p.boundary)
  for (const v of p.variants) {
    const report = areaReport(p.boundary, v)
    assert.equal(report.issue, '')
    assert.equal(report.rows.length, v.rooms.length)
    assert.equal(Math.round(report.rows.reduce((sum, r) => sum + r.share!, 0) * 10), 1000)
    for (const room of v.rooms) {
      const r = report.rows.find((o) => o.roomId === room.id)!
      assert.equal(r.sqm, area(room))
      assert.ok(Math.abs(r.share! - (area(room) / total) * 100) < 0.101)
    }
    const merged = areaReport(p.boundary, v, true)
    const bedrooms = report.rows.filter((r) => r.kind === 'bed')
    assert.equal(bedrooms.length, 2)
    assert.equal(merged.rows.find((r) => r.kind === 'bed')!.sqm, bedrooms[0].sqm + bedrooms[1].sqm)
  }
  const { variants, rows } = areaTable({ ...p, variants: [...p.variants].reverse() })
  assert.deepEqual(
    variants.map((v) => v.id),
    ['A', 'B', 'C'],
  )
  assert.equal(rows.filter((r) => r.kind === 'bed').length, 2)
  assert.ok(new Set(rows.find((r) => r.kind === 'living')!.cells.map((c) => c?.share)).size > 1)
})
test('移除房间留下未分配空间；越界和重叠不重复计算占比，也不污染其他方案', () => {
  const p = example(),
    v = activeVariant(p),
    dropped = v.rooms[0]
  const reduced = updateVariant(p, { rooms: v.rooms.slice(1) })
  const rest = areaTable(reduced).rows.find((r) => r.kind === 'remainder')!
  assert.ok(Math.abs(rest.cells[0]!.sqm - area(dropped)) < 0.0001)
  assert.equal(rest.cells[1], undefined)
  for (const x of [-120, dropped.x + 50]) {
    const moved = updateRoom(p, dropped.id, { x }),
      stats = areaTable(moved).reports
    assert.match(stats[0].issue, /重叠|外框/)
    assert.ok(stats[0].rows.every((r) => r.share === null))
    assert.equal(stats[1].issue, '')
    assert.equal(stats[2].issue, '')
    assert.ok(
      JSON.parse(serializeProject(moved)).drawings.A.rooms.every(
        (r: { areaPercent: number | null }) => r.areaPercent === null,
      ),
    )
  }
})
test('CSV、JSON、SVG 与界面共用面积计算，CSV 转义自定义房间名', () => {
  const p = updateRoom(example(), 'living-1', { name: '=客厅,"主要"' })
  const v = activeVariant(p),
    report = areaReport(p.boundary, v)
  const csv = areaCsv(p)
  assert.ok(csv.startsWith('\ufeff'))
  assert.match(csv, /方案 C 占比/)
  assert.ok(csv.includes(`"'=客厅,""主要"" / 客厅"`))
  const sheet = renderToStaticMarkup(
    createElement(PlanSheet, { project: p, variant: v, evaluation: evaluate(p, v) }),
  )
  const json = JSON.parse(serializeProject(p))
  for (const r of report.rows) {
    assert.equal(
      json.drawings.A.rooms.find((room: { id: string }) => room.id === r.roomId).areaPercent,
      r.share,
    )
    assert.ok(sheet.includes(r.share!.toFixed(1) + '%'))
    assert.ok(csv.includes(r.share!.toFixed(1) + '%'))
  }
})
