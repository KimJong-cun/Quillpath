import assert from 'node:assert/strict'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {codingSession} from '../desktop/coding.mjs'

const root = await mkdtemp(path.join(tmpdir(), 'eiagent-code-'))
const session = codingSession()
try {
  await session.write(root, 'src/example.py', 'print("hello")')
  assert.equal(await readFile(path.join(root,'src/example.py'),'utf8'), 'print("hello")')
  await assert.rejects(session.write(root, '../escape.py', ''))
  const run = await session.run(root, process.execPath, ['-e','console.log("ok")'])
  assert.equal(run.exitCode, 0)
  assert.match(run.output,/ok/)
  const pending = await session.run(root,process.execPath,['-e','setInterval(()=>{},1000)'])
  assert.equal(pending.running,true)
  await session.stop(root,pending.id)
  assert.equal((await session.status(root,pending.id)).running,false)
  console.log('Workspace code creation, execution, output and stop passed')
} finally {
  await session.close()
  await rm(root,{recursive:true,force:true})
}
