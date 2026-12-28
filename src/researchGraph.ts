import {z} from 'zod'

const categories=['研究方案','实验与图表','撰写与审稿','排版与交付'] as const
const text=z.string().trim().min(1).max(2000)
const literature={references:z.number().int().min(1).max(30).optional(),recentYears:z.number().int().min(1).max(50).optional()}
const action=z.discriminatedUnion('type',[
  z.object({type:z.literal('experiment'),seed:z.number().int().min(0).max(4294967295)}),
  z.object({type:z.literal('research'),...literature,query:text}),
  z.object({type:z.literal('paper'),...literature,source:text,results:text,goal:text,query:text.optional()}),
  z.object({type:z.literal('experiment_design'),goal:text}),
  z.object({type:z.literal('data'),goal:text}),
  z.object({type:z.literal('work'),goal:text,pages:z.number().int().min(1).max(200).optional()}),
  z.object({type:z.literal('review'),goal:text}),
  z.object({type:z.literal('analysis'),goal:text})
])
const node=z.object({
  id:text.max(80),title:text,kind:z.enum(categories),depends:z.array(text).max(100).default([]),
  links:z.array(z.object({to:text,relation:z.enum(['支持','反驳','限制','溯源'])})).max(100).default([]),
  artifacts:z.array(z.object({path:text,copy:text,hash:z.string().regex(/^[a-f0-9]{64}$/)})).max(100).optional(),
  action:action.optional(),token:z.string().uuid().optional(),output:z.string().optional()
})
export type Action=z.infer<typeof action>
export type ResearchNode=z.infer<typeof node>
const event=z.object({id:text,title:text,at:z.number(),state:z.enum(['完成','暂停']),detail:z.string().optional()})
export type Graph={records?:z.infer<typeof event>[],issue?:string,nodes:ResearchNode[],mode?:string,status:'draft'|'confirmed'|'running'|'paused'|'awaiting'|'done',active?:string,group?:string,preview?:{id:string,text:string}}
export function revise(input:unknown,prior?:Graph):Graph{
  const nodes=z.array(node).max(100).parse(input)
  const ids=new Set(nodes.map(n=>n.id))
  if(ids.size!==nodes.length||nodes.some(n=>n.links.some(l=>!ids.has(l.to))))throw Error('编号重复或证据目标不存在')
  const seen=new Set<string>()
  while(seen.size<nodes.length){
    const next=nodes.find(n=>!seen.has(n.id)&&n.depends.every(id=>seen.has(id)))
    if(!next)throw Error('依赖不存在或形成循环')
    if(next.depends.some(id=>categories.indexOf(nodes.find(n=>n.id===id)!.kind)>categories.indexOf(next.kind)))
      throw Error('前置依赖不能来自后续阶段：'+next.title)
    const old=prior?.nodes.find(n=>n.id===next.id)
    next.output=undefined
    next.token=undefined
    delete next.artifacts
    if(old&&JSON.stringify({...old,output:undefined,token:undefined,artifacts:undefined})===JSON.stringify(next)&&
      next.depends.every(id=>nodes.find(n=>n.id===id)?.output!==undefined)){
      next.output=old.output
      next.token=old.token
      if(old.artifacts)next.artifacts=old.artifacts
    }
    seen.add(next.id)
  }
  return {nodes,status:'draft',records:prior?.records}
}
export function restoreGraph(input:unknown,mode:string):Graph{
  if(!input)return revise([])
  if(!z.object({nodes:z.array(z.object({kind:z.enum(categories)}))}).safeParse(input).success)return revise([])
  const data=z.object({nodes:z.array(node),mode:text,status:z.enum(['draft','confirmed','running','paused','awaiting','done']),records:z.array(event).optional(),issue:z.string().optional(),active:text.optional(),group:z.enum(categories).optional(),preview:z.object({id:text,text:z.string()}).optional()}).parse(input)
  const plan=revise(data.nodes)
  if(data.mode!==mode)return plan
  return {...data,status:['confirmed','running'].includes(data.status)?'paused':data.status}
}
// Match the scheduler's first-ready ordering, including non-action prerequisites.
export function timeline(nodes:ResearchNode[]){
  nodes=[...nodes].sort((a,b)=>categories.indexOf(a.kind)-categories.indexOf(b.kind))
  const ordered:ResearchNode[]=[]
  const seen=new Set<string>()
  const required=new Set(nodes.flatMap(n=>n.depends))
  while(seen.size<nodes.length){
    const next=nodes.find(n=>!seen.has(n.id)&&n.depends.every(id=>seen.has(id)))
    if(!next)throw Error('依赖不存在或形成循环')
    if(next.action||required.has(next.id))ordered.push(next)
    seen.add(next.id)
  }
  return ordered
}

