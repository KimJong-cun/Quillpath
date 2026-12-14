import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const {Flow}=await import(pathToFileURL(resolve(process.argv[2]||'src','flow.ts')))
const flow=new Flow()
const optional={title:'配色',required:false}
const required={title:'实验数据'}
flow.ask({questions:[optional]})
const old=flow.request.id
const timeout=AbortSignal.timeout(100)
const hold=setTimeout(()=>{},150)
try{await flow.wait(timeout); console.log('optional proceeds')}
catch{console.log('optional blocked');process.exitCode=1}
finally{clearTimeout(hold)}
if(!process.exitCode){
  assert(flow.delegate())
  assert.match(flow.take(),/AI/)
  assert(!flow.answer(old,['红']))
  flow.ask({questions:[required,optional]})
  assert(flow.blocked)
  assert(!flow.delegate())
  const id=flow.request.id
  assert(!flow.answer(id,['','蓝']))
  const waiting=flow.wait(AbortSignal.timeout(1000))
  assert(flow.answer(id,['样本一','']))
  await waiting
  const reply=flow.take()
  assert.match(reply,/样本一/)
  assert.match(reply,/AI/)
  assert(!flow.answer(id,['第二次','']))
  console.log('PASS required pause, mixed answer, auto-choice, stale rejection')
}
