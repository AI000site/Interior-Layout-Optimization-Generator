import type { Worker as TextWorker } from 'tesseract.js'
import { ocrParams, readLabels, type Label } from './labels'
import type { SketchLines, Raster } from './vision'

export type SketchImage = { url: string; fileName: string; w: number; h: number; lines: SketchLines }
function detect(image: Raster, signal: AbortSignal) {
  return new Promise<SketchLines>((resolve, reject) => {
    const worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      worker.terminate()
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      finish()
      reject(Error('识别已取消'))
    }
    const timer = window.setTimeout(() => {
      finish()
      reject(Error('轮廓处理超时，请裁剪图纸后重试。'))
    }, 20000)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      finish()
      resolve(data)
    }
    worker.onerror = () => {
      finish()
      reject(Error('无法分析图像，请转换为清晰的 PNG 或 JPG 后重试。'))
    }
    worker.postMessage(image, [image.gray.buffer])
  })
}
export async function readImage(file: File, signal: AbortSignal, rotation = 0): Promise<SketchImage> {
  if (!/\.(png|webp|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg|webp)$/i.test(file.type))
    throw Error('请选择 PNG、JPG 或 WebP 图片。')
  if (!file.size || file.size > 16 * 1024 * 1024) throw Error('图片为空或超过 16 MB，建议裁剪到单个户型。')
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw Error('无法解码此图片，请选择有效的 PNG、JPG 或 WebP 文件。')
  }
  const canvas = document.createElement('canvas')
  try {
    if (Math.min(image.width, image.height) < 120) throw Error('图片分辨率过低，短边至少需要 120 像素。')
    const scale = Math.min(1, 1100 / Math.max(image.width, image.height)),
      width = Math.round(image.width * scale),
      height = Math.round(image.height * scale)
    if (Math.min(width, height) < 95) throw Error('图片过于狭长，请先裁出单个户型。')
    canvas.width = rotation % 2 ? height : width
    canvas.height = rotation % 2 ? width : height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((rotation * Math.PI) / 2)
    ctx.drawImage(image, -width / 2, -height / 2, width, height)
  } finally {
    image.close()
  }
  signal.throwIfAborted()
  const { width: w, height: h } = canvas,
    pixels = canvas.getContext('2d')!.getImageData(0, 0, w, h).data
  const gray = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++)
    gray[i] = (pixels[4 * i] * 77 + pixels[4 * i + 1] * 150 + pixels[4 * i + 2] * 29) >> 8
  const lines = await detect({ w, h, gray }, signal)
  return { url: canvas.toDataURL('image/png'), fileName: file.name, w, h, lines }
}
export async function readText(image: SketchImage, signal: AbortSignal): Promise<Label[]> {
  const { lines, w, h } = image
  if (!lines.letterMask.some(Boolean)) return []
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!,
    im = ctx.createImageData(w, h)
  im.data.fill(255)
  for (let i = 0; i < w * h; i++) if (lines.letterMask[i]) im.data.fill(0, i * 4, i * 4 + 3)
  ctx.putImageData(im, 0, 0)
  const { default: T } = await import('tesseract.js')
  signal.throwIfAborted()
  const url = new URL(import.meta.env.BASE_URL + 'ocr/', location.href).href
  let worker: TextWorker | undefined
  const stop = () => {
    void worker?.terminate()
    worker = undefined
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    worker = await T.createWorker('eng', T.OEM.LSTM_ONLY, {
      workerPath: url + 'worker.min.js',
      langPath: url,
      corePath: url + 'tesseract-core-lstm.wasm.js',
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: () => {},
    })
    signal.throwIfAborted()
    await worker.setParameters({ ...ocrParams, tessedit_pageseg_mode: T.PSM.SPARSE_TEXT })
    const result = await worker.recognize(canvas, {}, { blocks: true, text: true })
    const labels = readLabels(result.data, lines.polygon)
    if (!labels.some((l) => l.ax === 'depth' && l.confidence >= 65)) {
      signal.throwIfAborted()
      const side = document.createElement('canvas')
      side.width = h
      side.height = w
      const sideCtx = side.getContext('2d')!
      sideCtx.translate(h, 0)
      sideCtx.rotate(Math.PI / 2)
      sideCtx.drawImage(canvas, 0, 0)
      const rotated = await worker.recognize(side, {}, { blocks: true, text: true })
      labels.push(...readLabels(rotated.data, lines.polygon, h))
    }
    return labels
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
