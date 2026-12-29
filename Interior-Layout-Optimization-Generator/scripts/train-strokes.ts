// Reproducible small classifier for likely wall strokes vs extension lines and dimension marks.
// Training uses only locally synthesized pen strokes; no customer sketches or calls to a training service.
import { writeFileSync } from 'node:fs'
import { findCandidates, infer, type Model } from '../src/engine/sketch/strokes'
let state = 271828
const next = () => ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
const rand = (lo: number, hi: number) => Math.floor(lo + (hi - lo + 1) * next())
const W = 360,
  H = 285
function drawing() {
  const pixels = new Uint8Array(W * H),
    truth = new Uint8Array(W * H)
  const ink = (x: number, y: number, u: number, v: number, thick: number, wall = true) => {
    const n = Math.max(u - x, v - y),
      wave = next() * 1.4
    for (let i = 0; i <= n; i++) {
      const err = Math.round(wave * Math.sin(i / 20) + next() - 0.5)
      for (let k = -Math.floor(thick / 2); k < Math.ceil(thick / 2); k++) {
        const at = (y + (x === u ? i : err + k)) * W + x + (y === v ? i : err + k)
        pixels[at] = 1
        if (wall) truth[at] = 1
      }
    }
  }
  const l = rand(24, 73),
    t = rand(28, 60),
    r = rand(290, 338),
    b = rand(221, 268),
    wt = rand(2, 5)
  ink(l, t, r, t, wt)
  ink(l, b, r, b, wt)
  ink(l, t, l, b, wt)
  ink(r, t, r, b, wt)
  const a = rand(l + 47, r - 60),
    d = rand(t + 48, b - 56)
  ink(l, d, r - rand(0, 68), d, rand(1, 4))
  ink(a, t, a, d, rand(1, 4))
  ink(a + 34, d, a + 34, b - rand(0, 26), rand(1, 4))
  const dim = rand(1, 2),
    q = rand(6, t - 13),
    c = rand(7, l - 11)
  ink(l - 6, q, r + 6, q, dim, false)
  ink(c, t - 5, c, b + 6, dim, false)
  for (const x of [l, a, r]) ink(x, q - 4, x, t - 5, 1, false)
  for (const y of [t, d, b]) ink(c - 4, y, l - 3, y, 1, false)
  for (let i = 0; i < 8; i++) {
    const x = rand(30, 245),
      y = rand(12, 268)
    if (i < 3) ink(x, y, x + rand(30, 95), y, rand(1, 2), false)
    else for (let k = 0; k < 7; k++) ink(x + k * 8, y, x + k * 8, y + rand(8, 13), rand(1, 3), false)
  }
  return findCandidates(pixels, W, H).map(({ a, b, vertical, features }) => {
    let count = 0
    const len = vertical ? b.y - a.y : b.x - a.x
    for (let i = 0; i <= len; i++)
      for (let j = -3; j <= 3; j++) {
        if (truth[(a.y + (vertical ? i : j)) * W + a.x + (vertical ? j : i)]) {
          count++
          break
        }
      }
    return { features, target: count / len > 0.74 ? 1 : 0 }
  })
}
const train = Array.from({ length: 200 }, drawing).flat(),
  test = Array.from({ length: 42 }, drawing).flat()
const init = () => next() - 0.5
const model: Model = {
  hidden: Array.from({ length: 8 }, () => Array.from({ length: 8 }, init)),
  output: Array.from({ length: 9 }, init),
}
for (let epoch = 0; epoch < 55; epoch++)
  for (let n = 0; n < train.length; n++) {
    const { features, target } = train[rand(0, train.length - 1)],
      x = [...features, 1]
    const a = model.hidden.map((row) => Math.tanh(x.reduce((s, v, i) => s + v * row[i], 0)))
    const error = target - infer(features, model),
      rate = 0.045 / (1 + epoch / 15)
    model.hidden.forEach((row, i) => {
      const g = error * model.output[i] * (1 - a[i] * a[i])
      x.forEach((v, k) => (row[k] += rate * g * v))
      model.output[i] += rate * error * a[i]
    })
    model.output[8] += rate * error
  }
const correct = test.filter((o) => Number(infer(o.features, model) > 0.5) === o.target).length
console.log(
  `Synthetic stroke candidates: ${train.length} train / ${test.length} validation, ${correct} correct (not a real-world benchmark).`,
)
writeFileSync(
  'src/engine/sketch/ink-model.json',
  JSON.stringify(model, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v)) + '\n',
)
