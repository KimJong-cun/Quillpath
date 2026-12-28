import {useEffect, useState} from 'react'
import type {Message} from './desktopStorage'
import {reviewFailure,type ReviewIssue,attemptLabels,toolExecutionLabels,type ExecutionAttempt} from './execution'
import {executionLabels as labels} from './toolAccess'

const calendar = new Intl.DateTimeFormat('zh-CN', {dateStyle:'medium', timeStyle:'medium'})

const progressLabels = new Map([
  ['listing all files', '列出全部文件'],
  ['finding workspace directory', '查找工作区目录'],
  ['awaiting conference details', '等待会议详情'],
  ['locating files and sources', '查找文件和资料'],
  ['rewriting the draft', '改写草稿'],
  ['locating supporting files', '查找相关资料'],
  ['listing relevant source files', '检索相关源文件'],
  ['preparing document rewrite', '准备改写文档'],
  ['replacing document paragraphs', '替换文档段落'],
  ['replacing document sections', '替换文档章节'],
  ['inspecting delivered document', '检查交付文档'],
  ['checking workspace files', '检查工作区文件'],
  ['reading the docx file', '读取 Word 文档'],
])

const actions = new Map<string,string>([
  ['analyzing','分析'], ['analysing','分析'], ['checking','检查'], ['verifying','核对'],
  ['reviewing','审阅'], ['inspecting','检查'], ['validating','验证'], ['testing','测试'],
  ['locating','查找'], ['finding','查找'], ['searching for','搜索'], ['searching','检索'],
  ['listing','列出'], ['reading','读取'], ['opening','打开'], ['loading','加载'],
  ['extracting','提取'], ['collecting','收集'], ['organizing','整理'], ['sorting','排序'],
  ['cleaning','清洗'], ['processing','处理'], ['comparing','比较'], ['calculating','计算'],
  ['preparing','准备'], ['drafting','起草'], ['writing','撰写'], ['rewriting','改写'],
  ['revising','修订'], ['editing','编辑'], ['updating','更新'], ['replacing','替换'],
  ['generating','生成'], ['creating','创建'], ['building','构建'], ['formatting','排版'],
  ['summarizing','总结'], ['saving','保存'], ['exporting','导出'], ['merging','合并'],
  ['planning','规划'], ['evaluating','评估'], ['running','运行'], ['identifying','识别'],
])

const subjects = new Map<string,string>([
  ['file','文件'], ['files','文件'], ['workspace','工作区'], ['workspace files','工作区文件'],
  ['folder','文件夹'], ['folders','文件夹'], ['directory','目录'], ['project files','项目文件'],
  ['source files','源文件'], ['supporting files','相关资料'], ['relevant files','相关文件'],
  ['document','文档'], ['documents','文档'], ['docx file',' Word 文档'], ['pdf file',' PDF 文件'],
  ['draft','草稿'], ['current draft','当前草稿'], ['manuscript','论文稿件'], ['paper','论文'],
  ['original document','原始文档'], ['document structure','文档结构'], ['document consistency','文档一致性'],
  ['content','内容'], ['text','文本'], ['paragraphs','段落'], ['sections','章节'], ['formatting','格式'],
  ['title','标题'], ['abstract','摘要'], ['introduction','引言'], ['methodology','研究方法'],
  ['methods','方法'], ['discussion','讨论'], ['conclusion','结论'], ['conclusions','结论'],
  ['references','参考文献'], ['citations','引文'], ['sources','资料'], ['literature','文献'],
  ['relevant literature','相关文献'], ['search results','搜索结果'], ['web sources','网络资料'],
  ['data','数据'], ['raw data','原始数据'], ['dataset','数据集'], ['datasets','数据集'],
  ['experimental data','实验数据'], ['results','结果'], ['experimental results','实验结果'],
  ['evaluation metrics','评价指标'], ['experiments','实验'], ['figures','插图'], ['tables','表格'],
  ['charts','图表'], ['images','图片'], ['code','代码'], ['scripts','脚本'], ['tests','测试'],
  ['changes','修改内容'], ['output','输出内容'], ['outputs','输出文件'], ['deliverables','交付成果'],
  ['summary','摘要'], ['response','回复'], ['final response','最终回复'], ['final answer','最终答复'],
  ['next steps','后续步骤'], ['requirements','需求'], ['task','任务'], ['plan','计划'],
])

