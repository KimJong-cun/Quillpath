import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const script = fileURLToPath(new URL('./word-pdf.vbs', import.meta.url))
const maxBytes = 10 * 1024 * 1024

export function wordPdfPlugin() {
  let converting = false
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
        if (converting) {
          response.writeHead(409).end()
          return
        }
        converting = true
        let folder
        try {
          const chunks = []
          let size = 0
          for await (const chunk of request) {
            size += chunk.length
            if (size > maxBytes) {
              response.writeHead(413).end()
              return
            }
            chunks.push(chunk)
          }
          folder = await mkdtemp(join(tmpdir(), 'ei-word-preview-'))
          const source = join(folder, 'review.docx')
          const pdf = join(folder, 'review.pdf')
          await writeFile(source, Buffer.concat(chunks, size))
          const { stdout } = await execute('cscript.exe', ['//nologo', script, source, pdf], {
            timeout: 30_000,
            windowsHide: true,
          })
          const pages = stdout.trim()
          if (!/^[1-9]\d*$/.test(pages)) throw new Error('Word did not report a page count.')
          response.writeHead(200, { 'Content-Type': 'application/pdf', 'X-Word-Pages': pages })
          response.end(await readFile(pdf))
        } catch (error) {
          console.error('Word PDF export:', error.message)
          if (!response.headersSent) response.writeHead(500)
          response.end()
        } finally {
          try {
            if (folder) await rm(folder, { recursive: true, force: true })
          } finally {
            converting = false
          }
        }
      })
    },
  }
}
