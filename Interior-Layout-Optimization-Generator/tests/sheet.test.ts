import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PlanSheet } from '../src/components/Plan'
import { parseProject } from '../src/engine/io'
import { activeVariant } from '../src/engine/model'
import { evaluate } from '../src/engine/scoring'
import { connections, trip } from '../src/engine/geometry'

const project = parseProject(readFileSync('public/example-boundary.json', 'utf8'))
const variant = activeVariant(project)
test('示例外框可识别，SVG 包含门窗、家具、房间、面积、评分且不含编辑控件', () => {
  const evaluation = evaluate(project, variant)
  assert.equal(evaluation.penalty, 0)
  const sheet = renderToStaticMarkup(createElement(PlanSheet, { project, variant, evaluation }))
  for (const s of [
    '<svg',
    '主卧',
    '客厅',
    '主入口',
    '综合评分',
    '硬约束',
    'm²',
    '管线经济性',
    '<ellipse',
    'stroke="#428cbb"',
  ])
    assert.ok(sheet.includes(s), s)
  assert.doesNotMatch(sheet, /room-hit|feature-hit|<script|data-room/)
})
test('主卧动线经过通向主卧的实际门洞，断开后不生成穿墙路线', () => {
  const links = connections(variant.rooms)
  const start = variant.rooms.find((r) => r.type === 'living')!
  const master = variant.rooms.find((r) => r.type === 'master')!
  const door = links.find((l) => l.a === master)!
  const path = trip(start, master, links, () => true)
  assert.ok(path.some((pt) => pt.y === door.at && pt.x > door.from && pt.x < door.to))
  assert.deepEqual(
    trip(
      start,
      master,
      links.filter((l) => l !== door),
      () => true,
    ),
    [],
  )
})
