import {reviewFailure,type ReviewIssue} from './execution'
import {useEffect,useRef,useState} from 'react'
import {CircleAlert,X,Plus,ChevronsDownUp,ChevronsUpDown,Pencil,ChevronDown,ChevronRight} from 'lucide-react'
import {templates,timeline,ownerLabel,proposeWorkflow,type Graph,type ResearchNode} from './researchGraph'
import {promptFor,setPrompt,stages} from './researchPrompts'
import type {ProjectConfig} from './workspaceFiles'
import './researchGraph.css'

export const modes={general:'通用工作空间',ei:'科研 · EI 会议论文',journal:'科研 · 期刊论文'}
export function ProjectSettings({initial,copy,close,submit}:{initial:ProjectConfig,copy?:boolean,close:()=>void,submit:(v:ProjectConfig)=>Promise<void>}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [config,set]=useState(initial)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [edits,edit]=useState<Record<string,string>>({})
  useEffect(()=>{dialog.current?.showModal()},[])
  return <dialog className="projectDialog" ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={async e=>{
      e.preventDefault()
      wait(true)
      try{
        await submit(config)
        for(const stage of stages){
          const value=edits[config.mode+stage]
          if(value!==undefined)setPrompt(config.mode,stage,value)
        }
        close()
      }catch(err){fail(String(err));wait(false)}
    }}>
      <h2>工作空间设置</h2>
      {copy&&<p>检测到同一身份的副本，保存后将为副本分配新身份。</p>}
      <label>项目名称<input required maxLength={255} value={config.name} onChange={e=>set({...config,name:e.target.value})}/></label>
      <label>空间类型<select value={config.mode} onChange={e=>set({...config,mode:e.target.value as ProjectConfig['mode']})}>
        {Object.entries(modes).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      {config.mode!=='general'&&<details><summary>编辑本机该类型的默认提示词</summary>
        {stages.map((stage,i)=>{
          const key=config.mode+stage
          return <label key={key}>{['身份','规划','写作','审稿'][i]}
            <textarea rows={4} value={edits[key]??promptFor(config.mode,stage)} onChange={e=>edit({...edits,[key]:e.target.value})}/>
            <button type="button" onClick={()=>edit({...edits,[key]:''})}>清空以恢复默认</button></label>
        })}
      </details>}
      {error&&<p role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={close}>取消</button><button disabled={busy} className="confirmStudy">保存工作空间</button></footer>
    </form>
  </dialog>
}

export function ReviewFailure({title,reason,close}:ReviewIssue & {close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{dialog.current?.showModal()},[])
  return <dialog ref={dialog} className="projectDialog reviewFailure" role="alertdialog"
    aria-labelledby="reviewTitle" aria-describedby="reviewReason" onClose={close}>
    <header><CircleAlert size={24} aria-hidden="true"/><h2 id="reviewTitle">{title}</h2>
      <button aria-label="关闭" onClick={()=>dialog.current?.close()}><X size={20}/></button>
    </header>
    <p id="reviewReason" tabIndex={0}>{reason}</p>
    <button className="confirmStudy" onClick={()=>dialog.current?.close()}>知道了</button>
  </dialog>
}

function caption(title:string){
  if(Array.from(title).length<=12)return title
  // Existing projects may have sentence-length titles. Keep whole phrases, never join fragments.
  const phrase=title.replace(/^(研究问题|研究方法|论文写作|方法与验证|文献调研|理论与假设|实验与论证|论文与审稿|方法|写作)[：: ]+/,'')
    .replace(/^(核查|梳理|核验|形成|拟定|撰写|明确|制定|收集|确定)/,'')
    .split(/[，。；：]|并(?:核验|检查|对比|验证|整理)/)[0].trim()
  return phrase||title
}

type Props={showFailure:()=>void,mode:'ei'|'journal',graph:Graph,busy:boolean,pause:()=>void,save:(g:Graph)=>Promise<void>,start:(group?:string)=>void,discuss:(s:string)=>void}
export function ResearchGraph({showFailure,mode,graph,busy,pause,save,start,discuss}:Props){
  const {categories}=templates[mode]
  const [view,select]=useState(0)
  const [peek,showPeek]=useState<string>()
  const [item,pick]=useState<ResearchNode>()
  useEffect(()=>{if(busy)pick(undefined)},[busy])
  const [error,fail]=useState('')
  const [action,setAction]=useState('')
  const [preset,setPreset]=useState('')
  const {nodes,status}=graph
  function focus(n?:ResearchNode){
    showPeek(undefined);pick(n);setPreset('');setAction(n?.action?JSON.stringify(n.action,null,2):'');fail('')
  }
  async function change(items:ResearchNode[],reset?:string){
    try{await save(proposeWorkflow(items,reset?{...graph,nodes:nodes.filter(n=>n.id!==reset)}:graph));focus()}catch(e){fail(String(e))}
  }
  const editor=useRef<HTMLDialogElement>(null)
  useEffect(()=>{if(item&&!editor.current?.open)editor.current?.showModal()},[item])
  const [closed,setClosed]=useState(new Set<string>())
  const steps=timeline(nodes)
  const next=nodes.find(n=>n.id===graph.active)??steps.find(n=>n.action&&n.output===undefined)??steps.at(-1)??nodes.at(-1)
  const current=next?.kind??categories[0]
  useEffect(()=>{
    setClosed(new Set(view===0?categories.filter(kind=>kind!==current):[]))
    showPeek(undefined)
  },[current,view,categories])
  function toggle(id:string){
    setClosed(previous=>{
      const next=new Set(previous)
      if(!next.delete(id))next.add(id)
      return next
    })
  }
  // Group every edge by its target, not just the first edge of each source.
  const incoming=new Map<string,{source:ResearchNode,relation:string}[]>()
  for(const source of nodes)for(const link of source.links){
    const edges=incoming.get(link.to)??[]
    edges.push({source,relation:link.relation})
    incoming.set(link.to,edges)
  }
  const claims=nodes.filter(n=>incoming.has(n.id))
  const collapsible=view===0?categories:claims.map(n=>n.id)
  const total=nodes.filter(n=>n.action).length
  const completed=nodes.filter(n=>n.action&&n.output!==undefined).length
  const collapse=closed.size?'全部展开':'全部折叠'
  function row(n:ResearchNode,key=n.id,relation?:string){
    const active=n.id===graph.active
    const state=active?(status==='paused'?'已暂停':'执行中'):n.output!==undefined&&n.action?'已执行':view===1?n.action?'待执行':'前置说明':''
    return <>
      <div className="treeRow" data-selected={peek===key} data-active={active}>
        {relation?<b className="relationLabel" data-relation={relation}>{relation}</b>:<span className="treeDot"/>}
        <button className="treeTitle" aria-expanded={peek===key} title={n.title}
          onClick={()=>showPeek(peek===key?undefined:key)}
          onKeyDown={e=>{
            if(e.key==='Escape')showPeek(undefined)
            if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return
            e.preventDefault()
            const rows=Array.from(e.currentTarget.closest('.studyTree')!.querySelectorAll<HTMLButtonElement>('.treeTitle'))
            rows[rows.indexOf(e.currentTarget)+(e.key==='ArrowUp'?-1:1)]?.focus()
          }}>
          <span className="treeText">{caption(n.title)}</span>
          {relation?<small>{n.output&&n.action?'待复核':'待验证'}</small>:state&&<small>{state}</small>}
        </button>
        <button className="editStudy" aria-label={'编辑 '+n.title} title="编辑" disabled={busy} onClick={()=>focus(n)}><Pencil size={13}/></button>
      </div>
      {peek===key&&<div className="treePeek">
          <p>{n.title}</p>
          <p>执行助手 · {ownerLabel(n)}</p>
          {n.links.map((link,i)=><p key={i}>{link.relation} → {nodes.find(p=>p.id===link.to)?.title}</p>)}
          {incoming.get(n.id)?.map(({relation,source},i)=><p key={i}>{relation} ← {source.title}</p>)}
          {active&&graph.issue&&<p role="alert">{graph.issue}</p>}
          {!!n.depends.length&&<p>前置依赖：{n.depends.map(id=>nodes.find(p=>p.id===id)?.title??id).join('、')}</p>}
          {n.action&&'goal' in n.action&&n.action.goal!==n.title&&<p>{n.action.goal}</p>}
          {n.action?.type==='experiment_design'&&<p>科研助手设计 · 独立预审</p>}
          {n.action?.type==='research'&&<p>检索：{n.action.query}</p>}
          {graph.preview?.id===n.id&&<details open><summary>研究设计稿</summary><pre>{graph.preview.text}</pre></details>}
          {n.output&&<details><summary>查看结果</summary><pre>{n.output}</pre></details>}
          <button onClick={()=>discuss('讨论图谱节点「'+n.title+'」：')}>讨论</button>
          <button disabled={busy} onClick={()=>focus(n)}>编辑</button>
          {n.action&&n.output!==undefined&&<button disabled={busy} onClick={()=>{
            if(window.confirm('会重置该节点及其下游结果，继续吗？'))void change(nodes,n.id)
          }}>重置待重跑</button>}
      </div>}
    </>
  }
  return <section className="study" aria-label="科研图谱">
    <nav>{['科研流程','执行记录','研究成果'].map((v,i)=><button key={v} aria-pressed={view===i} onClick={()=>{select(i);showPeek(undefined)}}>{v}</button>)}</nav>
    <div className="studyTools">
      <span>总进度</span>
      <progress aria-label="执行进度" value={completed} max={total||1}/>
      <span>{completed} / {total} · {total?Math.round(100*completed/total):0}%</span>
      <button disabled={busy} aria-label="新增节点" title="新增节点" onClick={()=>focus({id:crypto.randomUUID(),title:'',kind:current,depends:[],links:[]})}><Plus size={17}/></button>
      {view!==1&&<button disabled={!nodes.length||!collapsible.length} title={collapse} aria-label={collapse}
        onClick={()=>setClosed(closed.size?new Set():new Set<string>(collapsible))}>
        {closed.size?<ChevronsUpDown size={16}/>:<ChevronsDownUp size={16}/>}
      </button>}
    </div>
    {item&&<dialog ref={editor} className="projectDialog nodeEditor" aria-label="节点详情" onCancel={()=>focus()}>
    <form onSubmit={e=>{
      e.preventDefault()
      try{
        const n={...item,output:undefined,action:preset?{type:preset,goal:item.title}:action.trim()?JSON.parse(action):undefined}
        const found=nodes.some(p=>p.id===n.id)
        const items=found?nodes.map(p=>p.id===n.id?n:p):[...nodes,n]
        void change(items)
      }catch(err){fail(String(err))}
    }}>
      <h3>{nodes.some(n=>n.id===item.id)?'编辑节点':'新增节点'}</h3>
      {error&&<p role="alert">{error}</p>}
      <label>节点类型<select value={item.kind} onChange={e=>pick({...item,kind:e.target.value as ResearchNode["kind"]})}>
        {categories.map(kind=><option key={kind}>{kind}</option>)}
      </select></label>
      <label>研究内容<textarea required value={item.title} onChange={e=>pick({...item,title:e.target.value})}/></label>
      {!action.trim()&&<label>执行方式<select value={preset} onChange={e=>setPreset(e.target.value)}>
        <option value="">仅作说明</option><option value="analysis">科研分析</option>
        <option value="experiment_design">实验设计与预审</option><option value="data">数据准备</option>
        <option value="work">工具执行与制作</option><option value="review">独立复核</option>
      </select></label>}
      <details><summary>更多设置</summary>
      <label>前置依赖<select multiple value={item.depends} onChange={e=>pick({...item,depends:Array.from(e.target.selectedOptions,o=>o.value)})}>
        {nodes.filter(n=>n.id!==item.id).map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
      {!action.trim()&&<button type="button" disabled={!item.title.trim()} onClick={()=>{
        setPreset('');setAction(JSON.stringify({type:'experiment_design',goal:item.title.trim()},null,2))
        pick({...item,kind:'研究方案'})
      }}>由科研助手设计实验</button>}
      <details open={action.includes('experiment_design')||undefined}><summary>高级执行参数</summary><label>执行参数（JSON，留空仅作说明）<textarea rows={4} value={action} onChange={e=>{setPreset('');setAction(e.target.value)}}/></label></details>
      <details><summary>证据关联</summary>{nodes.filter(n=>n.id!==item.id).map(n=><label key={n.id}>{n.title}
        <select value={item.links.find(l=>l.to===n.id)?.relation??''} onChange={e=>{
          const links=item.links.filter(l=>l.to!==n.id)
          if(e.target.value)links.push({to:n.id,relation:e.target.value as ResearchNode['links'][number]['relation']})
          pick({...item,links})
        }}>{['','支持','反驳','限制','溯源'].map(s=><option key={s} value={s}>{s||'无'}</option>)}</select></label>)}</details>
      </details>
      {item.output&&<pre>{item.output}</pre>}
      <footer><button type="button" onClick={()=>focus()}>关闭</button>
        <button type="button" onClick={()=>{focus();discuss('讨论图谱节点「'+item.title+'」：')}}>讨论</button>
        <button disabled={busy} type="button" onClick={()=>void change(nodes.filter(n=>n.id!==item.id).map(n=>({...n,depends:n.depends.filter(id=>id!==item.id),links:n.links.filter(l=>l.to!==item.id)})))}>删除</button>
        {item.output&&<button type="button" disabled={busy} onClick={()=>void change(nodes,item.id)}>回退</button>}
        <button disabled={busy}>保存节点</button></footer>
    </form></dialog>}
    <div className="studyTree" key={view}>
      {!nodes.length&&<p>先在对话中说明研究方向、已有材料和目标。</p>}{
        view===0?categories.map((kind,index)=>{
        const items=nodes.filter(n=>n.kind===kind)
        const jobs=items.filter(n=>n.action)
        const count=jobs.filter(n=>n.output!==undefined).length
        const expanded=!closed.has(kind)
        return <div key={kind} className="categoryGroup" data-current={current===kind}>
          <div className="categoryActions">
          <button className="categoryHead" aria-expanded={expanded} onClick={()=>toggle(kind)}
            aria-label={(expanded?'折叠 ':'展开 ')+kind}>
            {expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
            <span className="stageNumber">0{index+1}</span><b className="treeKind" data-kind={kind}>{kind}</b>
            <small>{jobs.length?count+' / '+jobs.length+(count===jobs.length?' ✓':''):items.length?'说明':'待规划'}</small>
          </button>
          {expanded&&jobs.some(n=>n.output===undefined)&&<button disabled={busy||!!item} aria-label={'执行阶段'+kind}
            onClick={()=>start(kind)}>执行阶段</button>}
          </div>
          {expanded&&(items.length?<ul>{items.map(n=><li key={n.id}>{row(n)}</li>)}</ul>:<small className="categoryEmpty">暂无任务</small>)}
        </div>
      }):
        view===1?<>{graph.records?.length?<ol className="stageEvents">{[...graph.records].reverse().map((event,i)=>
          <li key={i}><small>{new Date(event.at).toLocaleString()} · {event.state}</small><div>{event.title}</div>{event.detail&&<p>{event.detail}</p>}</li>)}</ol>:<p>尚无执行记录</p>}
        <strong>节点状态</strong>{steps.length?<ol className="studyTimeline">{steps.map(n=><li key={n.id} data-state={n.id===graph.active?'active':n.output!==undefined?'done':'pending'}>
          {row(n)}
        </li>)}</ol>:<p>暂无可执行任务。</p>}</>:
        <>{nodes.filter(n=>n.action&&n.output).map(n=><details className="stageResult" key={n.id}>
          <summary>{n.title}</summary><pre>{n.output}</pre></details>)}
        {graph.preview&&<details className="stageResult"><summary>研究设计稿</summary><pre>{graph.preview.text}</pre></details>}
        {!completed&&!graph.preview&&<p>任务完成后，研究成果会显示在这里。</p>}
        <strong>证据关系</strong>{
        claims.length?claims.map(n=>{
          const expanded=!closed.has(n.id)
          return <div className="claimGroup" key={n.id}>
            <div className="claimTitle">
              <button aria-label={(expanded?'折叠 ':'展开 ')+n.title} aria-expanded={expanded} onClick={()=>toggle(n.id)}>
                {expanded?<ChevronDown size={15}/>:<ChevronRight size={15}/>}
              </button>
              {row(n,'claim:'+n.id)}
            </div>
            {expanded&&<ul>{incoming.get(n.id)!.map(({source,relation},index)=>{
              const key=JSON.stringify([n.id,source.id,index])
              return <li key={key}>{row(source,key,relation)}</li>
            })}</ul>}
          </div>
        }):<p>暂无证据关联。编辑证据节点，在「更多设置」中选择它指向的主张和关系。</p>}</>}
    </div>
    <footer className="studyActions">
      {error&&!item&&<small role="alert">{error}</small>}
      {status==='paused'&&reviewFailure(graph.issue)?<button className="reviewReasonLink" onClick={showFailure}>查看未通过原因</button>:status==='paused'&&<small>{graph.issue||'执行已暂停，已完成的节点会保留。'}{graph.group&&' · '+graph.group}</small>}
      {status==='paused'&&graph.group&&<button disabled={busy||!!item} onClick={()=>start()}>继续全部</button>}
      {status==='awaiting'?<>
        <button onClick={()=>select(2)}>查看成果</button>
        <button className="confirmStudy" disabled={busy} onClick={()=>void save({...graph,status:'done'}).catch(e=>fail(String(e)))}>确认最终论文</button>
      </>:status==='running'?<button onClick={pause}>暂停执行</button>:
        status==='done'?<strong>执行结束</strong>:
        status==='paused'&&graph.preview&&graph.preview.id===graph.active?<button disabled={busy||!!item} onClick={()=>focus(nodes.find(n=>n.id===graph.active))}>补充材料</button>:
        <button disabled={busy||!total||!!item} className="confirmStudy" onClick={()=>start(status==='paused'?graph.group:undefined)}>{status==='paused'?'继续执行':'确认方案并执行'}</button>}
    </footer>
  </section>
}
