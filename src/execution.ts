import type {ToolName} from './toolAccess'

export type ToolExecution = {
  id: string
  name?: ToolName
  status: 'waiting' | 'running' | 'succeeded' | 'rejected' | 'failed' | 'interrupted'
  startedAt: number
  finishedAt?: number
  reason?: string
}

export type ExecutionAttempt = {
  startedAt: number
  status: 'running' | 'completed' | 'failed' | 'interrupted'
  stage: string
  tools: ToolExecution[]
}

export const toolExecutionLabels: Record<ToolExecution['status'], string> = {
  waiting: '等待确认', running: '执行中', succeeded: '成功',
  rejected: '已拒绝', failed: '失败', interrupted: '已中断',
}

export const attemptLabels: Record<ExecutionAttempt['status'], string> = {
  running: '进行中', completed: '完成', failed: '失败', interrupted: '已中断',
}

export function recordTool(attempt: ExecutionAttempt, execution: ToolExecution): ExecutionAttempt {
  const prior = attempt.tools.find(item => item.id === execution.id)
  if (!prior) return {...attempt, tools: [...attempt.tools, execution]}
  if (prior.status === execution.status) return attempt
  const next = {...execution, startedAt: prior.startedAt}
  return {...attempt, tools: attempt.tools.map(item => item === prior ? next : item)}
}

export function interruptExecution(attempt: ExecutionAttempt, stage: string, finishedAt?: number): ExecutionAttempt {
  return {...attempt, status: 'interrupted', stage, tools: attempt.tools.map(tool =>
    tool.status === 'running' || tool.status === 'waiting'
      ? {...tool, status: 'interrupted', reason: stage, finishedAt}
      : tool)}
}

// Error messages from the OS, document contents and remote services may contain input data.
const safeToolErrors = new Set([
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

export function toolFailureReason(error: unknown): string {
  if (error instanceof SyntaxError) return '无法解析工具参数或返回数据'
  if (error instanceof DOMException && error.name === 'TimeoutError') return '工具执行超时'
  const message = error instanceof Error ? error.message : ''
  if (safeToolErrors.has(message)) return message
  if (/^(未找到工作区目录|未找到工作区文件|未找到文件)：/.test(message)) return '未找到指定的工作区文件或目录'
  if (message.startsWith('磁盘文件已移动、删除或无法读取：')) return '磁盘文件已移动、删除或无法读取'
  if (/^第 \d+ 段/.test(message)) return '指定段落无法按当前参数修改，请重新读取工作稿'
  return '工具未能完成调用'
}
