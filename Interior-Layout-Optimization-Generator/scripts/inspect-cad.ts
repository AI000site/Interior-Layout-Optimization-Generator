import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { readDxf } from '../src/engine/cad/dxf'
import { readBinary } from '../src/engine/cad/binary'
import { recognize } from '../src/engine/cad/recognize'
import { gross } from '../src/engine/model'

for (const file of process.argv.slice(2)) {
  const data = await readFile(file),
    name = basename(file)
  const format = /\.dwg$/i.test(file) ? 'DWG' : 'DXF'
  const binary = format === 'DWG' || data.subarray(0, 20).toString().startsWith('AutoCAD Binary DXF')
  const source = binary
    ? await readBinary(
        new Uint8Array(data).buffer,
        name,
        format,
        './node_modules/@mlightcad/libredwg-web/wasm',
      )
    : readDxf(data, name)
  const { report, meta, error } = recognize(source)
  console.log(name, { paths: source.paths.length, layers: meta.layers.length, unit: meta.unit })
  if (report) {
    const p = report.project
    console.log({
      boundary: p.boundary,
      area: gross(p.boundary),
      counts: Object.fromEntries(
        [...new Set(p.features.map((f) => f.type))].map((k) => [
          k,
          p.features.filter((f) => f.type === k).length,
        ]),
      ),
      warnings: report.warnings,
    })
  } else {
    console.error(error)
    process.exitCode = 1
  }
}
