import type { Page } from 'tesseract.js'
import { bounds } from '../cad/contours'
import type { Point } from '../model'
import { defaultMeasures, scales, type Measures, type Unit } from './calibration'

export type Label = {
  value: number
  unit: Unit | '°' | ''
  ax: 'width' | 'depth' | 'angle' | 'unknown'
  position: Point
  confidence: number
}
export const ocrParams = { tessedit_char_whitelist: '0123456789.,°mMc', user_defined_dpi: '150' }
export function readLabels(data: Page, ring: Point[], rotatedHeight?: number): Label[] {
  const box = bounds(ring)
  const results: Label[] = []
  for (const block of data.blocks ?? [])
    for (const paragraph of block.paragraphs)
      for (const line of paragraph.lines) {
        const parts =
          line.words.length > 1 && /^\s*\d+(?:[.,]\d+)?\s+(mm|m|cm|°)\s*$/i.test(line.text)
            ? [line]
            : line.words
        for (const word of parts) {
          const text = word.text
            .trim()
            .toLowerCase()
            .replace(/\s/g, '')
            .replace(/^(\d{1,2}),(\d{3})(?=mm|$)/, '$1$2')
            .replace(',', '.')
          const token = /^(\d{1,6}(?:\.\d{1,4})?)(mm|m|cm|°)?$/.exec(text)
          if (!token || Number(token[1]) <= 0) continue
          const unit = (token[2] ?? '') as Label['unit'],
            value = Number(token[1])
          const { x0, x1, y0, y1 } = word.bbox,
            cx = (x0 + x1) / 2,
            cy = (y0 + y1) / 2
          const position = rotatedHeight ? { x: cy, y: rotatedHeight - cx } : { x: cx, y: cy }
          const x = (position.x - box.x) / box.w,
            y = (position.y - box.y) / box.h
          const ax =
            unit === '°'
              ? 'angle'
              : x > 0.08 && x < 0.92 && (y < 0.07 || y > 0.93)
                ? 'width'
                : y > 0.08 && y < 0.92 && (x < 0.07 || x > 0.93)
                  ? 'depth'
                  : 'unknown'
          if (rotatedHeight && ax !== 'depth') continue
          results.push({ value, unit, ax, position, confidence: word.confidence })
        }
      }
  return results.sort((a, b) => b.confidence - a.confidence).slice(0, 24)
}
export function applyLabel(m: Measures, target: 'width' | 'depth' | 'angle', label: Label) {
  const value =
    target !== 'angle' && label.unit && label.unit !== '°'
      ? (label.value * scales[label.unit]) / scales[m.unit]
      : label.value
  return { ...m, [target]: String(Number(value.toFixed(4))) }
}
export function suggestions(labels: Label[], ring: Point[]): Measures {
  const result = { ...defaultMeasures }
  const unit = labels.find((l) => l.ax !== 'unknown' && l.confidence >= 65 && l.unit && l.unit !== '°')?.unit
  if (unit && unit !== '°') result.unit = unit
  for (const key of ['width', 'depth', 'angle'] as const) {
    const candidates = labels.filter((l) => l.ax === key && l.confidence >= 65)
    if (candidates.length !== 1) continue
    const token = candidates[0]
    const candidate = applyLabel(result, key, token),
      value = +candidate[key]
    if (key === 'angle') {
      if (!ring.length || value >= 360) continue
      const dist = (p: Point) => Math.hypot(p.x - token.position.x, p.y - token.position.y)
      result.corner = ring.reduce((k, p, i) => (dist(p) < dist(ring[k]) ? i : k), 0)
    } else if (value * scales[result.unit] < 150 || value * scales[result.unit] > 5000) continue
    result[key] = candidate[key]
  }
  return result
}