// Only translate complete headings. Never substitute isolated words inside prose or paths.
function progressLabel(text:string) {
  if (text.length>180) return text
  const key=text.trim().toLowerCase().replace(/[.…]+$/, '').trimEnd().replace(/\s+/g,' ')
  const graph=key.match(/^planning (\d+) graph nodes?$/)
  if(graph)return `规划 ${graph[1]} 个科研节点`
  const exact=progressLabels.get(key)
  if (exact) return exact
  const range=key.match(/^replacing paragraphs (\d+\s*[-–—]\s*\d+)$/)
  if (range) return '替换第 '+range[1]+' 段'
  const split=key.startsWith('searching for ')?13:key.indexOf(' ')
  if (split<1) return text
  const action=actions.get(key.slice(0,split))
  if (!action) return text
  const parts=key.slice(split+1).split(' and ').map(part=>subjects.get(part.replace(/^(?:the|a|an) /,'')))
  return parts.every(Boolean)?action+parts.join('和'):text
}


function ReasoningText({text}:{text:string}) {
  // Some providers concatenate separate bold summaries without a newline.
  const summary = text.trim()
  if (!/^(?:\*\*[^*\r\n]+\*\*\s*)+$/.test(summary)) return text.includes('`')?text:text.split('\n').map(progressLabel).join('\n')
  const steps = Array.from(summary.matchAll(/\*\*([^*\r\n]+)\*\*/g), match => progressLabel(match[1].trim()))
  if (steps.some(step => !step)) return text
  if (steps.length === 1) return steps[0]
  return <ol style={{margin:0, paddingInlineStart:'1.6em', display:'grid', gap:6}}>
    {steps.map((step,index) => <li key={index}>{step}</li>)}
  </ol>
}

type Tool = ExecutionAttempt['tools'][number]

function ToolRow({tool}:{tool:Tool}) {
  const title = '开始于 '+calendar.format(tool.startedAt)+(tool.finishedAt?'，结束于 '+calendar.format(tool.finishedAt):'')
  const reason=tool.name==='provider_search'&&tool.reason==='工具未能完成调用'
    ? '未记录具体原因。可重试，或在「设置 → 通用」切换为内置浏览器搜索。'
    : tool.reason
  const label=<>{tool.name?labels[tool.name]:'未知工具'}
    <span className={tool.status==='succeeded'||tool.status==='failed'?'executionAccessible':'executionMetadata'}>
      {toolExecutionLabels[tool.status]}
    </span>
  </>
  return <li data-state={tool.status} title={title}>
    {tool.reason?<details>
      <summary>{label}</summary>
      <div className="executionReason">{reason}</div>
    </details>:label}
  </li>
}

function ToolGroup({tools}:{tools:Tool[]}) {
  const failed=tools.filter(tool=>tool.status==='failed').length
  return <li data-state={failed?'failed':'succeeded'}><details>
    <summary>{tools[0].name==='list_files'?'检索工作区文件':'文件读取'} {tools.length} 次
      {!!failed&&<span className="executionFailure"> · {failed} 次失败</span>}
    </summary>
    <ul>{tools.map(item=><ToolRow key={item.id} tool={item}/>)}</ul>
  </details></li>
}

function canGroup(tool:Tool) {
  return (tool.name==='list_files'||tool.name==='read_text')&&
    (tool.status==='succeeded'||tool.status==='failed')
}

function Timeline({attempt}:{attempt:ExecutionAttempt}) {
  const {tools,summaries=[]}=attempt
  const notes=new Map(summaries.map(note=>[note.after,note.text]))
  const rows=[]
  for(let i=0;i<=tools.length;){
    const text=notes.get(i)
    if(text)rows.push(<li key={'note-'+i} className="replyReasoning"><ReasoningText text={text}/></li>)
    if(i===tools.length)break
    const tool=tools[i]
    let end=i+1
    if(canGroup(tool)){
      while(end<tools.length&&!notes.has(end)&&tools[end].name===tool.name&&canGroup(tools[end]))end++
    }
    rows.push(end===i+1?<ToolRow key={tool.id} tool={tool}/>:
      <ToolGroup key={'group-'+tool.id} tools={tools.slice(i,end)}/>)
    i=end
  }
  return <>
    {!!rows.length&&<ul className="executionTools" aria-label="任务过程">{rows}</ul>}
  </>
}

