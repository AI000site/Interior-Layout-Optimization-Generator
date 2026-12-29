import { arc, drawing, flatten, TOO_LARGE, type Node, type Vertex } from './source'

type Pair = [number, string]
const str = (pairs: Pair[], key: number) => pairs.find(([code]) => code === key)?.[1] ?? ''
const num = (pairs: Pair[], key: number, fallback = 0) =>
  str(pairs, key) === '' ? fallback : Number(str(pairs, key))
const point = (pairs: Pair[], key = 10) => ({ x: num(pairs, key, NaN), y: num(pairs, key + 10, NaN) })
const decode = (s: string) =>
  s.replace(/\\U\+([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
function vertices(pairs: Pair[]) {
  const points: Vertex[] = []
  for (const [code, value] of pairs) {
    if (code === 10) points.push({ x: +value, y: NaN })
    if (code === 20 && points.length) points[points.length - 1].y = +value
    if (code === 42 && points.length) points[points.length - 1].bulge = +value
  }
  return points
}
function hatchPaths(pairs: Pair[]) {
  const loops: Vertex[][] = []
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] !== 92) continue
    const poly = Number(pairs[i][1]) & 2
    const path: Pair[] = []
    for (i++; i < pairs.length && ![92, 97, 75].includes(pairs[i][0]); i++) path.push(pairs[i])
    i--
    if (!poly && path.some(([k, v]) => k === 72 && v !== '1')) continue
    const pts = vertices(path)
    if (pts.length >= 3) loops.push(pts)
  }
  return loops
}
export function readDxf(bytes: Uint8Array, name: string) {
  let text = new TextDecoder().decode(bytes)
  if (text.includes('\ufffd')) {
    const codepage = /ANSI_(932|949|950|1252|936)/i.exec(text.slice(0, 65000))?.[1]
    const encoding =
      codepage === '932'
        ? 'shift-jis'
        : codepage === '950'
          ? 'big5'
          : codepage === '949'
            ? 'euc-kr'
            : codepage === '1252'
              ? 'windows-1252'
              : 'gb18030'
    text = new TextDecoder(encoding).decode(bytes)
  }
  if (!/\bSECTION\b/i.test(text) || !/\bENTITIES\b/i.test(text))
    throw Error('不是有效的 DXF 文件，或缺少 ENTITIES 模型空间。请另存为常规二维 DXF。')
  const doc = drawing()
  let section = '',
    dest = doc.model,
    poly: Vertex[] | undefined,
    kind = '',
    pairs: Pair[] = []
  function flush() {
    if (kind === 'SECTION') {
      section = str(pairs, 2).toUpperCase()
      dest = doc.model
      if (section === 'HEADER') {
        const i = pairs.findIndex(([k, v]) => k === 9 && v === '$INSUNITS')
        if (i >= 0 && pairs[i + 1]?.[0] === 70) doc.units = Number(pairs[i + 1][1])
      }
      return
    }
    if (kind === 'ENDSEC') {
      section = ''
      return
    }
    if (section === 'TABLES' && kind === 'LAYER') {
      if (num(pairs, 62) < 0 || num(pairs, 70) & 1) doc.hidden.add(decode(str(pairs, 2)))
      return
    }
    if (section !== 'BLOCKS' && section !== 'ENTITIES') return
    if (kind === 'BLOCK') {
      dest = []
      doc.blocks.set(decode(str(pairs, 2)).toUpperCase(), {
        base: { x: num(pairs, 10), y: num(pairs, 20) },
        nodes: dest,
      })
      return
    }
    if (kind === 'ENDBLK') {
      dest = doc.model
      return
    }
    if (kind === 'SEQEND') {
      poly = undefined
      return
    }
    if (kind === 'VERTEX') {
      poly?.push({ ...point(pairs), bulge: num(pairs, 42) })
      return
    }
    poly = undefined
    if (num(pairs, 67) === 1 || num(pairs, 60) === 1) return
    const layer = decode(str(pairs, 8) || '0')
    function add(points: Vertex[], closed = false, width = 0) {
      const node: Node = { kind: 'path', layer, points, closed, width }
      dest.push(node)
    }
    switch (kind) {
      case 'LINE':
        add([point(pairs), point(pairs, 11)])
        break
      case 'LWPOLYLINE':
        add(vertices(pairs), !!(num(pairs, 70) & 1), num(pairs, 43) || num(pairs, 40))
        break
      case 'POLYLINE':
        poly = []
        add(poly, !!(num(pairs, 70) & 1), num(pairs, 40))
        break
      case 'SOLID':
      case 'TRACE':
      case '3DFACE': {
        const keys = kind === '3DFACE' ? [10, 11, 12, 13] : [10, 11, 13, 12]
        add(
          keys.map((n) => point(pairs, n)).filter((p) => Number.isFinite(p.x)),
          true,
        )
        break
      }
      case 'CIRCLE':
        dest.push(arc(layer, point(pairs), num(pairs, 40)))
        break
      case 'ARC':
        dest.push(
          arc(
            layer,
            point(pairs),
            num(pairs, 40),
            (num(pairs, 50) * Math.PI) / 180,
            (num(pairs, 51) * Math.PI) / 180,
            false,
          ),
        )
        break
      case 'HATCH':
        for (const pts of hatchPaths(pairs)) add(pts, true)
        break
      case 'INSERT':
      case 'MINSERT':
        dest.push({
          layer,
          name: decode(str(pairs, 2)),
          origin: point(pairs),
          scaleX: num(pairs, 41, 1),
          scaleY: num(pairs, 42, 1),
          angle: (num(pairs, 50) * Math.PI) / 180,
          columns: Math.max(1, num(pairs, 70, 1)),
          rows: Math.max(1, num(pairs, 71, 1)),
          columnGap: num(pairs, 44),
          rowGap: num(pairs, 45),
        })
        break
      default:
        doc.skipped++
    }
  }
  // Iterate group-code pairs without constructing an AST of annotations or object dictionaries.
  const lines = text
    .replace(/^\uFEFF/, '')
    .trimStart()
    .split(/\r\n|\n|\r/)
  if (lines.length > 3500000) throw Error(TOO_LARGE)
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const key = lines[i].trim(),
      val = lines[i + 1].trim()
    if (!/^\d+$/.test(key)) throw Error(`DXF 第 ${i + 1} 行不是有效组码，请检查文件完整性。`)
    if (+key === 0) {
      flush()
      pairs = []
      kind = val.toUpperCase()
      if (kind === 'EOF') break
    } else if (key !== '999') pairs.push([+key, val])
  }
  if (kind !== 'EOF') flush()
  return flatten(doc, name, 'DXF')
}