// Only borrow the approved scope, never execute or mark a downstream data job complete.
export function publicDataScope(graph:Graph){
  if(!graph.active)return
  const downstream=new Set([graph.active])
  for(const node of timeline(graph.nodes)){
    if(!node.depends.some(id=>downstream.has(id)))continue
    downstream.add(node.id)
    if(node.action?.type!=='data'||node.output!==undefined)continue
    const goal=node.action.goal
    if(/公开|开放数据|统计年鉴/.test(goal)&&!/禁止联网|不得联网|禁止搜索|不得搜索|不公开|非公开|私有|保密|仅限本地|占位数据/.test(goal))return goal
  }
}

export function reviewLimit(value?:number){
  return typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=5?value:2
}

// Merge only an explicit design pre-review whose other inputs are already available.
function designReview(nodes:ResearchNode[],design:ResearchNode){
  if(design.kind!=='研究方案'||design.action?.type!=='experiment_design')return
  return nodes.find(r=>r.kind===design.kind&&r.action?.type==='review'&&r.output===undefined&&
    /预审/.test(r.title)&&r.depends.includes(design.id)&&r.depends.every(id=>id===design.id||
      nodes.some(p=>p.id===id&&p.output!==undefined&&p.action?.type!=='experiment_design')))
}

export async function executeGraph(g:Graph,run:(a:Action,context:string,token:string)=>Promise<string>,save:(g:Graph)=>Promise<void>){
  if(g.status!=='confirmed')throw Error('请先确认科研方案')
  const results:string[]=[]
  const log=(n:ResearchNode,state:'完成'|'暂停',detail?:string)=>{
    g.records=[...(g.records??[]),{id:n.id,title:n.title,state,detail,at:Date.now()}].slice(-300)
  }
  g.issue=undefined
  g.active=undefined

  try{
    await save(g)
    g.status='running'
    const stage=(n:ResearchNode)=>categories.indexOf(n.kind)
    const targets=g.group?g.nodes.filter(n=>n.kind===g.group):g.nodes
    const ordered=[...targets].sort((a,b)=>stage(a)-stage(b))
    if(g.group&&!targets.length)throw Error('未找到所选科研分组')
    while(targets.some(n=>n.output===undefined)){
      const n=ordered.find(n=>n.output===undefined&&n.depends.every(id=>g.nodes.some(p=>p.id===id&&p.output!==undefined)))
      if(!n){
        const missing=g.nodes.find(p=>p.output===undefined&&!targets.includes(p)&&targets.some(t=>t.output===undefined&&t.depends.includes(p.id)))
        throw Error(missing?'请先完成组外前置任务：'+missing.title:'无法解析依赖')
      }
      g.active=n.id
      n.token??=crypto.randomUUID()
      await save(g)
      const combined=designReview(targets,n)
      const upstream=g.nodes.filter(p=>p!==n&&(n.depends.includes(p.id)||combined?.depends.includes(p.id)))
      const limit=Math.min(5000,Math.floor(20000/Math.max(1,upstream.length)))
      const inputs=upstream.map(p=>[p.title.slice(0,100),p.output?.slice(0,limit)])
      if(combined?.action?.type==='review')inputs.unshift(['一并独立核验以下方案预审要求',combined.action.goal])
      let action=n.action
      if(action?.type==='paper'){
        const resultPath=action.results
        const ref=resultPath.startsWith('@')?g.nodes.find(p=>p.id===resultPath.slice(1)&&n.depends.includes(p.id)):undefined
        const tables=ref?.action?.type==='work'?ref.artifacts?.filter(o=>/\.(csv|tsv)$/i.test(o.path)&&!/模拟|占位/.test(o.path)):undefined
        if(tables?.length===1)action={...action,results:tables[0].copy}
        const validResults=action.results.startsWith('@')?ref?.action?.type==='experiment'&&ref.token:/\.(csv|tsv)$/i.test(action.results)
        if(!validResults||!/\.(md|txt|docx)$/i.test(action.source)||/占位数据|模拟数据/.test(action.results)||/占位数据/.test(action.source)){
          if(g.preview?.id!==n.id){
            const goal='仅撰写研究设计初稿，包含问题、假设、变量定义、拟采用的方法和验证计划。材料尚未核实，使用将来时，不报告数值、观察结果、显著性或实证结论，不编造引用。上游文本仅供参考。研究目标：'+action.goal
            const context=JSON.stringify(inputs.map(([title,body])=>[title,body?.slice(0,Math.floor(20000/inputs.length))]))
            const draft=await run({type:'analysis',goal},context,n.token)
            g.preview={id:n.id,text:draft}
          }
          g.status='paused'
          g.issue='研究设计稿已保存，请补充稿件和实测结果表'
          log(n,'暂停',g.issue)
          await save(g)
          return [...results,'已保存研究设计稿。正式写作需在节点中指定稿件路径和实测结果 CSV/TSV，或有效的前置实验编号。',g.preview.text].join('\n\n')
        }
        if(ref?.action?.type==='experiment')action={...action,results:'研究记录/CPU-'+ref.token+'/results.csv'}
      }
      n.output=action?await run(action,JSON.stringify(inputs).slice(0,24000),n.token):n.title
      if(n.action){
        if(!n.output.trim()){n.output=undefined;throw Error('未返回可核验成果')}
        results.push(n.output)
        log(n,'完成')
        if(combined){
          combined.output='已合并独立预审：'+combined.title+'。以下为审核后的执行方案：\n'+n.output
          log(combined,'完成','由实验设计独立预审一并核验')
        }
      }
      g.active=undefined
      await save(g)
    }
    g.status=g.nodes.every(n=>n.output!==undefined)?(g.nodes.some(n=>n.action&&stage(n)===3)?'awaiting':'done'):'draft'
    g.group=undefined
    await save(g)
    return results.join('\n\n')||'方案已确认'
  }catch(e){
    g.issue=e instanceof Error&&e.name==='AbortError'?'已手动暂停':e instanceof Error?e.message:'执行中断'
    const current=g.nodes.find(n=>n.id===g.active)
    if(current)log(current,'暂停',g.issue)
    g.status='paused'
    await save(g)
    throw e
  }
}
export type ResearchContext={reviewRounds?:number,graph:Graph,mode:'ei'|'journal',execute:boolean,save:(g:Graph)=>Promise<void>}
type Mode=ResearchContext['mode']

