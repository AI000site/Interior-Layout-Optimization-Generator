import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { example } from '../src/engine/generator'
import { SketchReview } from '../src/components/SketchDialog'
import { AreaCompare } from '../src/components/AreaCompare'
import { rectangle } from '../src/engine/cad/contours'
import type { Project } from '../src/engine/model'
import type { Label } from '../src/engine/sketch/labels'

// Mount the real React controls in an isolated test DOM. Image inference is tested separately against the PNG.
const dom = new JSDOM('<html><body><div id="root"></div></body></html>')
const { window } = dom,
  doc = window.document
Object.assign(globalThis, { window, document: doc, IS_REACT_ACT_ENVIRONMENT: true })
window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
window.HTMLDialogElement.prototype.close = function () {
  this.open = false
}
const button = (name: string) => {
  const b = [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  assert.ok(b, `缺少 ${name}`)
  return b
}
const field = (name: string) => {
  const node = doc.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)
  assert.ok(node)
  return node
}
const fill = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
const agree = () => {
  const box = doc.querySelector<HTMLInputElement>('input[type="checkbox"]')
  assert.ok(box)
  act(() => box.click())
}

test('校准组件：识别值仍需人工确认，输入错误、切换单位和改图会取消确认', async () => {
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(doc.getElementById('root')!)
  const accepted: Project[] = []
  const image = {
    fileName: 'photo.jpg',
    url: 'data:image/png;base64,',
    w: 800,
    h: 600,
    lines: {
      status: 'closed' as const,
      polygon: rectangle({ x: 30, y: 30, w: 720, h: 540 }),
      walls: [],
      letterMask: new Uint8Array(),
      count: 4,
    },
  }
  const labels: Label[] = [
    { value: 12000, ax: 'width', unit: '', position: { x: 400, y: 10 }, confidence: 90 },
    { value: 9000, ax: 'depth', unit: '', position: { x: 10, y: 300 }, confidence: 90 },
    { value: 90, ax: 'angle', unit: '°', position: { x: 60, y: 60 }, confidence: 90 },
  ]
  act(() =>
    root.render(
      createElement(SketchReview, {
        project: example(),
        close: () => {},
        load: (p) => accepted.push(p),
        image,
        labels,
        ocrError: false,
        reset: () => {},
        rotate: () => {},
      }),
    ),
  )
  const submit = () => button('确认导入底图')
  assert.equal(field('外框总宽').value, '12000')
  assert.ok(doc.body.textContent.includes('108.00 ㎡'))
  assert.ok(submit().disabled)
  agree()
  assert.ok(!submit().disabled)
  fill(field('实测内角'), '73')
  assert.ok(submit().disabled)
  assert.match(doc.body.textContent, /超过 2°/)
  fill(field('实测内角'), '90')
  assert.ok(submit().disabled)
  agree()
  const units = doc.querySelector<HTMLSelectElement>('select[aria-label="尺寸单位"]')!
  act(() => {
    units.value = 'm'
    units.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(field('外框总宽').value, '12')
  assert.equal(field('外框总深').value, '9')
  assert.ok(submit().disabled)
  agree()
  act(() => button('直角规整').click())
  assert.ok(submit().disabled)
  act(() => button('边长与角度').click())
  assert.equal(doc.querySelectorAll('.ink-edges > button').length, 4)
  act(() => button('返回尺寸校准').click())
  agree()
  act(() => submit().click())
  assert.equal(accepted.length, 1)
  assert.equal(accepted[0].boundary.w, 1200)
  assert.equal(accepted[0].cad?.format, 'Sketch')
  act(() => root.unmount())
})
test('面积对比组件：切换逐房与按类型统计，同时列出三方案', async () => {
  const { createRoot } = await import('react-dom/client'),
    root = createRoot(doc.getElementById('root')!)
  act(() => root.render(createElement(AreaCompare, { p: example() })))
  const rows = () => doc.querySelectorAll('tbody tr').length
  assert.equal(doc.querySelectorAll('thead th').length, 4)
  assert.equal(rows(), 11)
  assert.ok(doc.body.textContent.includes('次卧 1'))
  assert.ok(doc.body.textContent.includes('次卧 2'))
  act(() => button('按类型合计').click())
  assert.equal(rows(), 10)
  assert.equal(doc.querySelectorAll('tfoot td').length, 3)
  act(() => button('逐个房间').click())
  assert.equal(rows(), 11)
  act(() => root.unmount())
})
