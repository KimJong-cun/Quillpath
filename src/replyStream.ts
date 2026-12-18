import type {RequestUsage} from './execution'
export type Progress=(stage:string,text?:string,reasoning?:string)=>void

export function reasoningText(value:{reasoning_content?:unknown,reasoning?:unknown}|undefined) {
  return [value?.reasoning_content,value?.reasoning].find(
    (candidate):candidate is string=>typeof candidate==='string'&&candidate.length>0)
}

type Call={id:string,type:'function',function:{name:string,arguments:string}}

async function readEvents(response:Response,progress:Progress){
  const calls=new Map<number,Call>()
  let usage:RequestUsage|undefined
  let finishReason:string|undefined
  if(!response.body)throw Error('供应商返回空响应')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer='',text='',finished=false
  const isFence=(start:number)=>/^ {0,3}(?:\x60{3}|~{3})/.test(text.slice(start,start+6))
  let lineStart=0,inCode=false

  function event(block:string){
    if(finished)return
    const data=block.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')
    if(!data)return
    if(data.trim()==='[DONE]'){finished=true;return}
    const packet=JSON.parse(data)
    if(packet.error)throw Error(packet.error.message||'生成失败')
    const choice=packet.choices?.[0],delta=choice?.delta
    if(packet.usage)usage=packet.usage
    if(choice?.finish_reason)finishReason=choice.finish_reason
    for(const fragment of delta?.tool_calls??[]){
      const index=fragment.index??0
      if(!Number.isSafeInteger(index)||index<0||fragment.type&&fragment.type!=='function')
        throw Error('工具调用格式无效')
      const call:Call=calls.get(index)??{id:'',type:'function',function:{name:'',arguments:''}}
      if(fragment.id){
        if(call.id&&call.id!==fragment.id)throw Error('工具调用编号冲突')
        call.id=fragment.id
      }
      call.function.name+=fragment.function?.name??''
      call.function.arguments+=fragment.function?.arguments??''
      calls.set(index,call)
    }
    if(delta?.reasoning_content||delta?.reasoning)progress('正在思考',undefined,reasoningText(delta))
    if(typeof delta?.content==='string'&&delta.content){
      const offset=text.length
      text+=delta.content
      // Inspect only the start of each line, including fences split across chunks.
      for(let i=delta.content.indexOf('\n');i>=0;i=delta.content.indexOf('\n',i+1)){
        if(isFence(lineStart))inCode=!inCode
        lineStart=offset+i+1
      }
      progress(inCode!==isFence(lineStart)?'正在编写代码':'正在撰写回复',text)
    }
    if(delta?.annotations?.some((a:{type:string})=>a.type==='url_citation'))progress('已收到网页来源')
  }
  try{
    while(!finished){
      const chunk=await reader.read()
      buffer+=chunk.value||''
      const blocks=buffer.split(/\r?\n\r?\n/)
      buffer=blocks.pop()||''
      blocks.forEach(event)
      if(chunk.done){event(buffer);break}
    }
  }finally{await reader.cancel().catch(()=>{})}
  if(!finished&&!finishReason)throw Error('回复传输中断')
  const tool_calls=[...calls].sort(([i],[j])=>i-j).map(([,call])=>call)
  if(tool_calls.length||finishReason==='tool_calls'){
    if(!tool_calls.length||(finishReason&&!['tool_calls','stop'].includes(finishReason))
      ||new Set(tool_calls.map(call=>call.id)).size!==tool_calls.length)throw Error('工具调用传输不完整')
    // Validate every fragment before releasing any call for execution.
    for(const call of tool_calls){
      if(!call.id||!call.function.name)throw Error('工具调用缺少名称或编号')
      try{
        const args=JSON.parse(call.function.arguments)
        if(!args||typeof args!=='object'||Array.isArray(args))throw Error()
      }catch{throw Error('工具调用参数不完整')}
    }
  }else if(!text.trim())throw Error('供应商未返回文字回复')
  return {choices:[{finish_reason:finishReason,message:{role:'assistant',content:text||null,
    ...(tool_calls.length?{tool_calls}:{})}}],usage}
}

export async function readChatCompletion(response:Response,progress:Progress=()=>{}){
  if(!response.headers.get('content-type')?.toLowerCase().includes('text/event-stream'))return response.json()
  // Publish the first text immediately, then coalesce fast tokens into UI updates.
  let last=-Infinity,stage='',text:string|undefined,thought='',started=false
  let timer:ReturnType<typeof setTimeout>|undefined
  function flush(){
    clearTimeout(timer)
    timer=undefined
    if(!stage)return
    progress(stage,text,thought||undefined)
    last=performance.now()
    stage='';text=undefined;thought=''
  }
  try{
    return await readEvents(response,(next,content,reasoning)=>{
      stage=next
      if(content!==undefined)text=content
      if(reasoning)thought+=reasoning
      const wait=50-(performance.now()-last)
      // Reasoning may have flushed just before the first visible content token.
      const firstText=!started&&content!==undefined
      if(firstText)started=true
      if(firstText||wait<=0)flush()
      else timer??=setTimeout(flush,wait)
    })
  }finally{flush()}
}

export async function readReplyStream(response:Response,progress:Progress,onUsage?:(value:RequestUsage)=>void){
  const result=await readEvents(response,progress)
  if(result.usage)onUsage?.(result.usage)
  const text=result.choices[0].message.content
  if(!text)throw Error('供应商未返回文字回复')
  return text
}