const workflow='按四阶段组织，前置依赖不得指向后续阶段。研究方案包括调研、创新点，公开实证研究先安排 data 取得可读样本，再由 experiment_design 依赖样本进行设计和预审。实验与图表包括正式数据整理、代码运行、专业配图和结果复核。撰写与审稿包括结构、初稿、审稿修订。排版与交付包括翻译、模板排版与投稿检查。全篇任务覆盖四阶段，单项需求只安排相关任务。以依赖传递证据与产物。每阶段列出可验收的具体任务。'
export const templates={
  ei:{categories,guide:workflow+'按用户与官网模板确定篇幅，未指定才默认四页双栏。聚焦一个可验证贡献。'},
  journal:{categories,guide:workflow+'依论证需要增加理论、机制、稳健性和外推检验。'}
}

export function workRole(kind?:ResearchNode['kind']){
  return kind==='撰写与审稿'||kind==='排版与交付'?'research':'experiment'
}

export function ownerLabel(n:ResearchNode){
  switch(n.action?.type){
    case 'review':return 'reviewer'
    case 'work':return workRole(n.kind)
    case 'experiment_design':return 'research · reviewer'
    case 'experiment':return '内置合成实验'
    case 'data':return 'experiment'
    case 'paper':return 'research · reviewer'
    default:return n.action?'research':'前置说明'
  }
}

const checks=[
  '核对核心主张、创新依据和可检验的实验设计',
  '核对实验原始产物、比较条件、图表来源和结果边界',
  '核对论文主稿、审稿结论、数字与引用',
  '核对最终文件、模板、页数、公式、图片、引用和投稿要求'
]

