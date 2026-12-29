import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Only load these on a sketch import. Both dev and dist use the very same local OCR assets.
function offlineOcr(): Plugin {
  const files = {
    'worker.min.js': 'tesseract.js/dist/worker.min.js',
    'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
    'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  }
  const assets = Object.entries(files).map(([name, rel]) => ({
    name,
    path: fileURLToPath(new URL('./node_modules/' + rel, import.meta.url)),
  }))
  return {
    name: 'planflow-offline-ocr',
    configureServer(server) {
      for (const asset of assets)
        server.middlewares.use('/ocr/' + asset.name, (_req, res) => {
          res.setHeader(
            'Content-Type',
            asset.name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
          )
          res.end(readFileSync(asset.path))
        })
    },
    generateBundle() {
      for (const { name, path } of assets)
        this.emitFile({ type: 'asset', fileName: 'ocr/' + name, source: readFileSync(path) })
    },
  }
}
export default defineConfig({
  plugins: [react(), tailwindcss(), offlineOcr()],
  optimizeDeps: { exclude: ['@mlightcad/libredwg-web'] },
  worker: { format: 'es' },
})
