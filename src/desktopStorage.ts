import type {Config, ToolCursor} from './Providers'
import type {ContextMessage,ContextSummary} from './conversationContext'
import type {DocumentComparison, DocumentReviewOutcome} from './documentComparisons'
import type {DesktopWorkspaceBridge, WorkspaceFileReference} from './workspaceFiles'
import type {DocumentDraft, DocumentSource} from './documents'
import type {DesktopImageBridge} from './imageTools'
import {interruptExecution, type ExecutionAttempt} from './execution'
import type {DesktopBrowserBridge} from './browserTools'

export type OfficePdfResult = {pdf: Uint8Array<ArrayBuffer>,pages?:number} | {error: string}
export type OcrExtensionStatus = 'pending' | 'packages' | 'models' | 'ready' | 'failed'
export type PdfWordProgress = {stage: 'prepare'} | {stage: 'save'}
  | {stage: 'download', model: string, percent?: number}
  | {stage: 'recognize', completed: number, total: number}
export type WordCheckpoint = {
  id: string, position: number, cursor: ToolCursor,
  provider: {id: string, base: string, model: string},
  workspace: string | null, basis: string,
}
export type RestoredWordApproval = {checkpoint: WordCheckpoint, decision: boolean | null}

declare global {
  interface Window {
    eiagentDesktop?: {
      taskAlert?:(status:'completed'|'failed',notify:boolean,sound:boolean)=>Promise<void>
      windowControls?: {
        run(action:'state'):Promise<boolean>
        run(action:'toggle'|'minimize'|'close'):Promise<void>
        subscribe(callback:(value:boolean)=>void):()=>void
      }
      updates?:import('./Updates').UpdateBridge
      protectProviderKey(key: string): Promise<string>
      readProviderKey(encrypted: string): Promise<string>
      codex: {
        provider(): Promise<{name:string,base:string,model:string,responses:boolean,encryptedKey?:string}>
        skills(): Promise<{id:number,name:string}[]>
        resource?(skill:{name:string,text:string},path:string):Promise<string>
        skill(id:number): Promise<string>
      }
      previewWordPdf(bytes: ArrayBuffer): Promise<OfficePdfResult>
      previewPresentationPdf(bytes: ArrayBuffer): Promise<OfficePdfResult>
      browser: DesktopBrowserBridge
      wordApproval: {
        read(task: string): Promise<RestoredWordApproval | null>
        save(task: string, checkpoint: WordCheckpoint): Promise<void>
        decide(task: string, id: string, decision: boolean): Promise<boolean>
        clear(task: string, id?: string): Promise<void>
      }
      watchOcrExtension(onStatus: (status: OcrExtensionStatus) => void): () => void
      retryOcrExtension(): Promise<void>
      convertPdfToWord(bytes: ArrayBuffer, name: string, onProgress: (progress: PdfWordProgress) => void):
        Promise<{saved: true} | {canceled: true} | {error: string}>
      workspace: DesktopWorkspaceBridge
      images: DesktopImageBridge
    }
  }
}

export type ReviewedDocument = {file: File, applied: boolean, path?: string, source?: DocumentSource, outcome?: DocumentReviewOutcome}
export type ReviewedFile = {id: string, name: string, outcome: '已保留' | '已撤销' | '已允许写入' | '已拒绝写入'}
export type Message = {
  text: string
  user: boolean
  removedSample?: true
  documentIteration?: boolean
  documentSelection?: {proposalId: string, text: string, original: boolean}
  reviewedDocument?: ReviewedDocument
  reviewedDocuments?: ReviewedDocument[]
  reviewedFiles?: ReviewedFile[]
  attachments?: number[]
  pastedImages?: File[]
  followUps?: ContextMessage[]
  sentFollowUps?: number
  images?: WorkspaceFileReference[]
  workspaceOutputs?: WorkspaceFileReference[]
  paperRecord?:string
  deliveries?: WorkspaceFileReference[]
  replyWorkspace?: string
  stages?: string[]
  reasoning?: string
  executions?: ExecutionAttempt[]
  notice?: string
  working?: boolean
  failed?: boolean
  wordApprovalId?: string
  wordApprovalDone?: string
  contextUsage?: {provider: string, model: string, tokens: number}
  documentComparisons?: DocumentComparison[]
  documentComparisonError?: string
}
export type Task = {id?: string, projectId?:string, projectLabel?:string, projectCurrent?:boolean, projectHidden?:boolean, pinned?:boolean, archived?:boolean, completed?:boolean, lastActivity?:number, named?: boolean, name: string, draft: string, draftImages?: File[], messages: Message[],
  document?: DocumentDraft, contextSummary?: ContextSummary}

type ProjectNotes = Record<string,{text:string,sourceId:string,sourceName:string}>
type StoredConversations = {notes?:ProjectNotes,tasks: Task[], index: number, attachmentIds: string[], version?: 2}

