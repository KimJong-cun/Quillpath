import assert from 'node:assert/strict'
import {access, mkdir, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOcrExtension} from '../desktop/ocr-extension.mjs'

const root = await mkdtemp(join(tmpdir(), 'eiagent-ocr-extension-test-'))
const states = []
let attempts = 0
const install = async (folder, report) => {
  attempts++
  if (attempts === 1) throw new Error('offline')
  report('models')
  await mkdir(join(folder, 'python'))
}

try {
  const extension = await createOcrExtension(root, install, state => states.push(state))
  assert.equal(extension.status, 'pending')
  const first = extension.start()
  assert.equal(extension.start(), first)
  await first
  assert.equal(extension.status, 'failed')
  await assert.rejects(access(extension.directory))
  await extension.start()
  assert.equal(extension.status, 'ready')
  assert.deepEqual(states, ['packages', 'failed', 'packages', 'models', 'ready'])
  await access(join(extension.directory, 'python'))

  const restored = await createOcrExtension(root, install)
  assert.equal(restored.status, 'ready')
  await restored.start()
  assert.equal(attempts, 2)
} finally {
  await rm(root, {recursive: true, force: true})
}
console.log('OCR extension failure, retry, concurrent requests and restart checks passed')
