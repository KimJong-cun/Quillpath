import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer} from 'vite'
const code=readFileSync((process.argv[2]||'src')+'/Providers.tsx','utf8')
const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',plugins:[{name:'fixture',enforce:'pre',transform(_,id){if(id.endsWith('/src/Providers.tsx'))return code}}]})
const timeout=AbortSignal.timeout
try{
 globalThis.sessionStorage={getItem:()=> 'mock'}
 const {requestReply}=await server.ssrLoadModule('/src/Providers.tsx')
 for(const [seconds,mode,expected] of [[undefined,'ok',1],[420,'recover',2],[30,'fail',2],[0,'ok',1],[60,'cancel',1],[60,'http',1],[60,'partial',1]]){
  let calls=0
  const times=[],ctrl=new AbortController()
  AbortSignal.timeout=ms=>{times.push(ms);return timeout(2000)}
  globalThis.fetch=async()=>{
    calls++
    if(mode==='cancel')ctrl.abort()
    if(mode==='http')return new Response(null,{status:401})
    if(mode==='partial')return {ok:true,headers:new Headers(),json:async()=>{throw new DOMException('timeout','TimeoutError')}}
    if(mode!=='ok'&&!(mode==='recover'&&calls===2))throw new DOMException('timeout','TimeoutError')
    return Response.json({choices:[{message:{content:'ok'}}]})
  }
  const run=requestReply({id:'test',base:'https://mock.invalid',model:'m',options:{m:{timeoutSeconds:seconds}}},[],ctrl.signal,()=>{},()=>({allowed:[]}),async()=>false,()=>{})
  if(['ok','recover'].includes(mode))assert.equal(await run,'ok')
  else await assert.rejects(run)
  console.log(mode,times,calls)
  assert.equal(calls,expected)
  assert.deepEqual(times,Array(expected).fill((seconds||300)*1000))
 }
}finally{AbortSignal.timeout=timeout;await server.close()}
