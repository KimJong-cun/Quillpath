import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {codingSession} from '../desktop/coding.mjs'
import {tmpdir} from 'node:os'
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null,hmr:false}})
try{
  const {Subagents}=await vite.ssrLoadModule('/src/subagent.ts')
  const {agentWorkspace}=await vite.ssrLoadModule('/src/agentWorkspace.ts')
  for(const mode of ['confirmed','failure','running','timeout','late-start']){
    const events=[]
    const start=Promise.withResolvers(),stop=Promise.withResolvers()
    const access={workspace:{desktopId:'test'}}
    globalThis.window={eiagentDesktop:{workspace:{agent:()=>{},code:async(_,name)=>{
      if(name==='run_program'){
        if(mode==='late-start')await start.promise
        return {id:'proc',running:true}
      }
      assert.equal(name,'stop_program')
      events.push('stop requested')
      await stop.promise
      if(mode==='failure')throw Error('bridge failed')
      events.push('stop returned')
      return {id:'proc',running:mode==='running'}
    }}}}
    const pool=new Subagents(AbortSignal.timeout(3000),async(job,signal)=>{
      if(job.task!=='A'){events.push(job.task);return 'done'}
      const scope=agentWorkspace(job,()=>access,80)
      await scope.access().runCode('run_program',{},signal,()=>{})
      if(!signal.aborted)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
      return 'A'
    })
    const a=await pool.invoke('spawn_agent',{task:'A'})
    await new Promise(resolve=>setImmediate(resolve))
    await pool.invoke('spawn_agent',{task:'B'})
    const closing=pool.invoke('close_agent',{target:a.id})
    start.resolve()
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(events,['stop requested'])
    if(mode!=='timeout')stop.resolve()
    const result=await closing
    const [b]=await pool.collect()
    if(mode==='confirmed'||mode==='late-start'){
      assert.equal(result.status,'cancelled')
      assert.equal(b.status,'completed')
      assert.deepEqual(events,['stop requested','stop returned','B'])
    }else{
      assert.equal(result.status,'failed')
      assert.match(result.result,mode==='timeout'?/超时/:/停止/)
      assert.equal(b.status,'failed')
      await assert.rejects(pool.invoke('spawn_agent',{task:'C'}),/停止/)
      assert(!events.includes('B'))
    }
    await pool.close()
    console.log('PASS stop',mode)
  }
  const coding=codingSession()
  try{
    const root=tmpdir(),access={workspace:{desktopId:'test'}}
    const started=Promise.withResolvers()
    let id
    globalThis.window={eiagentDesktop:{workspace:{agent:()=>{},code:async(_,name,args)=>{
      if(name==='run_program')return coding.run(root,process.execPath,['-e','setInterval(()=>{},1000)'])
      assert.equal(name,'stop_program')
      return coding.stop(root,args.id)
    }}}}
    const pool=new Subagents(AbortSignal.timeout(15000),async(job,signal)=>{
      if(job.task==='B')return (await coding.status(root,id)).running?'overlap':'stopped'
      const scope=agentWorkspace(job,()=>access)
      const result=await scope.access().runCode('run_program',{},signal,()=>{})
      id=result.id
      started.resolve(result.running)
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
      return 'A'
    })
    const a=await pool.invoke('spawn_agent',{task:'A'})
    assert.equal(await started.promise,true)
    await pool.invoke('spawn_agent',{task:'B'})
    assert.equal((await pool.invoke('cancel_agent',{target:a.id})).status,'cancelled')
    assert.equal((await pool.collect())[0].result,'stopped')
    await pool.close()
    console.log('PASS real local child stopped before next task')
  }finally{await coding.close()}
}finally{await vite.close()}
