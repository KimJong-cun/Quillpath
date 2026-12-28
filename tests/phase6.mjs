import assert from 'node:assert/strict'
import {mkdtemp,rename,rm,cp,readFile,readdir,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'vite'
import {profile,configure} from '../desktop/project.mjs'
const root=await mkdtemp(join(tmpdir(),'ei6-'))
const v=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true}})
try {
  const a=join(root,'a'), b=join(root,'b')
  await mkdir(a)
  assert.equal(await profile(a),null)
  await assert.rejects(readFile(join(a,'.eiagent/workspace.json')))
  const options={name:'测试',mode:'ei',token:'secret'}
  const p=await configure(a,options)
  assert.deepEqual((await readdir(a)).sort(),['.eiagent','交付文档','参考资料'])
  await mkdir(join(a,'实验数据'))
  await writeFile(join(a,'实验数据/原始.csv'),'1')
  await configure(a,options)
  assert.equal(await readFile(join(a,'实验数据/原始.csv'),'utf8'),'1')
  assert.deepEqual((await readdir(a)).sort(),['.eiagent','交付文档','参考资料','实验数据'])
  assert(!JSON.stringify(p).includes('secret'))
  await rename(a,b)
  assert.equal((await profile(b)).id,p.id)
  await cp(b,a,{recursive:true})
  assert.notEqual((await configure(a,options,true)).id,p.id)
  assert.equal((await configure(b,{...options,mode:'general'})).id,p.id)
  const {proposeWorkflow,revise,executeGraph,restoreGraph,graphTool}=await v.ssrLoadModule('/src/researchGraph.ts')
  const batch=revise(['a','b','c','d','other'].map((id,i)=>({id,title:id,kind:i===4?'撰写与审稿':'研究方案',depends:i===0?['b']:[],action:{type:'analysis',goal:id}})))
  Object.assign(batch,{mode:'ei',status:'confirmed',group:'研究方案'})
  const order=[]
  await executeGraph(batch,async a=>{order.push(a.goal);return a.goal},async()=>{})
  assert.deepEqual(order,['b','a','c','d'])
  assert.equal(batch.status,'draft')
  assert.equal(batch.nodes[4].output,undefined)
  const partial=revise(batch.nodes)
  Object.assign(partial,{mode:'ei',status:'confirmed',group:'研究方案'})
  await assert.rejects(executeGraph(partial,async a=>{
    if(a.goal==='a')throw Error('模拟暂停')
    return a.goal
  },async()=>{}),/模拟暂停/)
  const restoredBatch=restoreGraph(partial,'ei')
  assert.equal(restoredBatch.group,'研究方案')
  restoredBatch.status='confirmed'
  const remaining=[]
  await executeGraph(restoredBatch,async a=>{remaining.push(a.goal);return a.goal},async()=>{})
  assert.deepEqual(remaining,['a','c','d'])
  const pendingPaper=revise(['A1','A2','A3'].map(id=>({id,title:id,kind:'研究方案',action:{type:'analysis',goal:id}})).concat([{
    id:'P1',title:'写作',kind:'撰写与审稿',depends:['A1','A2','A3'],action:{type:'paper',source:'材料说明',results:'@A1; @A2; @A3',goal:'撰写与审稿'}
  }]))
  pendingPaper.status='confirmed'
  const previewCalls=[]
  const draftRun=async(a,inputs)=>{previewCalls.push(a.type);return a.goal==='A3'?'上游方法':a.goal}
  await executeGraph(pendingPaper,draftRun,async()=>{})
  assert.equal(pendingPaper.status,'paused')
  assert.equal(pendingPaper.nodes[3].output,undefined)
  assert.match(pendingPaper.preview.text,/研究设计/)
  const back=restoreGraph({...pendingPaper,mode:'ei'},'ei')
  back.status='confirmed'
  await executeGraph(back,draftRun,async()=>{})
  assert.equal(previewCalls.length,4)
  const input=back.nodes[3].action
  Object.assign(input,{source:'设计.md',results:'实验数据/占位数据-省级面板/panel.csv'})
  back.status='confirmed'
  await executeGraph(back,draftRun,async()=>{})
  assert.equal(back.status,'paused')
  assert.equal(previewCalls.length,4)
  const names=mode=>graphTool(mode).function.parameters.properties.nodes.items.properties.kind.enum
  const stages=['研究方案','实验与图表','撰写与审稿','排版与交付']
  for(const mode of ['ei','journal'])assert.deepEqual(names(mode),stages)
  assert.throws(()=>revise([{kind:'研究问题',title:'旧分类',id:'x'}]))
  assert.throws(()=>revise([{kind:stages[0],title:'研究',id:'x',depends:['y']},{kind:stages[1],title:'实验',id:'y'}]),/后续阶段/)
  const fullPlan=stages.map((kind,i)=>({kind,id:'stage'+i,title:kind,action:{type:'analysis',goal:kind}}))
  const full=proposeWorkflow(fullPlan)
  assert.equal(full.nodes.filter(n=>n.action?.type==='review').length,4)
  assert.equal(proposeWorkflow(full.nodes).nodes.length,full.nodes.length)
  assert.equal(proposeWorkflow(fullPlan.slice(0,1)).nodes.length,1)
  assert(full.nodes.find(n=>n.id==='stage2').depends.includes(full.nodes.find(n=>n.kind===stages[1]&&n.action?.type==='review').id))
  const staged=revise(stages.map((kind,i)=>({kind,id:String(i),title:kind,action:{type:'analysis',goal:kind}})).reverse())
  Object.assign(staged,{status:'confirmed',mode:'ei'})
  const sequence=[]
  await assert.rejects(executeGraph(staged,async a=>{
    sequence.push(a.goal)
    if(a.goal===stages[1])throw Error('缺少实验结果')
    return a.goal
  },async()=>{}),/缺少实验/)
  assert.deepEqual(sequence,stages.slice(0,2))
  const recovered=restoreGraph(staged,'ei')
  assert.match(recovered.issue,/缺少实验/)
  recovered.status='confirmed'
  await executeGraph(recovered,async a=>{sequence.push(a.goal);return a.goal},async()=>{})
  assert.deepEqual(sequence.slice(2),stages.slice(1))
  assert.equal(recovered.status,'awaiting')
  assert.equal(recovered.records.length,5)
  const items=['a','b','c'].map((id,i)=>({id,title:id,kind:'实验与图表',depends:i===1?['a']:[],action:{type:'experiment',seed:i}}))
  assert.throws(()=>revise([{...items[0],depends:['b']},items[1]]))
  const g=revise(items)
  const calls=[]
  const run=async a=>{calls.push(a.seed);return 'ok'}
  await assert.rejects(executeGraph(g,run,async()=>{}))
  g.status='confirmed'
  await executeGraph(g,run,async()=>{})
  const next=revise([{...items[0],title:'修改'},...items.slice(1)],g)
  assert.deepEqual(next.nodes.map(n=>n.output),[undefined,undefined,'ok'])
  next.status='confirmed'
  await executeGraph(next,run,async()=>{})
  assert.deepEqual(calls,[0,1,2,0,1])
  const interrupted=revise(items)
  interrupted.status='confirmed'
  interrupted.mode='ei'
  let checkpoint
  await assert.rejects(executeGraph(interrupted,async a=>{
    if(a.seed===1)throw Error('断电')
    return 'done'
  },async g=>{checkpoint=structuredClone(g)}))
  const resumed=restoreGraph(checkpoint,'ei')
  assert.equal(resumed.status,'paused')
  assert.equal(restoreGraph(checkpoint,'journal').nodes[0].output,undefined)
  resumed.status='confirmed'
  const token=checkpoint.nodes[1].token
  assert(token)
  await executeGraph(resumed,async(a,context,id)=>{
    if(a.seed===1)assert.equal(id,token)
    assert.notEqual(a.seed,0)
    return 'done'
  },async()=>{})
  const {runExperiment}=await import('../desktop/experiment.mjs')
  const repeat=()=>runExperiment(a,{seed:1,token},()=>{})
  assert.deepEqual(await repeat(),await repeat())
  const combined=revise([items[0],{id:'paper',title:'写作',kind:'撰写与审稿',depends:['a'],action:{type:'paper',results:'@a',source:'材料.md',goal:'总结'}}])
  combined.status='confirmed'
  await executeGraph(combined,async(action,inputs,token)=>{
    if(action.type==='experiment')return '合成数据'
    assert.match(action.results,/^研究记录\/CPU-[a-f0-9-]+\/results.csv$/)
    return '已复核'
  },async()=>{})
  console.log('phase6 identity, cancellation, DAG, confirmation, incremental replay passed')
} finally {await v.close();await rm(root,{recursive:true,force:true})}
