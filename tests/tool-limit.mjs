import {createServer} from 'vite'
import assert from 'node:assert/strict'
import {Flow} from '../src/flow.ts'
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'})
try{
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const {requestReply}=await vite.ssrLoadModule(process.env.PROVIDER_SOURCE||'/src/Providers.tsx')
  for(const [limit,count,expected] of [[undefined,16,true],[undefined,17,false],[32,17,true],[2,3,false],[1,1,true],[0,17,false],[1.5,16,true],[257,17,false]]){
    let sent=false,executed=0
    const calls=Array.from({length:count},(_,i)=>({id:String(i),type:'function',function:{name:'update_plan',arguments:JSON.stringify({plan:[{step:'检查',status:'completed'}]})}}))
    globalThis.fetch=async()=>{
      const message=sent?{content:'完成'}:{tool_calls:calls}
      sent=true
      return Response.json({choices:[{message}]})
    }
    try{
      await requestReply({id:'mock',base:'https://mock.invalid',model:'m',options:{m:{maxToolCalls:limit}}},[],AbortSignal.timeout(3000),()=>{},()=>({allowed:[]}),async()=>false,()=>{},undefined,{flow:new Flow(),refresh:()=>executed++,onUsage:()=>{}})
    }catch(error){if(!/工具调用/.test(error.message))throw error}
    console.log('limit',limit,'calls',count,'executed',executed)
    assert.equal(executed,expected?count:0)
  }
}finally{await vite.close()}
