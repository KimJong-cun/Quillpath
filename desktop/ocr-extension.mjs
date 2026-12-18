import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {access, cp, mkdir, mkdtemp, readFile, rename, rm} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const run = promisify(execFile)
const requirements = fileURLToPath(new URL('./pdf-to-word-requirements.txt', import.meta.url)).replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
export const ocrScript = fileURLToPath(new URL('./pdf-to-word.py', import.meta.url)).replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
const installTimeout = 20 * 60 * 1000

export function installOcrExtension(runtime) {
  const bundledPython = path.join(runtime, 'python')
  return async (folder, report, signal) => {
    const python = path.join(folder, 'python')
    await cp(bundledPython, python, {
      recursive: true,
      filter: source => path.relative(bundledPython, source) !== 'Lib',
    })
    signal.throwIfAborted()
    const options = {windowsHide: true, timeout: installTimeout, maxBuffer: 4 * 1024 * 1024, signal}
    await run(path.join(bundledPython, 'python.exe'), ['-I', '-B', '-m', 'pip', '--isolated',
      '--disable-pip-version-check', '--no-input', '--no-cache-dir', 'install', '--no-compile', '--only-binary=:all:',
      '--index-url', 'https://pypi.org/simple', '--timeout', '30', '--retries', '1',
      '--target', path.join(python, 'Lib', 'site-packages'), '-r', requirements], {
      ...options, env: {...process.env, PIP_CONFIG_FILE: 'NUL'},
    })
    report('models')
    const cache = path.join(folder, 'model-cache')
    const models = path.join(cache, 'official_models')
    const env = {...process.env, PADDLE_PDX_CACHE_HOME: cache, PADDLE_PDX_MODEL_SOURCE: 'bos',
      PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK: '1', EIAGENT_OCR_MODELS: ''}
    const args = ['-I', '-B', '-X', 'utf8', ocrScript, '--prepare']
    await run(path.join(python, 'python.exe'), args, {
      ...options, cwd: folder, env: {...env, PADDLE_PDX_CACHE_HOME: 'model-cache'},
    })
    await rename(models, path.join(folder, 'ocr-models'))
    await rm(cache, {recursive: true, force: true})
    await run(path.join(python, 'python.exe'), args, {
      ...options, cwd: path.join(folder, 'ocr-models'), env: {...env, EIAGENT_OCR_MODELS: '.'},
    })
    await rm(cache, {recursive: true, force: true})
  }
}

export async function createOcrExtension(root, install, notify = () => {}) {
  const version = createHash('sha256').update(await readFile(requirements)).digest('hex').slice(0, 16)
  const directory = path.join(root, 'ocr-v1-' + version)
  let status = await access(directory).then(() => 'ready', () => 'pending')
  let current
  const report = value => {
    status = value
    notify(value)
  }

  return {
    directory,
    get status() { return status },
    start() {
      if (current) return current.result
      if (status === 'ready') return Promise.resolve()
      const controller = new AbortController()
      const result = setup(controller.signal).finally(() => { current = undefined })
      current = {controller, result}
      return result
    },
    stop() {
      current?.controller.abort()
      return current?.result
    },
  }

  async function setup(signal) {
    let staging
    report('packages')
    try {
      await mkdir(root, {recursive: true})
      staging = await mkdtemp(path.join(root, 'ocr-install-'))
      await install(staging, report, signal)
      signal.throwIfAborted()
      await rename(staging, directory)
      report('ready')
    } catch (error) {
      if (!signal.aborted) console.error('OCR extension installation failed', error.stderr || error.message)
      report('failed')
    } finally {
      if (staging) await rm(staging, {recursive: true, force: true, maxRetries: 3})
        .catch(error => console.error('OCR extension cleanup failed', error.message))
    }
  }
}
