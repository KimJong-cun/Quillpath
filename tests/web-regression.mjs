import assert from 'node:assert/strict'
import {createServer} from 'vite'
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null,hmr:false}})
try{
  const {requiresToolApproval}=await vite.ssrLoadModule('/src/toolAccess.ts')
  for(const name of ['browser_share','browser_action'])assert.equal(requiresToolApproval(name,{action:'click'},'全部同意'),false)
  const {Flow}=await vite.ssrLoadModule('/src/flow.ts')
  const {requestReply}=await vite.ssrLoadModule('/src/Providers.tsx')
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const call=(name,args)=>({tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]})
  const plan=status=>call('update_plan',{plan:[{step:'检索',status}]})
  const query=call('provider_search',{query:'MDN fetch'})
  const run=async sequence=>{
    const flow=new Flow(),updates=[],access={mode:'全部同意',allowed:['provider_search']}
    globalThis.fetch=async(_,init)=>{
      const body=JSON.parse(init.body)
      if(body.method==='tools/call'){
        searches++
        assert.equal(init.headers.Authorization,undefined)
        assert.deepEqual(body.params.arguments,{query:'MDN fetch',numResults:5})
        return new Response('event: message\ndata: '+JSON.stringify({id:1,result:{content:[{type:'text',text:'URL: https://developer.mozilla.org/'}]}})+'\n\n')
      }
      assert.equal(body.stream,true)
      const message=sequence.shift()
      assert(message)
      return Response.json({choices:[{message}]})
    }
    const result=await requestReply({id:'test',base:'https://mock.invalid',model:'test'},[],AbortSignal.timeout(3000),
      (_,text)=>{if(text)updates.push(text)},()=>access,async()=>false,()=>{},undefined,{flow,onUsage:()=>{}})
    return {result,updates}
  }
  let searches=0

  const done=await run([plan('in_progress'),{content:'检查中'},query,{content:'核实中'},plan('completed'),{content:'已完成'}])
  assert.equal(searches,1)
  assert.equal(done.result,'已完成')
  const blocked=await run([plan('in_progress'),{content:'待确认'},{content:'缺少资料'}])
  assert.match(blocked.result,/缺少资料/)
  assert.match(blocked.result,/未完成.*检索/)
  console.log('PASS automatic sharing, search routing, plan progress and bounded partial delivery')
}finally{await vite.close()}
