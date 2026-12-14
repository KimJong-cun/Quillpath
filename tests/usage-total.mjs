import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=process.argv[2]||'src'
const load=name=>import(pathToFileURL(resolve(dir,name+'.ts')))
const {recordUsage}=await load('execution')
console.log('usage accumulator',typeof recordUsage)
assert.equal(typeof recordUsage,'function')
let attempt={tools:[],stage:'等待模型响应',status:'running',startedAt:1}
attempt=recordUsage(attempt,{prompt_tokens:100,completion_tokens:24,total_tokens:124})
assert.equal(attempt.usage.total,124)
attempt=recordUsage(attempt,{prompt_tokens:180,completion_tokens:36})
assert.deepEqual(attempt.usage,{total:340,input:280,output:60,missing:0})
attempt=recordUsage(attempt,undefined)
assert.equal(attempt.usage.missing,1)
attempt=recordUsage(attempt,{total_tokens:60})
assert.equal(attempt.usage.total,400)
assert.equal(attempt.usage.input,undefined)
const {readReplyStream}=await load('replyStream')
const sse=['{"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}','{"choices":[],"usage":{"total_tokens":42}}','[DONE]']
let usage
const response=new Response(new ReadableStream({start(c){for(const data of sse)c.enqueue(new TextEncoder().encode('data: '+data+'\n\n'));c.close()}}))
await readReplyStream(response,()=>{},value=>usage=value)
assert.equal(usage.total_tokens,42)
console.log('PASS 124 -> 340 -> partial 400; SSE 42')