function removeLegacySample(task: Task): Task {
  const [question, answer] = task.messages
  const hasSample = question?.user && question.text === '请整理三个研究中心的睡眠干预结果，并生成一份可以预览的分析报告。' &&
    !answer?.user && answer?.text === '已整理三个研究中心的示例数据。报告对比了基线、第 4 周和第 8 周的睡眠效率变化，并附上研究设计与测量方法。'
  // Document proposals, Word approvals, and context summaries use the original message indices.
  const messages = task.messages.map((message, index): Message => {
    const attachments = message.attachments
    const usesSample = attachments?.length === 2 && attachments[0] === 0 && attachments[1] === 1
    const sampleReply = usesSample && !message.user &&
      message.text === '这里是工作台的示例回复。你可以打开下面的报告，在右侧查看页面并继续提问。'
    if ((hasSample && index < 2) || sampleReply) {
      return {text: '', user: message.user, removedSample: true}
    }
    return attachments ? {...message, attachments: attachments.filter(id => id >= 2).map(id => id - 2)} : message
  })
  const name = hasSample && !task.named && task.name === '多中心睡眠干预研究' ? '新任务' : task.name
  return {...task, name, messages}
}
export type SavedPdf = {id: string, file: File}
export type Conversations = {notes?:ProjectNotes,tasks: Task[], index: number, attachments: SavedPdf[]}

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result)
    operation.onerror = () => reject(operation.error)
  })
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function openConversationStorage() {
  const connection = indexedDB.open('eiagent.conversations', 1)
  connection.onupgradeneeded = () => {
    connection.result.createObjectStore('history')
    connection.result.createObjectStore('pdfs')
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Local storage did not open in time')), 8000)
    connection.onsuccess = () => {
      clearTimeout(timer)
      resolve(connection.result)
    }
    connection.onerror = () => {
      clearTimeout(timer)
      reject(connection.error)
    }
  }).catch(error => {
    connection.onsuccess = () => connection.result.close()
    throw error
  })
  return {
    async readProviders(): Promise<Config | undefined> {
      return request(db.transaction('history').objectStore('history').get('providers'))
    },
    async saveProviders(config: Config): Promise<void> {
      const transaction = db.transaction('history', 'readwrite', {durability: 'strict'})
      transaction.objectStore('history').put(config, 'providers')
      await committed(transaction)
    },
    async saveDraft(id:string,text:string){
      const tx=db.transaction('history','readwrite')
      tx.objectStore('history').put({id,text},'active-draft')
      await committed(tx)
    },
    async read(): Promise<Conversations | undefined> {
      const history=db.transaction('history').objectStore('history')
      const [state,draft]=await Promise.all([
        request<StoredConversations|undefined>(history.get('current')),
        request<{id:string,text:string}|undefined>(history.get('active-draft'))
      ])
      if (!state?.tasks.length) return
      const pdfs = db.transaction('pdfs').objectStore('pdfs')
      const attachments = await Promise.all(state.attachmentIds.map(async id => {
        const file: File = await request(pdfs.get(id))
        if (!(file instanceof File)) throw new Error('Missing saved PDF')
        return {id, file}
      }))
      const savedTasks = state.version === 2 ? state.tasks : state.tasks.map(removeLegacySample)
      const tasks = savedTasks.map(task => ({
        ...task,draft:draft&&task.id===draft.id?draft.text:task.draft,
        messages: task.messages.map(message => {
          if (message.working) {
            const notice = '应用关闭，回复已中断'
            return {...message, working: false, failed: true, notice,
              executions: message.executions?.map(attempt => attempt.status === 'running'
                ? interruptExecution(attempt, notice) : attempt)}
          }
          if (message.failed === undefined && !message.user && message.stages?.length && message.notice && message.notice !== '回复完成') {
            return {...message, failed: true}
          }
          return message
        }),
      }))
      const index = Number.isInteger(state.index) && tasks[state.index] ? state.index : 0
      return {tasks, index, attachments,notes:state.notes}
    },
    async save({tasks, index, attachments,notes}: Conversations): Promise<void> {
      const transaction = db.transaction(['history', 'pdfs'], 'readwrite', {durability: 'strict'})
      const pdfs = transaction.objectStore('pdfs')
      const history = transaction.objectStore('history')
      const attachmentIds = attachments.map(attachment => attachment.id)
      const activeIds = new Set(attachmentIds)
      history.delete('active-draft')
      const prior = history.get('current')
      prior.onsuccess = () => {
        if(prior.result?.tasks?.some((item:Task)=>!item.projectId)){
          history.put(prior.result,'before-workspace-tasks')
          for(const id of prior.result.attachmentIds??[]){
            const copy=pdfs.get(id)
            copy.onsuccess=()=>{if(copy.result)history.put(copy.result,'before-workspace-pdf:'+id)}
          }
        }
        const savedIds = new Set<string>(prior.result?.attachmentIds)
        for (const {id, file} of attachments) {
          if (!savedIds.has(id)) pdfs.put(file, id)
        }
        for (const id of savedIds) {
          if (!activeIds.has(id)) pdfs.delete(id)
        }
        history.put({tasks, index, attachmentIds, notes, version: 2} satisfies StoredConversations, 'current')
      }
      await committed(transaction)
    },
  }
}

export type ConversationStorage = Awaited<ReturnType<typeof openConversationStorage>>
