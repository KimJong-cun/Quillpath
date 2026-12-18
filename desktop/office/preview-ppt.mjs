import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const execute = promisify(execFile)
const script = fileURLToPath(new URL('./preview-ppt.vbs', import.meta.url)).replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
const maxInputBytes = 32 * 1024 * 1024
const maxPdfBytes = 64 * 1024 * 1024
const pending = new Map()
let queue = Promise.resolve()

async function exportPdf(bytes) {
  let directory
  try {
    directory = await mkdtemp(join(tmpdir(), 'ei-ppt-preview-'))
    const source = join(directory, 'slides.pptx')
    const output = join(directory, 'slides.pdf')
    await writeFile(source, bytes)
    await execute('cscript.exe', ['//nologo', script, source, output], {
      timeout: 30_000, windowsHide: true,
    })
    const {size} = await stat(output)
    if (size > maxPdfBytes) return {error: 'too-large'}
    if (!size) return {error: 'conversion'}
    return {pdf: new Uint8Array(await readFile(output))}
  } catch (error) {
    if (error.code === 2 || error.code === 'ENOENT') return {error: 'unavailable'}
    return {error: error.killed ? 'timeout' : 'conversion'}
  } finally {
    if (directory) await rm(directory, {recursive: true, force: true, maxRetries: 3})
      .catch(error => console.error('PowerPoint preview cleanup:', error.code))
  }
}

export async function renderPresentationPdf(bytes) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 4) return {error: 'conversion'}
  if (bytes.byteLength > maxInputBytes) return {error: 'too-large'}
  // PPTX is an Open XML ZIP package. Reject other formats before opening PowerPoint.
  if (new DataView(bytes).getUint32(0) !== 0x504b0304) return {error: 'conversion'}
  if (process.platform !== 'win32') return {error: 'unavailable'}
  const source = new Uint8Array(bytes)
  const digest = createHash('sha256').update(source).digest('hex')
  const existing = pending.get(digest)
  if (existing) return existing
  if (pending.size >= 4) return {error: 'busy'}

  // File watcher refreshes can request the same presentation while PowerPoint is still exporting it.
  const preview = queue.then(() => exportPdf(source)).finally(() => pending.delete(digest))
  pending.set(digest, preview)
  queue = preview.then(() => {}, () => {})
  return preview
}
