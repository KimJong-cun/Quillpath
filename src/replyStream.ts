import type {RequestUsage} from './execution'
export type Progress=(stage:string,text?:string,reasoning?:string)=>void

export function reasoningText(value:{reasoning_content?:unknown,reasoning?:unknown}|undefined) {
  return [value?.reasoning_content,value?.reasoning].find(
    (candidate):candidate is string=>typeof candidate==='string'&&candidate.length>0)
}

export async function readReplyStream(response:Response,progress:Progress,onUsage?:(value:RequestUsage)=>void){
  if(!response.body)throw Error('供应商返回空响应')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer='',text='',finished=false
  let receivedFinish=false
  function event(block:string){
    const data=block.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')
    if(!data)return
    if(data.trim()==='[DONE]'){finished=true;return}
    const packet=JSON.parse(data)
    if(packet.error)throw Error(packet.error.message||'生成失败')
    const choice=packet.choices?.[0],delta=choice?.delta
    if(packet.usage)onUsage?.(packet.usage)
    if(choice?.finish_reason){
      receivedFinish=true
      if(!onUsage)finished=true
    }
    if(delta?.reasoning_content||delta?.reasoning)progress('正在思考',undefined,reasoningText(delta))
    if(typeof delta?.content==='string'&&delta.content){
      text+=delta.content
      const fences=text.match(/^ {0,3}(?:`{3,}|~{3,})/gm)
      progress((fences?.length||0)%2?'正在编写代码':'正在撰写回复',text)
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
  if(!finished&&!receivedFinish)throw Error('回复传输中断')
  if(!text.trim())throw Error('供应商未返回文字回复')
  return text
}
