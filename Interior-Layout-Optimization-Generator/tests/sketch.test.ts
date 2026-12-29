import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import Tesseract from 'tesseract.js'
import { readLabels, suggestions, ocrParams } from '../src/engine/sketch/labels'
import { defaultMeasures, angleAt, verify, sketchProject } from '../src/engine/sketch/calibration'
import { example, optimize } from '../src/engine/generator'
import { areaTable } from '../src/engine/areas'
import { gross, isCadBase } from '../src/engine/model'
import { parseProject, serializeProject } from '../src/engine/io'
import { analyzeSketch } from '../src/engine/sketch/vision'
const sample = PNG.sync.read(readFileSync('public/sketch.png'))
const w = sample.width,
  h = sample.height,
  gray = Uint8Array.from({ length: w * h }, (_, i) => sample.data[4 * i + 1])
const result = analyzeSketch({ gray, w, h })
test('草图示例的真实像素识别出外框与室内墙段', () => {
  assert.equal(result.status, 'closed')
  assert.equal(result.polygon.length, 4)
  assert.ok(result.walls.length > 3)
})
test('离线 LSTM 读取草图实测标注', async () => {
  const mask = new PNG({ width: w, height: h })
  result.letterMask.forEach((on, i) => {
    mask.data.fill(on ? 0 : 255, i * 4, i * 4 + 3)
    mask.data[i * 4 + 3] = 255
  })
  const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    langPath: './node_modules/@tesseract.js-data/eng/4.0.0_best_int',
    cacheMethod: 'none',
  })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT, ...ocrParams })
    const { data } = await worker.recognize(PNG.sync.write(mask), {}, { blocks: true, text: true })
    const m = suggestions(readLabels(data, result.polygon), result.polygon)
    assert.deepEqual([m.width, m.depth, m.angle, m.corner], ['12000', '9000', '90', 0])
    assert.equal(verify(result.polygon, m).area, 108)
    const sketch = sketchProject(example(), 'draw.png', result.polygon, result.walls, m, true)
    assert.ok(isCadBase(sketch))
    assert.equal(gross(sketch.boundary), 108)
    assert.ok(sketch.features.every((f) => f.type === 'wall' && f.movable))
    assert.ok(sketch.features.length > 3)
    const saved = serializeProject(sketch),
      loaded = parseProject(saved)
    assert.deepEqual(loaded.cad, sketch.cad)
    assert.deepEqual(loaded.boundary, sketch.boundary)
    assert.ok(!saved.includes('data:image'))
    const tamper = JSON.parse(saved)
    tamper.boundary.w += 100
    assert.throws(() => parseProject(JSON.stringify(tamper)), /校准记录/)
    const plans = optimize(loaded, false)
    assert.ok(areaTable(plans).reports.every((r) => r.total === 108 && !r.issue))
  } finally {
    await worker.terminate()
  }
})
const m = { ...defaultMeasures, width: '12000', depth: '9000', angle: '90' }
test('缺尺寸、未复核、错误单位、角度及面积冲突均不能导入；空白图片不会生成虚假边界', () => {
  const empty = analyzeSketch({ w: 280, h: 220, gray: new Uint8Array(280 * 220).fill(255) })
  assert.equal(empty.status, 'empty')
  assert.deepEqual(empty.polygon, [])
  for (const patch of [
    { width: '' },
    { depth: '' },
    { width: '-10' },
    { width: '12' },
    { angle: '' },
    { angle: '75' },
    { angle: 'NaN' },
    { referenceArea: '95' },
  ]) {
    const input = { ...m, ...patch }
    assert.ok(verify(result.polygon, input).error)
    assert.throws(() => sketchProject(example(), 'ask.png', result.polygon, [], input, true))
  }
  assert.throws(() => sketchProject(example(), 'ask.png', result.polygon, [], m, false))
  const [a, b, c, d] = result.polygon
  assert.match(verify([a, c, b, d], m).error, /交叉/)
  assert.equal(verify(result.polygon, { ...m, unit: 'm', width: '12', depth: '9' }).area, 108)
  assert.equal(verify(result.polygon, { ...m, unit: 'cm', width: '1200', depth: '900' }).area, 108)
  assert.match(verify(result.polygon, { ...m, width: '7000' }).warning, /比例/)
})
test('凹形边界使用多边形面积并复核 270° 内角，斜边要求独立校核，角度与拖动同步', () => {
  const ring = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 60 },
    { x: 80, y: 60 },
    { x: 80, y: 90 },
    { x: 0, y: 90 },
  ]
  assert.equal(angleAt(ring, 3), 270)
  assert.equal(angleAt([...ring].reverse(), 2), 270)
  assert.match(verify(ring, m).error, /异形/)
  const r = verify(ring, { ...m, corner: 3, angle: '270', referenceLength: '3000' })
  assert.equal(r.area, 96)
  assert.equal(r.error, '')
  assert.equal(r.lengths[3], 300)
  assert.match(verify(ring, { ...m, corner: 3, angle: '270', referenceLength: '2800' }).error, /边长/)
  const diagonal = [
    { x: 0, y: 0 },
    { x: 90, y: 0 },
    { x: 120, y: 30 },
    { x: 120, y: 90 },
    { x: 0, y: 90 },
  ]
  const base = { ...m, corner: 1, angle: '135', referenceArea: '103.5' }
  assert.equal(verify(diagonal, base).error, '')
  assert.equal(verify(diagonal, base).area, 103.5)
  diagonal[1].x = 82
  assert.match(verify(diagonal, base).error, /内角/)
})

test('斜角草图生成后只计真实轮廓内的房间，余角独立列入未分配', () => {
  const poly = [
    { x: 0, y: 0 },
    { x: 90, y: 0 },
    { x: 120, y: 30 },
    { x: 120, y: 90 },
    { x: 0, y: 90 },
  ]
  const p = sketchProject(
    example(),
    '斜角草图.png',
    poly,
    [],
    { ...m, corner: 1, angle: '135', referenceArea: '103.5' },
    true,
  )
  const next = optimize(p, false)
  const reports = areaTable(next).reports
  for (const r of reports) {
    assert.equal(r.issue, '')
    assert.equal(r.total, 103.5)
    assert.ok(r.rows.find((o) => o.kind === 'remainder'))
    assert.equal(Math.round(r.rows.reduce((s, o) => s + o.share!, 0) * 10), 1000)
  }
})
