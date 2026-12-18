import assert from 'node:assert/strict'
import {Flow} from '../src/flow.ts'
import {guidance} from '../src/flow.ts'
assert.match(guidance,/子 Agent 调度/)
assert.match(guidance,/spawn_agent/)
assert.match(guidance,/wait_agent/)
assert.match(guidance,/主 Agent 对最终结果负责/)
const controller=new AbortController()
const flow=new Flow()
assert.equal(flow.open,false)
const step=status=>({step:'检查',status})
assert.throws(()=>flow.update({plan:[step('in_progress'),step('in_progress')]}))
flow.update({plan:[step('pending')]})
assert.equal(flow.open,true)
flow.update({plan:[step('completed')]})
assert.equal(flow.open,false)
flow.ask({questions:[{title:'语言？'}]})
const id=flow.request.id
const wait=flow.wait(controller.signal)
assert.equal(flow.answer(id,['中文']),true)
await wait
assert.equal(flow.answer(id,['英文']),false)
assert.match(flow.take(),/中文/)
assert.equal(flow.take(),undefined)
flow.ask({questions:[{title:'版本？'}]})
const cancel=flow.wait(controller.signal)
controller.abort()
await assert.rejects(cancel)
console.log('PASS direct plan validation completion wake dedup cancel')
