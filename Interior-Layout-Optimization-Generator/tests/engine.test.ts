import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activeVariant,
  area,
  defaultWeights,
  dimensions,
  gross,
  ids,
  isBed,
  rectOf,
  updateRoom,
  weighted,
  type Project,
  type Room,
} from '../src/engine/model'
import {
  applyIntent,
  example,
  optimize,
  parseIntent,
  setWeight,
  solve,
  withAddedRoom,
} from '../src/engine/generator'
import { connections, inside, intersect, shared } from '../src/engine/geometry'
import { evaluate, grade, rank } from '../src/engine/scoring'
import { makeFeature, parseProject, resizeShell, serializeProject } from '../src/engine/io'

function checkTiling(p: Project) {
  for (const { rooms } of p.variants) {
    assert.ok(rooms.every((r) => inside(r, p.boundary)))
    assert.equal(new Set(rooms.map((r) => r.id)).size, rooms.length)
    assert.ok(rooms.every((r, i) => rooms.slice(i + 1).every((o) => !intersect(r, o))))
    assert.ok(Math.abs(rooms.reduce((sum, r) => sum + area(r), 0) - gross(p.boundary)) < 0.0001)
  }
}
const result = (p: Project) => evaluate(p, activeVariant(p))

test('示例的面积、房间、建筑要素、门与硬约束均正确', () => {
  const p = example()
  assert.ok(Math.abs(gross(p.boundary) - 110) < 1)
  for (const [type, n] of [
    ['column', 2],
    ['shaft', 1],
    ['main', 1],
  ] as const)
    assert.equal(p.features.filter((f) => f.type === type).length, n)
  assert.deepEqual(
    p.variants.map((v) => v.id),
    ids,
  )
  checkTiling(p)
  for (const v of p.variants) {
    assert.equal(v.rooms.filter((r) => isBed(r.type)).length, 3)
    assert.equal(v.rooms.filter((r) => ['bath', 'ensuite'].includes(r.type)).length, 2)
    assert.ok(connections(v.rooms).filter((l) => l.style === 'door').length >= 5)
    const e = evaluate(p, v)
    assert.equal(e.checks.length, 10)
    assert.deepEqual(
      e.checks.flatMap((c) => c.errors),
      [],
    )
    for (const d of dimensions) {
      assert.ok(e.scores[d] >= 0 && e.scores[d] <= 100)
      assert.ok(e.reasons[d].negative.length + e.reasons[d].positive.length > 0)
    }
  }
  const [a, b, c] = p.variants.map((v) => evaluate(p, v))
  assert.ok(a.scores.access > b.scores.access && a.scores.efficiency > b.scores.efficiency)
  assert.ok(b.scores.privacy > a.scores.privacy && c.scores.pipes > a.scores.pipes)
  assert.equal(new Set([a.total, b.total, c.total]).size, 3)
})

test('权重总和固定为 100，极端值下隐私和管线方案分别胜出', () => {
  let w = defaultWeights
  for (const key of weighted)
    for (let n = 0; n <= 100; n++) {
      w = setWeight(w, key, n)
      assert.equal(w[key], n)
      assert.ok(Object.values(w).every((m) => m >= 0 && m <= 100 && Number.isInteger(m)))
      assert.equal(
        Object.values(w).reduce((s, v) => s + v),
        100,
      )
    }
  const p = example()
  assert.equal(rank(p)[0].variant.id, 'A')
  assert.equal(rank({ ...p, weights: setWeight(w, 'privacy', 100) })[0].variant.id, 'B')
  assert.equal(rank({ ...p, weights: setWeight(w, 'pipes', 100) })[0].variant.id, 'C')
})

test('生成器可复现、跨代变化且不破坏标准外框', () => {
  let p = example()
  assert.deepEqual(optimize(p, false), optimize(p, false))
  for (let i = 0; i < 6; i++) {
    const next = optimize(p, false)
    checkTiling(next)
    assert.notDeepEqual(next.variants[0].rooms, p.variants[0].rooms)
    assert.ok(rank(next).every((o) => o.evaluation.penalty === 0))
    p = next
  }
})

test('锁定主卧与客厅后，局部重排只改变当前方案的其余房间', () => {
  let p = example()
  for (const r of activeVariant(p).rooms)
    if (['master', 'living'].includes(r.type))
      p = updateRoom(p, r.id, { locked: { ...rectOf(r), angle: r.angle } })
  const before = activeVariant(p).rooms
  for (let i = 0; i < 5; i++) {
    const next = optimize(p, true)
    for (const r of before.filter((r) => r.locked))
      assert.deepEqual(
        activeVariant(next).rooms.find((o) => o.id === r.id),
        r,
      )
    assert.deepEqual(next.variants.slice(1), p.variants.slice(1))
    assert.notDeepEqual(activeVariant(next).rooms, activeVariant(p).rooms)
    checkTiling(next)
    p = next
  }
})

