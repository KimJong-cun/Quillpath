import type {Message} from './desktopStorage'
import {attemptLabels,toolExecutionLabels,type ExecutionAttempt} from './execution'
import {labels} from './toolAccess'

const clock = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false})
const calendar = new Intl.DateTimeFormat('zh-CN', {dateStyle:'medium', timeStyle:'medium'})

function ExecutionTime({startedAt,finishedAt}:{startedAt:number,finishedAt?:number}) {
  const moment=finishedAt??startedAt
  const start='开始于 '+calendar.format(startedAt)
  const title=finishedAt===undefined?start:start+'，结束于 '+calendar.format(finishedAt)
  return <time dateTime={new Date(moment).toISOString()} title={title}>{clock.format(moment)}</time>
}

function ToolHistory({tools}:{tools:ExecutionAttempt['tools']}) {
  if(!tools.length)return null
  return <ul className="executionTools" aria-label="工具调用">
    {tools.map(tool=><li key={tool.id}>
      <div className="executionToolRow">
        <span>{tool.name?labels[tool.name]:'未知工具'}</span>
        <span className="executionMetadata">
          <span data-status={tool.status}>{toolExecutionLabels[tool.status]}</span>
          <ExecutionTime startedAt={tool.startedAt} finishedAt={tool.finishedAt}/>
        </span>
      </div>
      {tool.reason&&<div className="executionReason">{tool.reason}</div>}
    </li>)}
  </ul>
}

export function ReplyActivity({message}:{message:Message}) {
  const attempts=message.executions??[]
  const current=attempts.at(-1)
  const stages=message.stages
  if(!current&&!stages)return null
  let stage=current?.stage??message.notice??stages?.at(-1)
  if(current?.status==='completed'){
    const incomplete=current.tools.filter(tool=>tool.status!=='succeeded').length
    if(incomplete)stage+=` · ${incomplete} 项工具未完成`
  }
  return <details open={message.working||message.failed} className="replyActivity" data-working={message.working}>
    <summary><span className="executionLabel">执行记录</span>{' '}<span role="status">{stage}</span></summary>
    {current?<div className="executionHistory">
      {attempts.slice(0,-1).map((attempt,index)=><details className="executionPrevious" key={index}>
        <summary>第 {index+1} 次 · {attemptLabels[attempt.status]}</summary>
        <div className="executionPreviousBody">
          <div className="executionHeading"><span>{attempt.stage}</span><ExecutionTime startedAt={attempt.startedAt}/></div>
          <ToolHistory tools={attempt.tools}/>
        </div>
      </details>)}
      <div className="executionHeading">
        <span>{attempts.length>1?`第 ${attempts.length} 次`:'开始时间'}</span>
        <ExecutionTime startedAt={current.startedAt}/>
      </div>
      <ToolHistory tools={current.tools}/>
    </div>:<ol className="executionLegacy">{stages?.map((entry,index)=><li key={index}>{entry}</li>)}</ol>}
  </details>
}
