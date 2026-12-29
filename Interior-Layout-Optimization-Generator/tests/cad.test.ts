import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PlanSheet } from '../src/components/Plan'
import { readDxf } from '../src/engine/cad/dxf'
import { recognize, type Options } from '../src/engine/cad/recognize'
import { cadAdapter, parseProject, resizeShell, serializeProject } from '../src/engine/io'
import { activeVariant, gross, isCadBase, type ElementKind, type Project } from '../src/engine/model'
import { inside, outline } from '../src/engine/geometry'
import { optimize } from '../src/engine/generator'
import { evaluate, rank } from '../src/engine/scoring'

const example = readFileSync('public/residence.dxf')
const source = readDxf(example, '住宅测绘示例.dxf')
const feature = (p: Project, k: ElementKind) => p.features.filter((f) => f.type === k)
const lines = (...values: (number | string)[]) => values.join('\n') + '\n'
const line = (layer: string, x: number, y: number, u: number, v: number) =>
  lines(0, 'LINE', 8, layer, 10, x, 20, y, 11, u, 21, v)
const box = (l: string, x: number, y: number, w: number, h: number) =>
  lines(
    0,
    'LWPOLYLINE',
    8,
    l,
    90,
    4,
    70,
    1,
    10,
    x,
    20,
    y,
    10,
    x + w,
    20,
    y,
    10,
    x + w,
    20,
    y + h,
    10,
    x,
    20,
    y + h,
  )
const text = (entities: string, unit = 4, blocks = '') =>
  lines(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, unit, 0, 'ENDSEC') +
  blocks +
  lines(0, 'SECTION', 2, 'ENTITIES') +
  entities +
  lines(0, 'ENDSEC', 0, 'EOF')
function parse(entities: string, unit = 4, opts: Options = {}, blocks = '') {
  const result = recognize(readDxf(new TextEncoder().encode(text(entities, unit, blocks)), '外框.dxf'), opts)
  assert.ok(result.report, result.error)
  return result.report
}

test('文本 DXF 真正读取建筑边界、双线墙、块内柱和门窗，导入不混入模板', async () => {
  const file = new File([example], '住宅测绘示例.dxf')
  const p = await cadAdapter.read(file)
  assert.equal(p.cad?.unit, 'mm')
  assert.ok(isCadBase(p))
  assert.equal(gross(p.boundary), 113.07)
  assert.equal(p.boundary.polygon?.length, 8)
  assert.equal(feature(p, 'wall').length, 22)
  assert.equal(feature(p, 'column').length, 3)
  assert.equal(feature(p, 'column').filter((f) => f.circle).length, 1)
  assert.equal(feature(p, 'window').length, 9)
  assert.equal(feature(p, 'door').length, 5)
  assert.equal(feature(p, 'shaft').length, 1)
  assert.equal(feature(p, 'main').length, 1)
  assert.deepEqual(
    feature(p, 'wall')
      .filter((f) => !f.movable)
      .map((f) => [f.w, f.h]),
    [[320, 20]],
  )
  assert.ok(!p.features.some((f) => f.sourceLayer === 'A-ANNO'))
  const changed = recognize(source, { layers: { 'S-COL': 'ignore', 'A-SHAFT': 'column' } }).report!.project
  assert.equal(feature(changed, 'column').length, 1)
  assert.equal(feature(changed, 'shaft').length, 0)
})

test('乱序 LINE 闭合、原点偏移、方向反转、中文图层和竖向墙厚', () => {
  const p = parse(
    line('户型边界', -10, 18, 2, 18) +
      line('户型边界', 2, 26, 2, 18) +
      line('户型边界', -10, 26, -10, 18) +
      line('户型边界', 2, 26, -10, 26) +
      line('墙体', -3, 25, -3, 19) +
      line('墙体', -2.8, 19, -2.8, 25) +
      box('柱子', -7, 23, 0.4, 0.5) +
      line('窗', -6, 26, -4, 26),
    6,
  ).project
  assert.equal(p.cad?.method, '线段拼合')
  assert.equal(gross(p.boundary), 96)
  assert.deepEqual(
    feature(p, 'column').map((f) => [f.x, f.y, f.w, f.h]),
    [[300, 250, 40, 50]],
  )
  assert.deepEqual(
    feature(p, 'wall').map((f) => [f.x, f.y, f.w, f.h]),
    [[700, 100, 20, 600]],
  )
  assert.equal(feature(p, 'window')[0].y, 0)
})