function Elapsed({attempt}:{attempt:ExecutionAttempt}) {
  const running=attempt.status==='running'
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    if(!running)return
    const timer=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[running])
  const end=running?now:attempt.finishedAt
  return end===undefined?null:<> · 用时 {Math.max(0,Math.floor((end-attempt.startedAt)/1000))} 秒</>
}

function liveStatus(attempt:ExecutionAttempt,activeStep?:string){
  const {stage,tools,summaries}=attempt
  if(stage!=='等待模型响应'&&stage!=='正在思考')return stage
  const note=summaries?.at(-1)
  if(note&&note.after===tools.length){
    const line=note.text.split(/\r?\n|\*\*/).map(part=>part.trim()).filter(Boolean).at(-1)
    if(line){
      const label=progressLabel(line)
      return label.length>56?label.slice(0,55)+'…':label
    }
  }
  const last=tools.at(-1)
  if(last?.name)return labels[last.name]+' · '+toolExecutionLabels[last.status]
  return activeStep||stage
}

const fieldLabels={elapsed:'用时',total:'Token 总量',input:'↑ 上传',output:'↓ 下载',tools:'操作次数',failed:'失败次数',other:'未完成次数',expanded:'默认展开任务过程'}
type ActivityField=keyof typeof fieldLabels
const defaults:ActivityField[]=['elapsed','total']
const storageKey='eiagent.activityFields'
export function useActivityFields(){
  const [fields,setFields]=useState<ActivityField[]>(()=>{
    try{
      const value:unknown=JSON.parse(localStorage.getItem(storageKey)??'null')
      if(Array.isArray(value)&&value.every(k=>typeof k==='string'&&Object.hasOwn(fieldLabels,k)))return value
    }catch{ /* 使用默认显示项 */ }
    return defaults
  })
  function update(next:ActivityField[]){
    setFields(next)
    try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{ /* 仅当前窗口生效 */ }
  }
  const control=<fieldset style={{paddingBlock:14}}>
    <legend>任务过程显示项</legend>
    <div style={{display:'flex',gap:'10px 18px',flexWrap:'wrap'}}>
      {(Object.keys(fieldLabels) as ActivityField[]).map(key=><label key={key}
        style={{display:'flex',alignItems:'center',gap:5,margin:0,cursor:'pointer'}}>
        <input type="checkbox" checked={fields.includes(key)} style={{width:15,height:15,accentColor:'var(--accent)'}}
          onChange={e=>update(e.target.checked?[...fields,key]:fields.filter(x=>x!==key))}/>
        {fieldLabels[key]}
      </label>)}
    </div>
    <button type="button" style={{marginTop:12}} onClick={()=>update(defaults)}>恢复默认显示</button>
  </fieldset>
  return {fields,control}
}

