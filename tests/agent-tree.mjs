import assert from 'node:assert/strict'
import {createServer} from 'vite'
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null,hmr:false}})
try{
 globalThis.sessionStorage={getItem:()=> 'mock'}
 const {requestReply}=await vite.ssrLoadModule('/src/Providers.tsx')
 const {Flow}=await vite.ssrLoadModule('/src/flow.ts')
 const flow=new Flow()
 const children=new Map()
 const access={mode:'询问我',allowed:['clock','calculate']}
 const reply=m=>Response.json({choices:[{message:{role:'assistant',...m}}],usage:{total_tokens:10}})
 const call=(name,args)=>reply({tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]})
 const spawn=task=>call('spawn_agent',{task,execution:'sync'})
 const plan=status=>call('update_plan',{plan:[{step:'核验',status}]})
 let root=0,child=0,approvals=0
 globalThis.fetch=async(_,init)=>{
   const {tools,messages}=JSON.parse(init.body)
   const names=tools.map(t=>t.function.name)
   const task=messages.find(m=>m.role==='user').content
   const last=messages.at(-1).content
   if(task==='root'){
     if(root++===0)return spawn('child')
     assert.equal(JSON.parse(last).result,'child done')
     return reply({content:'ok'})
   }
   assert(names.includes('calculate')&&names.includes('update_plan'))
   assert.equal(task,'child')
   assert(!names.includes('spawn_agent'))
   switch(child++){
     case 0:return plan('in_progress')
     case 1:return spawn('forbidden')
     case 2:assert.match(last,/层级/);return call('calculate',{a:1,b:2,operator:'+'})
     case 3:assert.match(last,/拒绝/);return reply({content:'too soon'})
     case 4:assert.match(last,/未完成/);return plan('completed')
     default:return reply({content:'child done'})
   }
 }
 const result=await requestReply({model:'x',id:'p',base:'https://mock.invalid'},[{role:'user',content:'root'}],
   AbortSignal.timeout(3000),()=>{},()=>access,async(name,args,current,signal,agent)=>{
     approvals++
     assert.equal(agent.task,'child')
     assert.equal(agent.parentId,undefined)
     return false
   },()=>{},undefined,{flow,onUsage:()=>{},limits:{concurrency:1},onAgent:a=>children.set(a.id,a)})
 assert.equal(result,'ok')
 assert.equal(approvals,1)
 assert.equal(children.size,1)
 assert.equal(flow.plan.length,0)
 const [first]=[...children.values()]
 assert.equal(first.plan[0].status,'completed')
 assert.equal(first.tools.at(-1).status,'rejected')
 assert.equal(first.tokens,60)
 assert.equal(first.status,'completed')
 const {Subagents,RunBudget}=await vite.ssrLoadModule('/src/subagent.ts')
 const budget=new RunBudget(AbortSignal.timeout(3000))
 try{
   const pool=new Subagents(budget.signal,async(job,signal)=>{
     if(job.task==='cancel')await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
     return 'ok'
   },undefined,{budget})
   const nested=new Subagents(budget.signal,async()=> 'ok',undefined,{budget})
   const handle=await pool.invoke('spawn_agent',{task:'cancel'})
   assert.equal((await pool.invoke('cancel_agent',{target:handle.id})).status,'cancelled')
   for(let i=0;i<7;i++)await nested.invoke('spawn_agent',{task:'run',execution:'sync'})
   await assert.rejects(pool.invoke('spawn_agent',{task:'overflow'}),/8/)
 }finally{budget.close()}
 const shared=new RunBudget(AbortSignal.timeout(3000))
 try{
   let release
   const cleanup=new Promise(resolve=>{release=resolve})
   const events=[]
   const runner=async(job,signal)=>{
     events.push(job.task)
     if(job.task==='stop'){
       await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
       await cleanup
       events.push('released')
     }
     if(job.task==='fail')throw Error('offline')
     return 'ok'
   }
   const a=new Subagents(shared.signal,runner,undefined,{budget:shared})
   const b=new Subagents(shared.signal,runner,undefined,{budget:shared})
   const handle=await a.invoke('spawn_agent',{task:'stop'})
   const stopping=a.invoke('cancel_agent',{target:handle.id})
   await b.invoke('spawn_agent',{task:'fail'})
   await b.invoke('spawn_agent',{task:'next'})
   try{assert.deepEqual(events,['stop'])}finally{release()}
   assert.equal((await stopping).status,'cancelled')
   assert.deepEqual((await b.collect()).map(j=>j.status),['failed','completed'])
   assert.deepEqual(events,['stop','released','fail','next'])
   console.log('PASS shared child slot held through cleanup and released on failure')
 }finally{shared.close()}
 for(const mode of ['revoke','switch']){
   let current={mode:'询问我',allowed:['calculate']}
   let invoked=0
   globalThis.fetch=async(_,init)=>{
     const last=JSON.parse(init.body).messages.at(-1)
     if(last.role==='user')return last.content==='root'?spawn('test'):call('calculate',{a:1,b:2,operator:'+'})
     if(last.tool_call_id&&last.content.startsWith('{')){
       const result=JSON.parse(last.content)
       assert.match(result.result,/变更|更改|切换/)
       return reply({content:'safe'})
     }
     return reply({content:last.content})
   }
   const output=await requestReply({model:'x',id:'p',base:'https://mock.invalid'},[{role:'user',content:'root'}],
     AbortSignal.timeout(2000),()=>{},()=>current,async()=>{
       invoked++
       current=mode==='switch'?{...current,workspace:{name:'other'}}:{mode:'只读',allowed:[]}
       return true
     },()=>{},undefined,{flow:new Flow(),onUsage:()=>{}})
   assert.equal(output,'safe')
   assert.equal(invoked,1)
 }
 let reads=0,actions=0
 const browser={mode:'全部同意',allowed:['browser_read','browser_action'],browser:{shared:true,run:async name=>{
   if(name==='browser_read')reads++
   else actions++
   return {elements:[]}
 }}}
 let step=0
 globalThis.fetch=async(_,init)=>{
   const {messages}=JSON.parse(init.body)
   const last=messages.at(-1)
   switch(step++){
     case 0:return call('browser_read',{})
     case 1:return spawn('read')
     case 2:return call('browser_read',{})
     case 3:return reply({content:'done'})
     case 4:return call('browser_action',{action:'scroll',pixels:10})
     default:assert.match(last.content,/目标已变化/);return reply({content:'ok'})
   }
 }
 const safe=await requestReply({model:'x',id:'p',base:'https://mock.invalid'},[{role:'user',content:'root'}],
   AbortSignal.timeout(3000),()=>{},()=>browser,async()=>true,()=>{},undefined,{flow:new Flow(),onUsage:()=>{}})
 assert.equal(safe,'ok')
 assert.equal(reads,2)
 assert.equal(actions,0)
 console.log('PASS stale browser target rejected')
 console.log('PASS cancel, tree-wide cap, revocation and workspace changes')
 console.log('PASS A06 A11 A12 A13 A16 independent flow, approval owner, depth cap, no nesting')
}finally{await vite.close()}
