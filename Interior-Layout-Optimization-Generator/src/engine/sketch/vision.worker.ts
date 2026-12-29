import { analyzeSketch, type Raster } from './vision'
self.onmessage = ({ data }: { data: Raster }) => {
  const result = analyzeSketch(data)
  self.postMessage(result, { transfer: [result.letterMask.buffer] })
}
