import assert from 'node:assert/strict'
import {readReplyStream,readChatCompletion} from '../src/replyStream.ts'
const deltas=[{reasoning_content:'先检查'},{reasoning:'配置'},{content:'~~~js\n'},{content:'1\n~~~'},{annotations:[{type:'url_citation'}]}]
const data=deltas.map(delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\r\n\r\n').join('')+'data: [DONE]\n\n'
const body=new ReadableStream({start(c){for(const byte of new TextEncoder().encode(data))c.enqueue(Uint8Array.of(byte));c.close()}})
const stages=[]
const reasoning=[]
assert.equal(await readReplyStream(new Response(body),(stage,text,thought)=>{
  stages.push(stage)
  if(thought){
    assert.equal(text,undefined)
    reasoning.push(thought)
  }
}),'~~~js\n1\n~~~')
assert.deepEqual(reasoning,['先检查','配置'])
assert.deepEqual(stages,['正在思考','正在思考','正在编写代码','正在撰写回复','已收到网页来源'])
await assert.rejects(readReplyStream(new Response('data: {}\n\n'),()=>{}),/中断/)
console.log('Stream states passed')

const packets=values=>new Response(values.map(v=>'data: '+(typeof v==='string'?v:JSON.stringify(v))+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
const tool=(index,name,args,id)=>({index,id,function:{name,arguments:args}})
const start={choices:[{delta:{tool_calls:[tool(0,'cal','{"a":','one'),tool(1,'cl','{','two')]}}]}
const finish={choices:[{delta:{tool_calls:[tool(1,'ock','}'),tool(0,'culate','1}')]},finish_reason:'tool_calls'}]}
const payload=await readChatCompletion(packets([start,finish,{choices:[],usage:{total_tokens:7}},'[DONE]']))
assert.deepEqual(payload.choices[0].message.tool_calls.map(c=>c.function),[{name:'calculate',arguments:'{"a":1}'},{name:'clock',arguments:'{}'}])
assert.equal(payload.usage.total_tokens,7)
await assert.rejects(readChatCompletion(packets([start,'[DONE]'])),/工具/)
await assert.rejects(readChatCompletion(packets([start])),/中断/)
await assert.rejects(readChatCompletion(packets([{error:{message:'异常'}}])),/异常/)
console.log('PASS interleaved tool fragments, usage and interruption')

const published=[]
let push
const pending=new ReadableStream({start(controller){push=value=>controller.enqueue(new TextEncoder().encode('data: '+value+'\n\n'))}})
const reading=readChatCompletion(new Response(pending,{headers:{'Content-Type':'text/event-stream'}}),(_,text)=>{if(text)published.push(text)})
push(JSON.stringify({choices:[{delta:{reasoning_content:'thinking'}}]}))
push(JSON.stringify({choices:[{delta:{content:'first'}}]}))
await new Promise(resolve=>setImmediate(resolve))
assert.deepEqual(published,['first'])
push(JSON.stringify({choices:[{delta:{content:' second'}}]}))
push('[DONE]')
await reading
assert.equal(published.at(-1),'first second')
console.log('PASS first visible token after reasoning before stream completion')
