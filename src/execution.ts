import type {AgentState} from './subagent'
import type {executionLabels} from './toolAccess'

export type ReviewIssue={title:string,reason:string}
// Saved task stages wrap the original graph error with a pause notice.
export function reviewFailure(text?:string):ReviewIssue|undefined {
  const match=text?.match(/^(?:科研主任务暂停 · )?([^·\n]{1,24}未通过) · ([\s\S]+)$/)
  if(match)return {title:match[1],reason:match[2]}
}

export type ToolExecution = {
  id: string
  name?: keyof typeof executionLabels
  status: 'waiting' | 'running' | 'succeeded' | 'rejected' | 'failed' | 'interrupted'
  startedAt: number
  finishedAt?: number
  reason?: string
}

export type RequestUsage={total_tokens?:number,prompt_tokens?:number,completion_tokens?:number}
type UsageTotal={total:number,input?:number,output?:number,missing:number}
function count(value:unknown){
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:undefined
}

export function recordUsage(attempt:ExecutionAttempt,usage?:RequestUsage):ExecutionAttempt{
  const prev=attempt.usage??{total:0,input:0,output:0,missing:0}
  const input=count(usage?.prompt_tokens)
  const output=count(usage?.completion_tokens)
  const total=count(usage?.total_tokens)??(input!==undefined&&output!==undefined?count(input+output):undefined)
  if(total===undefined)return {...attempt,usage:{...prev,missing:prev.missing+1}}
  return {...attempt,usage:{
    total:prev.total+total,missing:prev.missing,
    input:prev.input!==undefined&&input!==undefined?prev.input+input:undefined,
    output:prev.output!==undefined&&output!==undefined?prev.output+output:undefined,
  }}
}

export type ExecutionAttempt = {
  agents?:AgentState[]
  usage?:UsageTotal
  startedAt: number
  status: 'running' | 'completed' | 'failed' | 'interrupted'
  stage: string
  finishedAt?: number
  // Position by tool count, not wall-clock time: several callbacks can share a millisecond.
  summaries?: {after: number, text: string}[]
  tools: ToolExecution[]
}

export const toolExecutionLabels: Record<ToolExecution['status'], string> = {
  waiting: '等待确认', running: '执行中', succeeded: '成功',
  rejected: '已拒绝', failed: '失败', interrupted: '已中断',
}

export const attemptLabels: Record<ExecutionAttempt['status'], string> = {
  running: '进行中', completed: '完成', failed: '失败', interrupted: '已中断',
}

export function recordSummary(attempt: ExecutionAttempt, delta?: string): ExecutionAttempt {
  if (!delta) return attempt
  const summaries = attempt.summaries ?? []
  const after = attempt.tools.length
  const last = summaries.at(-1)
  const next = last?.after === after
    ? [...summaries.slice(0,-1), {after, text:last.text + delta}]
    : [...summaries, {after, text:delta}]
  return {...attempt, summaries:next}
}

export function recordTool(attempt: ExecutionAttempt, execution: ToolExecution): ExecutionAttempt {
  const prior = attempt.tools.find(item => item.id === execution.id)
  if (!prior) return {...attempt, tools: [...attempt.tools, execution]}
  if (prior.status === execution.status) return attempt
  const next = {...execution, startedAt: prior.startedAt}
  return {...attempt, tools: attempt.tools.map(item => item === prior ? next : item)}
}

export function interruptExecution(attempt: ExecutionAttempt, stage: string, finishedAt?: number): ExecutionAttempt {
  return {...attempt, status: 'interrupted', stage, finishedAt,
    agents:attempt.agents?.map(agent=>agent.status==='running'||agent.status==='waiting'
      ?{...agent,status:'cancelled',stage,finishedAt}:agent),
    tools: attempt.tools.map(tool =>
    tool.status === 'running' || tool.status === 'waiting'
      ? {...tool, status: 'interrupted', reason: stage, finishedAt}
      : tool)}
}

