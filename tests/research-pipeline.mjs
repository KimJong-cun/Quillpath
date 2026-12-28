import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import JSZip from 'jszip'
import {createServer} from 'vite'
import {publicData} from '../desktop/public-data.mjs'
import {agentFiles} from '../desktop/agent-files.mjs'
const panel={source:'wdi_panel',start:2011,end:2012,series:[{indicator:'IT.NET.USER.ZS',lag:1},{indicator:'NY.GDP.PCAP.KD.ZG'}]}
const request=async url=>{
 if(url.pathname==='/v2/country')return Response.json([{pages:1},['CHN','USA','WLD'].map(id=>({id,region:{id:id==='WLD'?'NA':'EAS'}}))])
 if(!url.pathname.startsWith('/v2/en/'))throw Error('timeout')
 const k=url.pathname.split('/').pop(),zip=new JSZip()
 zip.file(`API_${k}_DS2_en_csv_v2_1.csv`, `"Last Updated Date","2026-12-16",\n"Country Name","Country Code","Indicator Name","Indicator Code","2010","2011","2012",\n"China","CHN","a, b","${k}","0","2","3",\n"US","USA","a","${k}","","2","3",\n"World","WLD","a","${k}","5","6","7",`)
 return new Response(await zip.generateAsync({type:'nodebuffer'}))
}
const r=await publicData(panel,request)
assert.equal(r.rows.length,2);assert.equal(r.rows[0]['IT.NET.USER.ZS'],0);assert.equal(r.rows[0]['NY.GDP.PCAP.KD.ZG'],2);assert.equal(r.quality.completeEconomies,1);assert.equal(r.quality.matched,3)
assert.equal((await publicData({source:'world_bank',country:'CHN',indicator:'IT.NET.USER.ZS',start:2010,end:2011},request)).rows[0].value,0)
await assert.rejects(publicData({...panel,series:[panel.series[0],panel.series[0]]},request))
if(process.env.WDI_DIR){
 const dir=process.env.WDI_DIR
 const real=await publicData({...panel,end:2023,series:[...panel.series,{indicator:'IT.NET.BBND.P2',lag:1}]},async u=>new Response(await readFile(join(dir,u.pathname==='/v2/country'?'countries.json':u.pathname.split('/').pop()+'.zip'))))
 assert.equal(real.quality.completeEconomies,142);assert.equal(real.rows.length,1846);assert.equal(real.rows.find(x=>x.country==='CHN')['IT.NET.USER.ZS'],34.3)
 console.log('PASS real WDI archive 142 × 13')
}
const v=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null,hmr:false}})
const root=await mkdtemp(join(tmpdir(),'qp-process-'))
try{
 const {searchWorks}=await v.ssrLoadModule('/src/research.ts')
 const hits=Array.from({length:18},(_,i)=>({DOI:'10.1234/'+i,title:['Paper '+i],published:{'date-parts':[[i?2024:2000]]}}))
 const found=await searchWorks('digital',AbortSignal.timeout(5000),async url=>Response.json({message:url.includes('?')?{items:hits}:hits[Number(decodeURIComponent(url).split('/').pop())]}),{references:15,recentYears:4})
 assert.equal(found.verified.length,15);assert.ok(found.verified.every(w=>w.year===2024))
 const {proposeWorkflow}=await v.ssrLoadModule('/src/researchGraph.ts')
 const g=proposeWorkflow([{id:'d',title:'方案',kind:'研究方案',action:{type:'experiment_design',goal:'设计'}},{id:'a',title:'样本',kind:'研究方案',action:{type:'data',goal:'公开数据'}}]);assert.deepEqual(g.nodes[0].depends,['a'])
 const files=agentFiles(),agent={run:randomUUID(),id:randomUUID(),task:'test'},dir=await files.directory(root,agent)
 await writeFile(join(dir,'out.csv'),'id,value\n1,2')
 const out=await files.capture(root,agent,'out.csv');assert.equal((await files.inspect(root,out.copy)).hash,out.hash)
 await assert.rejects(files.capture(root,agent,'missing.csv'));await assert.rejects(files.capture(root,agent,'../out.csv'))
 console.log('PASS recovery, DOI window, data-first graph and output manifest')
 const {agentWorkspace}=await v.ssrLoadModule('/src/agentWorkspace.ts')
 const {evidenceFor}=await v.ssrLoadModule('/src/researchEvidence.ts')
 const {codingSession}=await import('../desktop/coding.mjs')
 const session=codingSession(),signal=AbortSignal.timeout(10000)
 const state={...agent,role:'experiment',outputs:[]}
 const workspace={desktopId:'test',async readAgentCopy(copy){await files.inspect(root,copy);return new File([await readFile(join(root,copy))],copy)}}
 const access={workspace,allowed:['run_program','read_text','process_status']}
 globalThis.window={eiagentDesktop:{workspace:{agent:async(id,op,args)=>files[op](root,agent,args.path),code:async(id,name,args)=>name==='run_program'?session.run(dir,args.program,args.args):session.status(dir,args.id)}}}
 try{
   const job=agentWorkspace({signal,state,notify(){}},()=>access)
   const run=(name,args)=>job.access().runCode(name,args,signal,()=>{})
   let result=await run('run_program',{program:'python',args:['-c',`from pathlib import Path;Path('results.csv').write_text('x,y\\n1,2')`],output_files:['results.csv']})
   while(result.running)result=await run('process_status',{id:result.id})
   assert.equal(state.outputs.length,1)
   const evidence=await evidenceFor(workspace,state.outputs[0]);assert.equal(evidence.lines,2)
   const next={run:randomUUID(),id:randomUUID(),role:'experiment',task:'分析',outputs:[]}
   const nextDir=await files.directory(root,next)
   globalThis.window.eiagentDesktop.workspace.code=async(id,name,args)=>session.run(nextDir,args.program,args.args)
   globalThis.window.eiagentDesktop.workspace.agent=async(id,op,args)=>files[op](root,args.agent,args.copy)
   const worker=agentWorkspace({signal,state:next,notify(){}},()=>access)
   const use={program:'python',args:['-c',`from pathlib import Path;print(Path('inputs/results.csv').read_text())`],input_copies:[state.outputs[0].copy]}
   const read=await worker.access().runCode('run_program',use,signal,()=>{})
   assert.match(read.output,/1,2/)
   await assert.rejects(files.importCopy(root,next,'../results.csv'))
   await writeFile(join(dir,'results.csv'),'header,only')
   await assert.rejects(evidenceFor(workspace,state.outputs[0]),/冲突/)
   const invalid=await files.capture(root,agent,'results.csv')
   await assert.rejects(evidenceFor(workspace,invalid),/有效记录/)
   console.log('PASS Python outputs verified; stale and empty tables blocked')
 }finally{await session.close()}
}finally{await v.close();await rm(root,{recursive:true,force:true})}
if(process.env.WDI_DIR){
 const {renderWordPdf}=await import('../demos/file-diff/word-pdf.mjs')
 const rendered=await renderWordPdf(await readFile(join(process.env.WDI_DIR,'draft.docx')))
 assert.equal(Number(rendered.pages),8,rendered.error)
 console.log('PASS real Word render: 8 pages')
}