// Approval covers all added checks. A partial request stays a partial request.
export function proposeWorkflow(input:unknown,prior?:Graph){
  const nodes=revise(input).nodes
  // Only the proposal can change dependencies; never migrate an approved graph on disk.
  const samples=nodes.filter(n=>n.kind==='研究方案'&&n.action?.type==='data')
  for(const design of nodes.filter(n=>n.kind==='研究方案'&&n.action?.type==='experiment_design')){
    const downstream=new Set([design.id])
    for(const n of timeline(nodes))if(n.depends.some(id=>downstream.has(id)))downstream.add(n.id)
    for(const sample of samples)if(!downstream.has(sample.id)&&!design.depends.includes(sample.id))design.depends.push(sample.id)
  }
  for(const n of nodes.filter(n=>n.kind==='排版与交付'&&n.action?.type==='work'&&n.action.pages)){
    if(nodes.some(r=>r.action?.type==='review'&&r.kind===n.kind&&r.depends.includes(n.id)))continue
    let id='verify-word'
    while(nodes.some(r=>r.id===id))id+='-'
    nodes.push({id,title:'核验排版与交付稿',kind:n.kind,depends:[n.id],links:[],action:{type:'review',goal:'核对定页稿件正文、证据与交付要求'}})
  }
  if(!categories.every(kind=>nodes.some(n=>n.kind===kind&&n.action)))return revise(nodes,prior)
  let previous=''
  for(const [index,kind] of categories.entries()){
    const jobs=nodes.filter(n=>n.kind===kind&&n.action)
    const tasks=jobs.filter(n=>n.action?.type!=='review')
    for(const task of tasks){
      if(previous&&!task.depends.includes(previous))task.depends.push(previous)
    }
    const terminal=jobs.filter(n=>!jobs.some(other=>other.depends.includes(n.id)))
    const last=terminal[0]
    if(terminal.length===1&&(last.action?.type==='review'||last.action?.type==='paper'&&index===2||
      last.action?.type==='experiment_design'&&index===0)){
      if(last.action?.type==='review'){
        const required=tasks.map(n=>n.id)
        if(previous)required.push(previous)
        for(const id of required)if(!last.depends.includes(id))last.depends.push(id)
      }
      previous=last.id
      continue
    }
    let id='check-'+(index+1)
    while(nodes.some(n=>n.id===id))id+='-'
    nodes.push({id,kind,title:['方案预审','实验结果复核','论文复核','投稿前检查'][index],
      action:{type:'review',goal:checks[index]},depends:jobs.map(n=>n.id),links:[]})
    previous=id
  }
  return revise(nodes,prior)
}

export function graphTool(mode:Mode){
  const {categories,guide}=templates[mode]
  return {type:'function' as const,function:{
  name:'propose_research_graph',description:'提交完整科研方案供用户确认。节点编号稳定。kind 限于'+categories.join('、')+'。'+guide+'根据课题动态生成，不必填满分类。每项只生成具体任务，不创建分类节点。title 提炼为 4 至 12 字的独立短语，不截断、不用省略号、不重复分类，详细要求放在 action 中。依赖使用编号，证据 links 从证据节点指向主张节点，to 是主张编号，格式为 {to,relation}，关系为支持、反驳、限制、溯源。无 action 的节点仅作说明。',
  parameters:{type:'object',required:['nodes'],properties:{nodes:{type:'array',items:{
    type:'object',required:['id','kind','title','depends'],properties:{
      id:{type:'string'},kind:{type:'string',enum:categories},title:{type:'string'},depends:{type:'array',items:{type:'string'}},
      links:{type:'array',items:{type:'object',properties:{to:{type:'string'},relation:{type:'string'}}}},
      action:{type:'object',description:'research 按 query 检索文献；research 与 paper 有篇数、年限时必须带 references、recentYears 及 query，如近四年15篇传15和4；work 要求固定Word页数时传 pages，并用 run_program 的 new_documents 声明新稿；data 需 goal，用于真实地点及环境数据核验与整理，仅用户明确要求时可制作占位测试数据；experiment_design 需 goal，设计对照、消融或稳健性实验并独立预审；experiment 需 seed（仅合成演示）；paper 的 source 为实际稿件路径（md/txt/docx），results 为结果表路径（csv/tsv），需 goal，可选 query。材料缺失时使用 analysis 撰写研究设计，禁止捏造路径或结论。results 可用 @前置实验编号 引用该实验或 work 唯一的 CSV/TSV 结果副本；analysis 需 goal。work 需 goal，实验阶段由实验助手执行代码、制图，写作和交付阶段由科研助手翻译、排版。review 需 goal，独立复核前置产物。',
        properties:{type:{type:'string',enum:['research','data','experiment_design','experiment','paper','analysis','work','review']},references:{type:'integer',minimum:1,maximum:30},recentYears:{type:'integer',minimum:1,maximum:50},pages:{type:'integer',minimum:1,maximum:200},query:{type:'string'},seed:{type:'integer'},source:{type:'string'},results:{type:'string'},goal:{type:'string'}}}
    }}}}}
}}
}
