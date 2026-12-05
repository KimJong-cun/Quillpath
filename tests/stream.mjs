import assert from 'node:assert/strict'
import {readReplyStream} from '../src/replyStream.ts'
const deltas=[{reasoning_content:'test'},{content:'~~~js\n'},{content:'1\n~~~'},{annotations:[{type:'url_citation'}]}]
const data=deltas.map(delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\r\n\r\n').join('')+'data: [DONE]\n\n'
const body=new ReadableStream({start(c){for(const byte of new TextEncoder().encode(data))c.enqueue(Uint8Array.of(byte));c.close()}})
const stages=[]
assert.equal(await readReplyStream(new Response(body),s=>stages.push(s)),'~~~js\n1\n~~~')
assert.deepEqual(stages,['正在思考','正在编写代码','正在撰写回复','已收到网页来源'])
await assert.rejects(readReplyStream(new Response('data: {}\n\n'),()=>{}),/中断/)
console.log('Stream states passed')
