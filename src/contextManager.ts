import {estimateTextTokens,summaryMessage,type ContextMessage} from './conversationContext'

function serialized(value:unknown){
  return JSON.stringify(value,(key,item)=>key==='image_url'?{url:'[图片]'}:item)
}

function cost(value:unknown){
  const content=(value as ContextMessage).content
  const images=Array.isArray(content)?content.filter(part=>part.type==='image_url').length:0
  return 4+estimateTextTokens(serialized(value))+images*1000
}

export async function compactHistory(history:unknown[],tools:unknown[],windowSize:number,
  summarize:(messages:ContextMessage[])=>Promise<string>){
  const sizes=history.map(cost)
  const total=sizes.reduce((sum,n)=>sum+n,0)+estimateTextTokens(JSON.stringify(tools))
  if(total<windowSize*0.85)return
  const role=(index:number)=>(history[index] as {role:string}).role
  let start=0
  while(start<history.length&&role(start)==='system')start++
  let end=history.length
  let kept=0
  while(end>start){
    let first=end-1
    // A model tool call and all its replies must stay on the same side of the cut.
    while(first>start&&role(first)==='tool')first--
    const size=sizes.slice(first,end).reduce((sum,n)=>sum+n,0)
    if(kept&&kept+size>windowSize*0.10)break
    kept+=size
    end=first
  }
  if(end<=start)return
  // Keep original multimodal input available when only a text summary can be produced.
  for(let i=start;i<end;i++){
    if(Array.isArray((history[i] as ContextMessage).content)){end=i;break}
  }
  if(end<=start)return
  // A tiny prefix cannot relieve pressure from a large recent tool call.
  const removable=sizes.slice(start,end).reduce((sum,n)=>sum+n,0)
  if(removable<64&&total-removable>=windowSize*0.85)return
  const source=history.slice(start,end).map((message):ContextMessage=>({
    role:'user',content:serialized(message),
  }))
  const text=await summarize(source)
  const summary=summaryMessage(text)
  if(!text.trim()||cost(summary)>=removable)
    throw Error('自动摘要未缩短上下文')
  history.splice(start,end-start,summary)
  return {text,through:end}
}