test('修改需求或增加房间会影响布局和约束', () => {
  const p = example()
  const initial = activeVariant(p).rooms.find((r) => r.type === 'master')!
  p.requirements.master.target = 20
  const changed = solve(p).variants[0].rooms.find((r) => r.type === 'master')!
  assert.ok(area(changed) > area(initial))
  const extra = withAddedRoom(p, 'study')
  assert.equal(extra.requirements.study.count, 1)
  assert.ok(activeVariant(extra).rooms.some((r) => r.type === 'study'))
  assert.equal(
    extra.variants[1].rooms.some((r) => r.type === 'study'),
    false,
  )
  const all = optimize(extra, false)
  assert.ok(all.variants.every((v) => v.rooms.filter((r) => r.type === 'study').length === 1))
  checkTiling(all)
})

test('十类硬约束均可触发并限制总分，重叠反馈覆盖两个房间', () => {
  const p = example()
  const checks = (i: number, edit: (project: Project, rooms: Room[]) => void) => {
    const copy = structuredClone(p)
    edit(copy, activeVariant(copy).rooms)
    const ev = result(copy)
    assert.ok(ev.checks[i].errors.length, ev.checks[i].title)
    assert.ok(ev.total <= 69)
    assert.equal(grade(ev), '需修正')
    return ev
  }
  checks(0, (_, rooms) => (rooms[0].x -= 100))
  const overlap = checks(1, (_, rooms) => (rooms[1].x -= 60))
  assert.ok(
    ['kitchen-1', 'foyer-1'].every(
      (k) => overlap.rooms[k].issues.some((s) => s.includes('重叠')) && overlap.rooms[k].total <= 69,
    ),
  )
  checks(2, (p) => p.requirements.bed.count++)
  checks(3, (p) => (p.features = p.features.filter((f) => f.type !== 'main')))
  checks(4, (_, rooms) => (rooms.find((r) => r.type === 'bed')!.h -= 60))
  checks(5, (p) => p.features.push(makeFeature('column', p.boundary, { x: 390, y: 30 })))
  checks(6, (_, rooms) => {
    const r = rooms[0]
    r.locked = { ...rectOf(r), angle: r.angle }
    r.x++
  })
  checks(7, (_, rooms) => (rooms[0].w = 75))
  checks(8, (p) => (p.features = p.features.filter((f) => f.type !== 'shaft')))
  checks(9, (p) => p.features.push(makeFeature('void', p.boundary)))
})

test('示例指令解析出三个不同意图，并调整权重和厨房位置', () => {
  const intents = parseIntent('让主卧更安静，把厨房靠近餐厅，但不要让厨房正对卧室走廊。')
  assert.deepEqual(
    intents.map((i) => i.type),
    ['quiet', 'near', 'screen'],
  )
  const p = optimize(applyIntent(example(), intents), false)
  assert.ok(p.weights.privacy > 20 && p.weights.access > 20)
  for (const v of p.variants) {
    assert.ok(v.screen)
    assert.ok(shared(v.rooms.find((r) => r.type === 'kitchen')!, v.rooms.find((r) => r.type === 'dining')!))
  }
})

test('项目 JSON 往返、矩形外框、识别缩放与错误处理', () => {
  const p = optimize(example(), false)
  const raw = serializeProject(p),
    file = JSON.parse(raw)
  assert.ok(file.drawings.A.doors.length > 0 && file.drawings.A.rooms[0].polygon.length === 4)
  assert.equal(file.drawings.A.summary.score, evaluate(p, p.variants[0]).total)
  assert.deepEqual(parseProject(raw), p)
  const simple = parseProject('{"boundary":{"w":1400,"h":860}}')
  checkTiling(simple)
  checkTiling(resizeShell(example(), 1521, 803))
  assert.throws(() => parseProject('not json'))
  assert.throws(() => parseProject('{"boundary":{"w":-1,"h":20}}'))
  assert.throws(() => parseProject(JSON.stringify({ ...p, weights: { ...defaultWeights, light: 100 } })))
  assert.throws(() => parseProject(JSON.stringify({ ...p, features: [{ type: 'unrecognized' }] })))
})