test('未指定图层的外框、嵌套块的插入基点、旋转、阵列及缩放', () => {
  const blocks =
    lines(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'S-COL', 10, 100, 20, 100) +
    box('0', 100, 100, 400, 300) +
    lines(
      0,
      'ENDBLK',
      0,
      'BLOCK',
      2,
      'B',
      10,
      0,
      20,
      0,
      0,
      'INSERT',
      8,
      '0',
      2,
      'S-COL',
      10,
      0,
      20,
      0,
      41,
      2,
      42,
      1,
      50,
      90,
      0,
      'ENDBLK',
      0,
      'ENDSEC',
    )
  const p = parse(
    box('0', 0, 0, 12000, 8100) +
      line('墙', 6800, 0, 6800, 8000) +
      lines(0, 'INSERT', 8, '0', 2, 'B', 10, 3000, 20, 2000, 70, 2, 44, 4000),
    4,
    {},
    blocks,
  ).project
  assert.deepEqual(
    feature(p, 'column').map((f) => [f.x, f.y, f.w, f.h]),
    [
      [270, 530, 30, 80],
      [670, 530, 30, 80],
    ],
  )
  assert.equal(gross(p.boundary), 97.2)
})

test('缺失单位时推测、手动改单位、选择不同轮廓和非闭合估算标识', () => {
  const boundaries = box('边界', 0, 0, 1200, 900) + box('边界', 100, 100, 900, 600)
  const r = parse(boundaries, 0)
  assert.equal(r.project.cad?.unit, 'cm')
  assert.equal(gross(r.project.boundary), 108)
  assert.equal(gross(parse(boundaries, 0, { boundary: 1 }).project.boundary), 54)
  assert.equal(parse(boundaries, 4, { unit: 'cm' }).project.boundary.w, 1200)
  assert.ok(parse(line('墙', 0, 0, 9000, 0) + line('墙', 9000, 0, 9000, 7600)).estimated)
  assert.ok(recognize(source, { unit: 'm' }).error)
})

test('凹形边界会排除穿过凹口的房间，缩放、JSON、SVG 保留底图几何', () => {
  const project = recognize(source).report!.project
  const p = resizeShell(project, 1584, 1152)
  const loaded = parseProject(serializeProject(p))
  assert.deepEqual(loaded.boundary, p.boundary)
  assert.deepEqual(loaded.features, p.features)
  assert.deepEqual(loaded.cad, p.cad)
  assert.ok(isCadBase(loaded))
  assert.equal(inside({ x: 1, y: 820, w: 250, h: 100 }, project.boundary), false)
  assert.equal(inside({ x: 400, y: 820, w: 250, h: 100 }, project.boundary), true)
  const variant = activeVariant(project)
  const svg = renderToStaticMarkup(
    createElement(PlanSheet, { project, variant, evaluation: evaluate(project, variant) }),
  )
  assert.ok(svg.includes(outline(project.boundary)))
  assert.match(svg, /CAD 底图/)
  assert.doesNotMatch(svg, /综合评分|主卧/)
  const ring = [
    { x: 0, y: 0 },
    { x: 350, y: 0 },
    { x: 350, y: 420 },
    { x: 450, y: 420 },
    { x: 450, y: 0 },
    { x: 800, y: 0 },
    { x: 800, y: 800 },
    { x: 0, y: 800 },
  ]
  assert.equal(
    inside(
      { x: 200, y: 150, w: 400, h: 400 },
      { polygon: ring, w: 800, h: 800, extension: { x: 0, w: 0, h: 0 } },
    ),
    false,
  )
})

test('基于识别底图生成方案不会改写外框与要素，保留实际阳台位置', () => {
  const p = recognize(source).report!.project
  const next = optimize(p, false)
  assert.ok(!isCadBase(next))
  assert.deepEqual(next.features, p.features)
  assert.deepEqual(next.boundary, p.boundary)
  for (const v of next.variants) {
    const balcony = v.rooms.find((r) => r.type === 'balcony')!
    assert.deepEqual([balcony.x, balcony.y, balcony.w, balcony.h], [380, 810, 410, 150])
    assert.ok(v.rooms.every((r) => inside(r, p.boundary)))
  }
  const best = rank(next)[0].evaluation
  assert.equal(best.penalty, 0, JSON.stringify(best.checks.flatMap((c) => c.errors)))
})

test('无效 DXF 和空图纸不会回退到示例项目', async () => {
  await assert.rejects(cadAdapter.read(new File(['hello'], '坏文件.dxf')), /DXF/)
  assert.throws(() => readDxf(new TextEncoder().encode(text('')), 'test.dxf'), /模型空间/)
  assert.throws(
    () =>
      parseProject(
        JSON.stringify({
          ...recognize(source).report!.project,
          boundary: { w: 1200, h: 850, polygon: [{ x: 0, y: 0 }] },
        }),
      ),
    /外轮廓/,
  )
})
