import {useEffect,useState} from 'react'
import type {AgentControl} from './subagent'
import type {ExecutionAttempt} from './execution'
import type {Flow} from './flow'
import type {WorkspaceDirectory} from './workspaceFiles'
import {workspaceSubdirectory} from './workspaceFiles'

function duration(ms:number){
  const seconds=Math.max(0,Math.floor(ms/1000))
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}

function AgentInput({control}:{control:AgentControl}){
  const [feedback,setFeedback]=useState('')
  return <form onSubmit={event=>{
    event.preventDefault()
    const field=event.currentTarget.elements.namedItem('instruction') as HTMLInputElement
    if(!field.value.trim())return
    if(control.send(field.value)){field.value='';setFeedback('已追加')}
    else setFeedback('子任务已结束')
  }}>
    <input name="instruction" aria-label="子任务补充指令" maxLength={8000} placeholder="给此子任务补充指令" onChange={()=>setFeedback('')}/>
    <button>追加</button><button type="button" onClick={control.cancel}>停止此任务</button>
    <small role="status">{feedback}</small>
  </form>
}

export function RunMonitor({attempt,plan,controls,model}:{attempt:ExecutionAttempt,plan:Flow['plan'],controls?:Map<string,AgentControl>,model?:string}){
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(id)},[])
  const agents=attempt.agents??[]
  const done=plan.filter(item=>item.status==='completed').length
  return <>
    <details className="runMonitor" aria-label="执行监控">
    <summary><span>{plan.find(item=>item.status==='in_progress')?.step||attempt.stage}</span>
      {!!plan.length&&<span>{done}/{plan.length} 步</span>}
      {!!agents.length&&<span>{agents.length} 个子任务</span>}
      <time>{duration(now-attempt.startedAt)}</time>
    </summary>
    <div>
      <strong>主 Agent · {model}</strong>
      {plan.map((item,i)=><p key={i}>{({in_progress:'进行中',completed:'已完成',pending:'待办'})[item.status]}　{item.step}</p>)}
      {agents.map(agent=>{
        const control=controls?.get(agent.id)
        return <section key={agent.id} style={{marginLeft:(agent.depth-1)*12}}>
          <strong>{agent.task}</strong>
          <p>{agent.model} · {agent.stage} · {agent.tokens} tokens · {duration((agent.finishedAt??now)-agent.startedAt)}</p>
          {control&&<AgentInput control={control}/>}
        </section>
      })}
    </div>
  </details></>
}

export function QuickMenu({busy,token,directory,skills,pick}:{busy:boolean,token:string,directory?:WorkspaceDirectory,skills:string[],pick:(value:string)=>void}){
  const [entries,setEntries]=useState<string[]>([])
  const [status,setStatus]=useState('')
  const files=token.startsWith('@')
  const query=token.slice(1)
  const prefix=query.slice(0,query.lastIndexOf('/')+1)
  useEffect(()=>{
    if(!files||!directory)return
    let live=true
    setEntries([])
    setStatus('正在读取…')
    void (async()=>{
      const folder=prefix?await workspaceSubdirectory(directory,prefix.slice(0,-1)):directory
      const list:string[]=[]
      if(folder)for await(const entry of folder.values()){
        if(!live)return
        if(['.git','.eiagent','node_modules'].includes(entry.name))continue
        list.push(prefix+entry.name+(entry.kind==='directory'?'/':''))
      }
      if(live){setEntries(list.sort());setStatus('')}
    })().catch(()=>{if(live)setStatus('无法读取此目录')})
    return ()=>{live=false}
  },[files,directory,prefix])
  const options=files?entries.map(path=>({key:path,label:path,value:'@'+path})):
    [...busy?[]:[{key:'compact',label:'压缩上下文',value:'/compact'}],{key:'review',label:'审阅文档',value:'请审阅以下文档并列出修改建议：'},
      ...skills.map(name=>({key:name,label:'使用技能 · '+name,value:'请调用 load_skill 加载并使用技能「'+name+'」处理以下任务：'}))]
  const matches=options.filter(option=>(option.key+' '+option.label).toLowerCase().includes(query.toLowerCase()))
  return <div className="quickMenu" aria-label="快捷操作">
    {files&&!directory?<small>先打开工作空间以引用文件</small>:<>
      {!matches.length&&<small>{files&&status||'没有匹配项'}</small>}
      {matches.slice(0,80).map(option=><div key={option.value}>
        <button type="button" onClick={()=>pick(option.value)}>{option.label}</button>
        {files&&option.key.endsWith('/')&&<button type="button" onClick={()=>pick(option.value+' ')}>引用目录</button>}
      </div>)}
    </>}
  </div>
}
