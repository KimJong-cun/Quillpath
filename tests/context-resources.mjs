import {createServer} from 'vite'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null,hmr:false}})
const dir=await mkdtemp(join(tmpdir(),'ei-resources-'))
try{
  const {requestReply}=await server.ssrLoadModule('/src/Providers.tsx')
  const {Flow}=await server.ssrLoadModule('/src/flow.ts')
  globalThis.sessionStorage={getItem:()=> 'test'}
  const skill={name:'write',text:'---\ndescription: 写作规范\n---\nbody-marker'}
  const call=(name,args)=>Response.json({choices:[{message:{role:'assistant',tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]})
  const profile={id:'p',model:'m',base:'https://mock.invalid',skills:[skill]}
  const run=()=>requestReply(profile,[{role:'user',content:'go'}],AbortSignal.timeout(3000),()=>{},
    ()=>({allowed:['clock']}),async()=>true,()=>{},undefined,{onUsage:()=>{},flow:new Flow(),
    memory:{task:'t1',session:['旧数字 98.1234'],project:'项目',global:'偏好'}})
  let i=0
  globalThis.fetch=async(_,init)=>{
    const {messages,tools}=JSON.parse(init.body)
    const last=messages.at(-1).content
    switch(i++){
      case 0:
        assert.match(JSON.stringify(messages),/写作规范/)
        assert.doesNotMatch(JSON.stringify(messages),/body-marker|98.1234/)
        return call('load_skill',{name:'write'})
      case 1:assert.match(last,/body-marker/);return call('recall_history',{query:'旧数字'})
      case 2:assert.match(last,/98.1234/);return call('recall_history',{task:'t2',query:'旧数字'})
      case 3:assert.doesNotMatch(last,/98.1234/);return call('load_skill',{name:'disabled'})
      default:assert.match(last,/未启用/);return Response.json({choices:[{message:{content:'ok'}}]})
    }
  }
  assert.equal(await run(),'ok')
  const {Resources}=await server.ssrLoadModule('/src/resources.ts')
  const {resourceStore}=await import('../desktop/research.mjs')
  const store=resourceStore()
  const put=async input=>store(dir,'put',input)
  const get=async input=>store(dir,'get',input)
  const archive=new Resources({task:'t1',session:[],project:'P',global:'G'},'main',put,get)
  const original='字'.repeat(21000)+'精确值'
  const ref=JSON.parse(await archive.pack(original))
  assert(ref.preview.length<2000)
  assert.equal((await archive.read({ref:ref.ref,offset:21000,length:3})).text,'精确值')
  await assert.rejects(new Resources({task:'t2',session:[]},'main',put,get).read({ref:ref.ref}))
  await assert.rejects(new Resources({task:'t1',session:[]},'independent',put,get).read({ref:ref.ref}))
  assert.deepEqual(archive.records().map(r=>r.scope),['global','project','agent'])
  archive.remember([{role:'user',content:'a'.repeat(5000)+'核对 0.003'}])
  assert.match((await archive.invoke('recall_history',{query:'核对'})).text,/0\.003/)
  const scope={task:'t1',instance:'checks'}
  const invalid=await store(dir,'audit',{...scope,cells:['15'],claims:[{value:'99'}]})
  assert.equal(invalid.exit,1)
  assert.equal(invalid.passed,false)
  const valid=await store(dir,'audit',{...scope,cells:['15'],claims:[{value:'15'}]})
  assert.equal(valid.exit,0)
  assert.equal(valid.passed,true)
  console.log('PASS real ARIS evidence_check.py mismatch exit 1 and match exit 0')
  const {skillResource}=await import('../desktop/codex-import.mjs')
  const folder=join(dir,'write')
  await mkdir(join(folder,'references'),{recursive:true})
  await writeFile(join(folder,'SKILL.md'),skill.text)
  await writeFile(join(folder,'references','a.md'),'linked')
  assert.equal(await skillResource([dir],skill,'references/a.md'),'linked')
  await assert.rejects(skillResource([dir],skill,'../other.md'))
  await assert.rejects(skillResource([dir],skill,'references/missing.md'))
  const {workflow}=await server.ssrLoadModule('/src/paper.ts')
  assert.throws(()=>workflow('x',{x:['y'],y:['x']}),/循环/)
  assert.throws(()=>workflow('x',{x:['missing']}),/missing/)
  console.log('PASS skill index and resources, scope boundaries, history, large results, cycle/missing dependencies')
}finally{await server.close();await rm(dir,{recursive:true,force:true})}
