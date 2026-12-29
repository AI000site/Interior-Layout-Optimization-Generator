import { MAX_BYTES } from './source'
import type { Options, Outcome } from './recognize'

// One worker per open drawing. The raw entities stay off the UI thread and are
// discarded on cancel/confirm. Reclassification does not reparse binary files.
export class CadSession {
  private worker?: Worker
  private timer?: number
  private cancel?: () => void
  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    clearTimeout(this.timer)
    this.cancel?.()
    this.cancel = undefined
  }
  async run(file?: File, options: Options = {}): Promise<Outcome> {
    if (file && file.size > MAX_BYTES) throw Error('CAD 文件不能超过 32 MB。')
    if (file && !file.size) throw Error('所选文件为空，请重新选择。')
    if (file && !/\.(dwg|dxf)$/i.test(file.name)) throw Error('请选择 DWG、DXF 或 PlanFlow JSON 文件。')
    if (!this.worker)
      this.worker = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' })
    const worker = this.worker
    return new Promise<Outcome>((resolve, reject) => {
      const end = () => {
        clearTimeout(this.timer)
        this.cancel = undefined
      }
      this.cancel = () => reject(new DOMException('已取消', 'AbortError'))
      this.timer = window.setTimeout(() => {
        end()
        this.dispose()
        reject(Error('图纸解析超时，请精简到单层住宅后重试。'))
      }, 45000)
      worker.onerror = (event) => {
        event.preventDefault()
        end()
        this.dispose()
        reject(Error('无法启动或运行 CAD 解析器，请重新选择文件，或另存为文本 DXF。'))
      }
      worker.onmessage = ({ data }: { data: Outcome }) => {
        end()
        if (!data.meta) {
          this.dispose()
          reject(Error(data.error || '无法读取该图纸。'))
          return
        }
        resolve(data)
      }
      worker.postMessage({ file, options })
    })
  }
}
