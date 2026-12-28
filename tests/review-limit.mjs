import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null}})
try{
  const {designExperiment}=await server.ssrLoadModule('/src/experimentDesign.ts')
  const {reviewLimit,revise,executeGraph}=await server.ssrLoadModule('/src/researchGraph.ts')
  assert.deepEqual([undefined,0,6,2.5,1,5].map(reviewLimit),[2,2,2,2,1,5])
  for(const limit of [1,2,5]){
    let calls=0
    const result=await designExperiment('ei','研究目标','数据依据',async(role,task,prompt)=>{
      if(role==='research'){
        if(calls)assert.match(prompt,/删除次要实验/)
        return '设计方案'
      }
      calls++
      return JSON.stringify({decision:'REVISE',reason:'删除次要实验',simplified:{accepted:true,minimumEvidence:true,plan:'仅保留主对照，结论限定为探索性关联'}})
    },undefined,limit)
    assert.equal(calls,limit)
    assert.match(result,/简化方案/);assert.match(result,/仅保留主对照/)
  }
  for(const [decision,minimumEvidence] of [['BLOCKED',true],['REVISE',false]]){
    await assert.rejects(designExperiment('ei','研究目标','',async role=>role==='reviewer'?JSON.stringify({decision,reason:'没有实测数据',simplified:{accepted:true,minimumEvidence,plan:'模拟替代'}}):'设计',undefined,1),/没有实测数据/)
  }
  let repairs=0
  const retry=await designExperiment('ei','可执行的观测研究','',async(role,task,prompt)=>{
    if(role==='research')return '设计与简化备选'
    return ++repairs===1?JSON.stringify({decision:'BLOCKED',reason:'还缺实际覆盖核查'}):JSON.stringify({decision:'PASS',reason:'已查到候选数据'})
  },{scope:'公开数字经济指标',previous:'上次未通过',search:async()=> '来源目录',probe:async()=> '已取得公开样例'},2)
  assert.equal(repairs,2)
  assert.match(retry,/第 2 轮/)
  const graph=revise([{id:'a',kind:'研究方案',title:'研究',action:{type:'analysis',goal:'分析'}},{id:'d',kind:'研究方案',title:'设计',depends:['a'],action:{type:'experiment_design',goal:'设计'}},{id:'r',kind:'研究方案',title:'独立预审',depends:['a','d'],action:{type:'review',goal:'核实样本容量'}}])
  graph.status='confirmed'
  const calls=[]
  await executeGraph(graph,async(a,inputs)=>{
    calls.push(a.type)
    if(a.type==='experiment_design')assert.match(inputs,/核实样本容量/)
    return '通过'
  },async()=>{})
  assert.deepEqual(calls,['analysis','experiment_design'])
  assert.match(graph.nodes[2].output,/合并/)
  console.log('PASS limits 1/2/5, conditional simplification, evidence gates and combined design review')
  const {requestReply}=await server.ssrLoadModule('/src/Providers.tsx')
  const {Flow}=await server.ssrLoadModule('/src/flow.ts')
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const runStage=async(limit,alwaysFail)=>{
    const g=revise([{id:'original',title:'分析',kind:'研究方案',action:{type:'analysis',goal:'估计方法'}},
      {id:'review',title:'审核',depends:['original'],kind:'研究方案',action:{type:'review',goal:'检查方法'}}])
    g.status='confirmed'
    let checks=0,attempts=0
    globalThis.fetch=async(_,init)=>{
      const input=JSON.parse(init.body).messages.at(-1).content
      const checking=input.includes('独立核对前置任务')
      if(checking&&checks++)assert.match(input,/修订后/)
      if(!checking&&attempts++)assert.match(input,/补充敏感性/)
      const content=checking?JSON.stringify({accepted:!alwaysFail&&checks>1,reason:'补充敏感性',repairId:'original'}):attempts>1?'修订后':'原始分析'
      return Response.json({choices:[{message:{content}}]})
    }
    const run=requestReply({id:'test',base:'https://mock.invalid',model:'test'},[],AbortSignal.timeout(3000),()=>{},()=>({allowed:['clock']}),async()=>false,()=>{},undefined,
      {flow:new Flow(),onUsage:()=>{},research:{mode:'ei',reviewRounds:limit,graph:g,execute:true,save:async()=>{}}})
    if(alwaysFail)await assert.rejects(run,/阶段复核未通过/)
    else await run
    assert.equal(checks,alwaysFail?limit:2)
    assert.equal(attempts,checks)
    assert.equal(g.status,alwaysFail?'paused':'done')
    if(!alwaysFail)assert.equal(g.nodes[0].output,'修订后')
  }
  await runStage(2,false);await runStage(1,true);await runStage(5,true)
  console.log('PASS stage repair reruns upstream action and obeys configured cap')
  const {agentWorkspace}=await server.ssrLoadModule('/src/agentWorkspace.ts')
  const root={workspace:{desktopId:'mock'},allowed:['run_program']}
  let exitCode=1
  globalThis.window={eiagentDesktop:{workspace:{agent(){},code:async()=>({running:false,id:'test',exitCode})}}}
  const signal=new AbortController().signal
  const worker=agentWorkspace({signal,state:{role:'default'},notify(){}},()=>root)
  await worker.access().runCode('run_program',{},signal,()=>{})
  assert.match(worker.complete(true),/退出码 1/)
  exitCode=0
  await worker.access().runCode('run_program',{},signal,()=>{})
  assert.equal(worker.complete(true),undefined)
  console.log('PASS failed program requires correction before completion')
}finally{await server.close()}