// Error messages from the OS, document contents and remote services may contain input data.
const safeToolErrors = new Set([
  '编号重复或证据目标不存在','依赖不存在或形成循环','请提供研究节点','无法解析依赖',
  '当前网页已切换，请重新请求共享。','用户已停止共享此页，请由用户手动恢复。',
  '网页操作目标已变化，请先重新读取网页','网页或共享权限已变化，请核对当前网页后重新请求。',
  '联网方式已切换，旧搜索已停止。请使用当前工具列表中的搜索方式。',
  '已达到子任务层级上限','找不到子任务','当前任务中没有该引用','Skill 未启用',
  '已暂停，收到回答后请重新判断此操作','先处理问题结果，再按需重新请求写入',
  '供应商未返回已完成的原生搜索。', '供应商未返回可读的搜索结果。',
  '请输入 1 至 500 字符的搜索关键词。',
  '工具未授权', '工具权限已关闭', '工具权限已撤回',
  '工具参数必须是 JSON 对象',
  '权限或工作区已更改，请重新请求', '工作区已更改，请重新请求',
  '工作稿已更改，请重新请求', '工作稿已更改，请重新读取',
  '工作稿或磁盘原稿已更改，请重新读取', '无法保存任务，Word 审批未启动',
  '磁盘文件已修改，请先重新读取当前工作稿，再生成建议',
  '生成建议期间磁盘文件已修改，请重新读取工作稿', '文档内容没有变化',
  '需要数字参数', '无效运算', '请提供文件扩展名', '请提供文本搜索词',
  '请提供要读取的文件路径', '文件超过 32 MiB 读取上限', 'PDF 页码超出范围',
  '文档工具不可用', '请选择工作区中的 .docx 或 .md 文件',
  '请选择 .docx 或 .md 文档', '文档超过 5 MiB', 'Word 正文超过读取上限',
  '请先审阅该文件的建议，再对它继续修改',
  '请先审阅此文件的上一份建议。可以先切换到其他工作稿继续修改',
  '段落编号不存在或重复，请重新读取当前文档', '需要授权目标文件和文本',
])

export function toolFailureReason(error: unknown, name?: ToolExecution['name']): string {
  if(error instanceof Error && error.name==='ZodError')return name==='propose_research_graph'
    ? '科研节点格式不正确，请检查节点编号、阶段、依赖和操作参数。' : '工具参数格式不正确，请检查必填项和参数类型。'
  if (error instanceof SyntaxError) return '无法解析工具参数或返回数据'
  if (error instanceof DOMException && error.name === 'TimeoutError') return '工具执行超时'
  const message = error instanceof Error ? error.message : ''
  // Only retain known search diagnostics, never provider response bodies.
  if (/^供应商原生搜索失败（HTTP [1-5][0-9]{2}）。$/.test(message)) return message
  const unsupported = /^当前供应商或模型不支持此原生搜索接口（HTTP (400|404|405|422|501)）。可在「设置 → 通用」选择内置浏览器。$/.exec(message)
  if (unsupported) return '原生搜索请求未获支持（HTTP '+unsupported[1]+'）。可在「设置 → 通用」切换为内置浏览器搜索。'
  if (/^Exa (搜索失败（HTTP [1-5]\d\d）|搜索超时|未返回可核验的网页来源|连接或响应异常|搜索服务暂不可用)$/.test(message)) return message
  const dataError=message.match(/公开数据请求失败（HTTP ([1-5]\d\d)）/)
  if(dataError)return `公开数据请求失败（HTTP ${dataError[1]}）`
  if (safeToolErrors.has(message)) return message
  if(message.startsWith('前置依赖不能来自后续阶段：'))return '前置依赖不能来自后续阶段'
  if (/^(未找到工作区目录|未找到工作区文件|未找到文件)：/.test(message)) return '未找到指定的工作区文件或目录'
  if (message.startsWith('磁盘文件已移动、删除或无法读取：')) return '磁盘文件已移动、删除或无法读取'
  if (/^第 \d+ 段/.test(message)) return '指定段落无法按当前参数修改，请重新读取工作稿'
  return '工具未能完成调用'
}
