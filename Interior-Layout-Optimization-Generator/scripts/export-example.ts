import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PlanSheet } from '../src/components/Plan'
import { PNG } from 'pngjs'
import { areaCsv } from '../src/engine/areas'
import { sketchProject, defaultMeasures } from '../src/engine/sketch/calibration'
import { analyzeSketch } from '../src/engine/sketch/vision'
import { example } from '../src/engine/generator'
import { serializeProject } from '../src/engine/io'
import { activeVariant, type Project } from '../src/engine/model'
import { evaluate } from '../src/engine/scoring'
import { readDxf } from '../src/engine/cad/dxf'
import { recognize } from '../src/engine/cad/recognize'

function writeExample(project: Project, svgName: string, jsonName: string) {
  const variant = activeVariant(project)
  const svg = renderToStaticMarkup(
    createElement(PlanSheet, { project, variant, evaluation: evaluate(project, variant) }),
  )
  writeFileSync('examples/' + svgName, svg)
  writeFileSync('examples/' + jsonName, serializeProject(project))
}
mkdirSync('examples', { recursive: true })
writeExample(example(), 'plan-a.svg', 'planflow.json')
const cad = recognize(readDxf(readFileSync('public/residence.dxf'), '住宅测绘示例.dxf'))
if (!cad.report) throw new Error(cad.error)
writeExample(cad.report.project, 'cad-base.svg', 'cad-base.json')

writeFileSync('examples/areas.csv', areaCsv(example()))
const image = PNG.sync.read(readFileSync('public/sketch.png'))
const gray = Uint8Array.from({ length: image.width * image.height }, (_, i) => image.data[4 * i + 1])
const result = analyzeSketch({ w: image.width, h: image.height, gray })
// Reference dimensions of the labeled fixture. Only the CLI supplies them; UI uses OCR + manual verification.
const sketch = sketchProject(
  example(),
  '住宅手绘示例.png',
  result.polygon,
  result.walls,
  { ...defaultMeasures, width: '12000', depth: '9000', angle: '90' },
  true,
)
writeExample(sketch, 'sketch-base.svg', 'sketch-base.json')
