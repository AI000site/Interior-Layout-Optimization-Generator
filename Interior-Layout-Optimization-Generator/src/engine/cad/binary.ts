import {
  Dwg_File_Type,
  LibreDwg,
  type DwgDatabase,
  type DwgEntity,
  type DwgLWPolylineEntity,
  type DwgPolyline2dEntity,
  type DwgPolyline3dEntity,
  type DwgInsertEntity,
  type DwgLineEntity,
  type DwgCircleEntity,
  type DwgArcEntity,
  type DwgSolidEntity,
  type DwgHatchEntityBase,
} from '@mlightcad/libredwg-web'
import { arc, drawing, flatten, type Node, type Source, type Vertex } from './source'

export function fromDatabase(db: DwgDatabase, name: string, format: Source['format']) {
  const doc = drawing()
  doc.units = db.header.INSUNITS ?? 0
  for (const l of db.tables.LAYER.entries) if (l.off || l.frozen) doc.hidden.add(l.name)
  function convert(entities: DwgEntity[]) {
    const nodes: Node[] = []
    for (const item of entities) {
      if (item.isInPaperSpace || item.isVisible === false) continue
      const e = item as
        | DwgLineEntity
        | DwgCircleEntity
        | DwgArcEntity
        | DwgSolidEntity
        | DwgLWPolylineEntity
        | DwgPolyline2dEntity
        | DwgPolyline3dEntity
        | DwgInsertEntity
        | DwgHatchEntityBase
      const layer = e.layer || '0'
      const add = (points: Vertex[], closed = false, width = 0) =>
        nodes.push({ layer, points, closed, width, kind: 'path' })
      switch (e.type) {
        case 'LINE':
          add([e.startPoint, e.endPoint])
          break
        case 'SOLID':
          add([e.corner1, e.corner2, e.corner4 ?? e.corner3, e.corner3], true)
          break
        case 'LWPOLYLINE':
          add(e.vertices, !!(e.flag & 512), e.constantWidth)
          break
        case 'POLYLINE2D':
        case 'POLYLINE3D':
          add(e.vertices, !!(e.flag & 1), e.startWidth)
          break
        case 'ARC':
          nodes.push(arc(layer, e.center, e.radius, e.startAngle, e.endAngle, false))
          break
        case 'CIRCLE':
          nodes.push(arc(layer, e.center, e.radius))
          break
        case 'INSERT':
          nodes.push({
            layer,
            name: e.name,
            origin: e.insertionPoint,
            scaleX: e.xScale || 1,
            scaleY: e.yScale || 1,
            angle: e.rotation || 0,
            columns: e.columnCount || 1,
            rows: e.rowCount || 1,
            columnGap: e.columnSpacing || 0,
            rowGap: e.rowSpacing || 0,
          })
          break
        case 'HATCH':
          for (const loop of e.boundaryPaths ?? []) {
            if ('vertices' in loop) add(loop.vertices, true)
            else if (loop.edges.every((edge) => edge.type === 1))
              add(
                loop.edges.flatMap((edge) => ('start' in edge ? [edge.start] : [])),
                true,
              )
          }
          break
        default:
          doc.skipped++
      }
    }
    return nodes
  }
  for (const block of db.tables.BLOCK_RECORD.entries) {
    if (!block.name || /^\*(model|paper)_space/i.test(block.name)) continue
    doc.blocks.set(block.name.toUpperCase(), {
      base: block.basePoint ?? { x: 0, y: 0 },
      nodes: convert(block.entities ?? []),
    })
  }
  const model = db.tables.BLOCK_RECORD.entries.find((b) => b.name?.toLowerCase() === '*model_space')
  doc.model = convert(model?.entities?.length ? model.entities : db.entities)
  return flatten(doc, name, format)
}
export async function readBinary(
  buffer: ArrayBuffer,
  name: string,
  format: Source['format'],
  wasmDirectory?: string,
) {
  const lib = await LibreDwg.create(wasmDirectory)
  const pointer = lib.dwg_read_data(buffer, format === 'DWG' ? Dwg_File_Type.DWG : Dwg_File_Type.DXF)
  if (!pointer) throw Error(`无法打开 ${format}，请检查图纸版本、密码保护或损坏情况。`)
  try {
    return fromDatabase(lib.convert(pointer), name, format)
  } finally {
    lib.dwg_free(pointer)
  }
}
