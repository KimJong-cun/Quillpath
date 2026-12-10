import {execFile} from 'node:child_process'
import {copyFile, mkdtemp, rename, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {ocrScript} from './ocr-extension.mjs'

const run = promisify(execFile)
const localPython = fileURLToPath(new URL('../.venv-ocr/Scripts/python.exe', import.meta.url))

export function validatePdf(bytes) {
  if (!(bytes instanceof ArrayBuffer)) return 'invalid'
  if (bytes.byteLength > 50 * 1024 * 1024) return 'too-large'
  if (!Buffer.from(bytes).subarray(0, 1024).includes('%PDF-')) return 'invalid'
}

export function modelProgress(report) {
  let model
  return line => {
    const downloading = /^Downloading (.+?) \.\.\.$/.exec(line)
    if (downloading) {
      model = downloading[1]
      report({stage: 'download', model})
    } else if (/^(Extracting |Creating model:)/.test(line)) {
      if (model) report({stage: 'prepare'})
      model = undefined
    } else if (model) {
      const progress = /^\[[ =]+\] (\d+(?:\.\d+)?)%$/.exec(line)
      if (progress) report({stage: 'download', model, percent: Math.min(100, Number(progress[1]))})
    }
  }
}

export function registerPdfToWord(ipcMain, win, dialog, checkSender, ocr) {
  let current
  win.on('close', event => {
    if (!current) return
    event.preventDefault()
    if (current.controller.signal.aborted) return
    current.controller.abort()
    void current.result.then(() => {
      if (!win.isDestroyed()) win.close()
    })
  })
  ipcMain.handle('pdf:convert-word', async (event, bytes, name, requestId) => {
    checkSender(event)
    const invalid = validatePdf(bytes)
    if (invalid) return {error: invalid}
    if (ocr && ocr.status !== 'ready') return {error: 'install'}
    const inputBytes = Buffer.from(bytes)
    if (current) {
      if (current.name !== name || !current.bytes.equals(inputBytes)) return {error: 'busy'}
      current.requests.add(requestId)
      if (current.progress) win.webContents.send('pdf:word-progress', requestId, current.progress)
      return current.result
    }
    const controller = new AbortController()
    const report = progress => {
      if (win.isDestroyed() || controller.signal.aborted) return
      current.progress = progress
      for (const id of current.requests) win.webContents.send('pdf:word-progress', id, progress)
    }
    const result = convert(inputBytes, name, controller.signal, report).finally(() => { current = undefined })
    current = {name, bytes: inputBytes, result, controller, requests: new Set([requestId])}
    return result
  })

  async function convert(bytes, name, signal, report) {
    let directory
    let saveDirectory
    try {
      directory = await mkdtemp(path.join(tmpdir(), 'eiagent-ocr-'))
      const input = path.join(directory, 'source.pdf')
      const output = path.join(directory, 'converted.docx')
      await writeFile(input, bytes)
      if (signal.aborted) return {canceled: true}
      const bundled = ocr?.directory
      const python = process.env.EIAGENT_OCR_PYTHON || (bundled ? path.join(bundled, 'python', 'python.exe') : localPython)
      const modelDirectory = bundled ? path.join(bundled, 'ocr-models') : undefined
      try {
        const processResult = run(python, ['-I', '-B', '-X', 'utf8', ocrScript, input, output], {
          windowsHide: true, timeout: 30 * 60 * 1000, maxBuffer: 4 * 1024 * 1024,
          cwd: modelDirectory,
          signal,
          env: {...process.env, PADDLE_PDX_MODEL_SOURCE: process.env.PADDLE_PDX_MODEL_SOURCE || 'bos', ...(bundled ? {
            // Paddle's native model loader cannot open absolute Windows paths containing Chinese characters.
            EIAGENT_OCR_MODELS: '.',
            PADDLE_PDX_CACHE_HOME: path.join(bundled, 'model-cache'),
            PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK: '1',
          } : {})},
        })
        createInterface({input: processResult.child.stderr}).on('line', modelProgress(report))
        createInterface({input: processResult.child.stdout}).on('line', line => {
          const page = /^EIAGENT_PAGE (\d+) (\d+)$/.exec(line)
          if (page) report({stage: 'recognize', completed: Number(page[1]), total: Number(page[2])})
        })
        await processResult
      } catch (error) {
        if (signal.aborted) return {canceled: true}
        if (error.code === 'ENOENT' || error.code === 3) return {error: 'setup'}
        if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return {error: 'conversion'}
        if (error.killed) return {error: 'timeout'}
        console.error('PDF OCR failed', error.stderr || error.message)
        return {error: 'conversion'}
      }
      if (!(await stat(output)).size) return {error: 'conversion'}
      if (signal.aborted) return {canceled: true}
      report({stage: 'save'})
      const stem = (typeof name === 'string' ? name : '').replace(/\.pdf$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120).trim()
      const {canceled, filePath} = await dialog.showSaveDialog(win, {
        title: '保存为 Word 文档',
        defaultPath: `${stem || '转换结果'}.docx`,
        filters: [{name: 'Word 文档', extensions: ['docx']}],
      })
      if (canceled || !filePath || signal.aborted) return {canceled: true}
      if (!/\.docx$/i.test(filePath)) return {error: 'save'}
      try {
        saveDirectory = await mkdtemp(path.join(path.dirname(filePath), '.eiagent-ocr-'))
        const pending = path.join(saveDirectory, 'converted.docx')
        await copyFile(output, pending)
        await rename(pending, filePath)
      } catch {
        return {error: 'save'}
      }
      return {saved: true}
    } catch (error) {
      console.error('PDF to Word failed', error.message)
      return {error: 'conversion'}
    } finally {
      await Promise.all([directory, saveDirectory].filter(Boolean).map(folder =>
        rm(folder, {recursive: true, force: true})
          .catch(error => console.error('OCR cleanup failed', error.message))))
    }
  }
}
