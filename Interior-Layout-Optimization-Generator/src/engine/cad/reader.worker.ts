import { readDxf } from './dxf'
import { MAX_BYTES, type Source } from './source'
import { recognize, type Options, type Outcome } from './recognize'

let source: Source | undefined
self.onmessage = async ({ data }: { data: { file?: File; options: Options } }) => {
  try {
    if (data.file) {
      const file = data.file
      if (file.size > MAX_BYTES) throw Error('CAD 文件不能超过 32 MB。')
      const buffer = await file.arrayBuffer()
      const header = new TextDecoder().decode(buffer.slice(0, 32))
      const dwg = /\.dwg$/i.test(file.name)
      if (dwg && !/^AC\d{4}/.test(header)) throw Error('文件头不是有效的 DWG，请选择原始 DWG 或导出为 DXF。')
      if (dwg || header.startsWith('AutoCAD Binary DXF')) {
        try {
          const { readBinary } = await import('./binary')
          source = await readBinary(buffer, file.name, dwg ? 'DWG' : 'DXF')
        } catch (err) {
          const message = (err as Error).message || ''
          throw Error(
            /[\u4e00-\u9fff]/.test(message)
              ? message
              : '二进制图纸解码失败，可能包含不支持的版本、代理实体或损坏数据。请在 CAD 中另存为二维文本 DXF。',
          )
        }
      } else source = readDxf(new Uint8Array(buffer), file.name)
    }
    if (!source) throw Error('图纸未加载，请重新选择文件。')
    const result: Outcome = recognize(source, data.options)
    self.postMessage(result)
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