const tokenNumber=new Intl.NumberFormat('zh-CN')
function TokenCount({value,running}:{value:number,running:boolean}){
  const [shown,setShown]=useState(value)
  useEffect(()=>{
    if(!running||value<=shown||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      setShown(value)
      return
    }
    const start=performance.now()
    let frame:number
    function tick(now:number){
      const t=Math.min(1,Math.max(0,(now-start)/900))
      setShown(t===1?value:Math.floor(shown+(value-shown)*t*(2-t)))
      if(t<1)frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(frame)
    // Restart only for a new reported total, not on each animation frame.
  },[value,running])
  const n=running?Math.min(value,shown):value
  return <>{n>1000?(n/1000).toFixed(1)+'k':String(n)}</>
}

function TokenUsage({attempt,fields}:{attempt:ExecutionAttempt,fields:ActivityField[]}){
  const running=attempt.status==='running'
  const total=fields.includes('total')
  const input=fields.includes('input')
  const output=fields.includes('output')
  if(!total&&!input&&!output)return null
  const u=attempt.usage
  if(!u&&!running)return null
  const details=['本轮主模型累计用量']
  if(u){
    details.push('总量 '+tokenNumber.format(u.total))
    if(u.input!==undefined)details.push('输入 '+tokenNumber.format(u.input))
    if(u.output!==undefined)details.push('输出 '+tokenNumber.format(u.output))
    if(u.missing)details.push(u.missing+' 次响应未报告用量')
  }
  const missing=!u||Boolean(u.missing&&!u.total)
  return <span title={details.join(' · ')} style={{fontVariantNumeric:'tabular-nums'}}>
    {missing?<span> · {u?'用量未返回':'等待用量'}</span> :null}
    {(['total','input','output'] as const).map(key=>{
      if(!fields.includes(key))return null
      const value=u?.[key]
      if(u&&value===undefined)return null
      return <span key={key} hidden={missing} style={{whiteSpace:'nowrap'}}>
        {' · '}{u?.missing?'已知 ':''}{key==='total'?'':fieldLabels[key]+' '}<TokenCount value={value??0} running={running}/>
        {key==='total'?' tokens':''}
      </span>
    })}
  </span>
}

type AgentRow=NonNullable<ExecutionAttempt['agents']>[number]
type Inspect=(agent:AgentRow)=>void
const agentLabels={waiting:'等待中',running:'执行中',completed:'已完成',failed:'失败',cancelled:'已取消'}
type PreviewRenderer=(text:string)=>React.ReactNode
function AgentTree({agents,parent,stop,inspect,renderPreview}:{renderPreview?:PreviewRenderer,agents?:AgentRow[],parent?:string,stop?:(id:string)=>void,inspect?:Inspect}){
  const items=agents?.filter(a=>a.parentId===parent)
  if(!items?.length)return null
  return <div className="agentTree agentCards">{items.map(agent=>{
    const active=agent.status==='running'||agent.status==='waiting'
    const step=agent.plan.find(item=>item.status==='in_progress')?.step
    return <details className="agentCard" key={agent.id}>
      <summary title={agent.task}>
        <strong>{agent.task}</strong>
        <span className={'agentCardState '+agent.status}>{agentLabels[agent.status]}</span>
        {active&&<span className="agentStep">{step||agent.stage}</span>}
        <small><Elapsed attempt={{...agent,status:active?'running':'completed'}}/></small>
      </summary>
      <div className="agentCardBody">
        <div>{agent.task}</div>
        <div className="agentCardMeta">{agent.model} · {agent.tokens} Tokens{agent.outputs.length>0&&` · ${agent.outputs.length} 个副本`}</div>
        <AgentPlan agent={agent}>{agent.preview&&renderPreview?.(agent.preview)}</AgentPlan>
        <div className="agentCardActions">
          {inspect&&<button type="button" onClick={()=>inspect(agent)}>查看详情</button>}
          {active&&stop&&<button type="button" onClick={()=>stop(agent.id)}>停止子任务</button>}
        </div>
        <AgentTree agents={agents} parent={agent.id} stop={stop} inspect={inspect} renderPreview={renderPreview}/>
      </div>
    </details>
  })}</div>
}
function AgentPlan({agent,children}:{agent:AgentRow,children?:React.ReactNode}){
  return <>{agent.stage&&agent.stage!==agentLabels[agent.status]&&<p>{agent.stage}</p>}{children}{agent.plan.map((item,i)=><div key={i}>
    {({pending:'待办',in_progress:'进行中',completed:'已完成'})[item.status]} · {item.step}
  </div>)}</>
}
export function AgentDetail({agent,children}:{agent:AgentRow,children?:React.ReactNode}){
  const [view,setView]=useState('概览')
  return <section className="agentDetail" aria-label="子任务详情">
    <header><h2>{agent.task}</h2><span className={'agentCardState '+agent.status}>{agentLabels[agent.status]}</span></header>
    <small>{[agent.model,calendar.format(agent.startedAt),agent.tokens>0?agent.tokens.toLocaleString()+' tokens':null].filter(Boolean).join(' · ')}</small>
    <nav>{['概览','上下文','执行记录','成果'].map(name=><button key={name} aria-pressed={name===view} onClick={()=>setView(name)}>{name}</button>)}</nav>
    {view==='概览'&&<>
      <AgentPlan agent={agent}>{children}</AgentPlan>
    </>}
    {view==='上下文'&&<><strong>委派要求</strong><p>{agent.task}</p><p>当前记录不包含继承的消息、技能和记忆，无法确认实际加载范围。</p></>}
    {view==='执行记录'&&(agent.tools.length?<ul className="executionTools">{agent.tools.map(tool=><ToolRow tool={tool} key={tool.id}/>)}</ul>:'暂无工具调用记录')}
    {view==='成果'&&(agent.outputs.length?<><p>以下是工作副本，不代表已验收。</p>{agent.outputs.map(item=><p key={item.copy}>{item.copy}</p>)}</>:'暂无工作副本')}
  </section>
}

export function ReplyActivity({message,renderPreview,showFailure,inspect,activeStep,stop,fields=defaults}:{message:Message,renderPreview?:PreviewRenderer,showFailure?:(issue:ReviewIssue)=>void,inspect?:Inspect,activeStep?:string,stop?:(id:string)=>void,fields?:ActivityField[]}) {
  const attempts=message.executions??[]
  const current=attempts.at(-1)
  if(!current&&!message.stages?.length&&!message.reasoning)return null
  const stage=message.working&&current?liveStatus(current,activeStep):current?.stage??message.notice??message.stages?.at(-1)
  const issue=!message.working&&reviewFailure(stage)
  const tools=current?.tools??[]
  const failed=tools.filter(t=>t.status==='failed').length
  const other=tools.filter(t=>t.status==='rejected'||t.status==='interrupted').length
  const hasHistory=attempts.length>1||current?.agents?.length||tools.length||current?.summaries?.length||message.reasoning||message.stages?.length
  return <><details open={fields.includes('expanded')} className="replyActivity" data-working={message.working}>
    <summary title={current?'开始于 '+calendar.format(current.startedAt):undefined}>
      <span className="executionLabel">任务过程</span>
      <span><span role="status">{issue?issue.title:stage}</span>
        {current&&<>{fields.includes('elapsed')&&<Elapsed attempt={current}/>}<TokenUsage attempt={current} fields={fields}/></>}
        {fields.includes('tools')&&!!tools.length&&<> · {tools.length} 项操作</>}
        {!!current?.agents?.length&&<> · {current.agents.length} 个子任务</>}
        {fields.includes('failed')&&!!failed&&<span className="executionFailure"> · {failed} 项失败</span>}
        {fields.includes('other')&&!!other&&<> · {other} 项未完成</>}
      </span>
    </summary>
    {hasHistory?<div className="executionHistory">
      {message.reasoning&&<div className="replyReasoning">
        {current&&<small>历史摘要（未记录顺序）</small>}
        <ReasoningText text={message.reasoning}/>
      </div>}
      {attempts.slice(0,-1).map((attempt,index)=><details className="executionPrevious" key={index}>
        <summary>第 {index+1} 次 · {attemptLabels[attempt.status]}<TokenUsage attempt={attempt} fields={fields}/></summary>
        <div className="executionPreviousBody">{attempt.stage}<Timeline attempt={attempt}/><AgentTree agents={attempt.agents} inspect={inspect} renderPreview={renderPreview}/></div>
      </details>)}
      {current?<>{attempts.length>1&&<small>第 {attempts.length} 次</small>}<Timeline attempt={current}/></>:message.stages&&<ol className="executionLegacy">
        {message.stages.map((entry,i)=><li key={i}>{entry}</li>)}
      </ol>}
    </div>:<div className="executionHistory">{current&&<>开始于 {calendar.format(current.startedAt)}</>}</div>}
  </details>
  {issue&&<button className="reviewReasonLink" onClick={()=>showFailure?.(issue)}>查看未通过原因</button>}
  <AgentTree agents={current?.agents} stop={stop} inspect={inspect} renderPreview={renderPreview}/></>
}
