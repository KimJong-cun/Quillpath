import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const script = fileURLToPath(new URL('./word-pdf.vbs', import.meta.url)).replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
export const maxWordPreviewBytes = 10 * 1024 * 1024
let converting = false

export async function renderWordPdf(bytes) {
  if (bytes.byteLength > maxWordPreviewBytes) return {error: 'too-large'}
  if (process.platform !== 'win32') return {error: 'unavailable'}
  if (converting) return {error: 'busy'}
  converting = true
  let folder
  try {
    folder = await mkdtemp(join(tmpdir(), 'ei-word-preview-'))
    const source = join(folder, 'review.docx')
    const pdf = join(folder, 'review.pdf')
    await writeFile(source, bytes)
    const {stdout} = await execute('cscript.exe', ['//nologo', script, source, pdf], {
      timeout: 30_000,
      windowsHide: true,
    })
    const pages = stdout.trim()
    if (!/^[1-9]\d*$/.test(pages)) return {error: 'conversion'}
    return {pdf: await readFile(pdf), pages}
  } catch (error) {
    if (error.code === 2 || error.code === 'ENOENT') return {error: 'unavailable'}
    return {error: error.killed ? 'timeout' : 'conversion'}
  } finally {
    if (folder) await rm(folder, {recursive: true, force: true, maxRetries: 2})
      .catch(error => console.error('Word PDF cleanup:', error.code))
    converting = false
  }
}

export function wordPdfPlugin() {
  return {
    name: 'local-word-pdf',
    configurePreviewServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.url !== '/word-preview.pdf') return next()
        const origin = `http://${request.headers.host}`
        if (request.method !== 'POST' || request.headers.origin !== origin
          || request.headers['content-type'] !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
          response.writeHead(403).end()
          return
        }
        try {
          const chunks = []
          let size = 0
          for await (const chunk of request) {
            size += chunk.length
            if (size > maxWordPreviewBytes) {
              response.writeHead(413).end()
              return
            }
            chunks.push(chunk)
          }
          const {pdf, pages, error} = await renderWordPdf(Buffer.concat(chunks, size))
          if (error) {
            response.writeHead(error === 'busy' ? 409 : 500).end()
            return
          }
          response.writeHead(200, { 'Content-Type': 'application/pdf', 'X-Word-Pages': pages })
          response.end(pdf)
        } catch (error) {
          console.error('Word PDF export:', error.message)
          if (!response.headersSent) response.writeHead(500)
          response.end()
        }
      })
    },
  }
}
