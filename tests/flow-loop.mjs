import {createServer} from 'vite'
import assert from 'node:assert/strict'
import {Flow} from '../src/flow.ts'
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'})
try{
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const {requestReply}=await vite.ssrLoadModule('/src/Providers.tsx')
  const flow=new Flow()
  const plan=status=>({plan:[{step:'分析',status}]})
  const call=(name,args)=>({id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}})
  const messages=[
    {tool_calls:[call('update_plan',plan('in_progress')),call('request_user_input_async',{questions:[{title:'语言？'}]})]},

    {content:'提前结束'},
    {tool_calls:[call('update_plan',plan('completed'))]},
    {content:'完成'}
  ]
  let n=0
  globalThis.fetch=async(_,init)=>{
    const {tools,messages:history}=JSON.parse(init.body)
    assert.ok(tools.some(t=>t.function.name==='update_plan'))
    if(n===1)assert.match(history.at(-1).content,/中文/)
    if(n===2)assert.match(history.at(-1).content,/计划尚未完成/)
    return Response.json({choices:[{message:messages[n++]}]})
  }
  const result=await requestReply({id:'test',base:'https://mock.invalid',model:'test'},[],AbortSignal.timeout(5000),
    stage=>{if(stage==='已暂停 · 等待必答问题')queueMicrotask(()=>flow.answer(flow.request.id,['中文']))},
    ()=>({allowed:[]}),async()=>false,()=>{},undefined,{flow,onUsage:()=>{}})
  assert.equal(result,'完成')
  assert.equal(n,4)
  console.log('PASS requestReply: plan -> wait -> answer -> premature stop -> complete')
  const optional=new Flow()
  const stages=[]
  const sequence=[
    {tool_calls:[call('request_user_input_async',{questions:[{title:'配色',required:false}]})]},
    {tool_calls:[call('update_plan',plan('completed'))]},
    {content:'等待选择'},
    {content:'选用蓝色'}
  ]
  let index=0
  globalThis.fetch=async(_,init)=>{
    if(index===2)assert.ok(optional.request&&!optional.open)
    if(index===3){
      assert.equal(optional.request,undefined)
      assert.match(JSON.parse(init.body).messages.at(-1).content,/"source":"AI"/)
    }
    return Response.json({choices:[{message:sequence[index++]}]})
  }
  const output=await requestReply({id:'test',base:'https://mock.invalid',model:'test'},[],AbortSignal.timeout(5000),
    stage=>stages.push(stage),()=>({allowed:[]}),async()=>false,()=>{},undefined,{flow:optional,onUsage:()=>{}})
  assert.equal(output,'选用蓝色')
  assert(!stages.some(stage=>stage.includes('暂停')))
  console.log('PASS optional: independent step -> automatic decision -> delivery')
}finally{await vite.close()}
