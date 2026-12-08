import type {Config} from './Providers'
import type {DesktopWorkspaceBridge} from './workspaceFiles'
import type {DocumentDraft, DocumentSource} from './documents'
import type {DesktopImageBridge} from './imageTools'

export type WordPdfResult = {pdf: Uint8Array<ArrayBuffer>} | {error: string}

declare global {
  interface Window {
    eiagentDesktop?: {
      protectProviderKey(key: string): Promise<string>
      readProviderKey(encrypted: string): Promise<string>
      previewWordPdf(bytes: ArrayBuffer): Promise<WordPdfResult>
      workspace: DesktopWorkspaceBridge
      images: DesktopImageBridge
    }
  }
}

export type ReviewedDocument = {file: File, applied: boolean, path?: string, source?: DocumentSource}
export type Message = {
  text: string
  user: boolean
  documentIteration?: boolean
  reviewedDocument?: ReviewedDocument
  reviewedDocuments?: ReviewedDocument[]
  attachments?: number[]
  pastedImages?: File[]
  images?: {workspace:string, path:string}[]
  stages?: string[]
  notice?: string
  working?: boolean
  failed?: boolean
}
export type Task = {id?: string, named?: boolean, name: string, draft: string, draftImages?: File[], messages: Message[], document?: DocumentDraft}

type StoredConversations = {tasks: Task[], index: number, attachmentIds: string[]}
export type SavedPdf = {id: string, file: File}
export type Conversations = {tasks: Task[], index: number, attachments: SavedPdf[]}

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
    async read(): Promise<Conversations | undefined> {
      const state: StoredConversations | undefined = await request(db.transaction('history').objectStore('history').get('current'))
      if (!state?.tasks.length) return
      const pdfs = db.transaction('pdfs').objectStore('pdfs')
      const attachments = await Promise.all(state.attachmentIds.map(async id => {
        const file: File = await request(pdfs.get(id))
        if (!(file instanceof File)) throw new Error('Missing saved PDF')
        return {id, file}
      }))
      const tasks = state.tasks.map(task => ({
        ...task,
        messages: task.messages.map(message => {
          if (message.working) return {...message, working: false, failed: true, notice: '应用关闭，回复已中断'}
          if (message.failed === undefined && !message.user && message.stages?.length && message.notice && message.notice !== '回复完成') {
            return {...message, failed: true}
          }
          return message
        }),
      }))
      const index = Number.isInteger(state.index) && tasks[state.index] ? state.index : 0
      return {tasks, index, attachments}
    },
    async save({tasks, index, attachments}: Conversations): Promise<void> {
      const transaction = db.transaction(['history', 'pdfs'], 'readwrite', {durability: 'strict'})
      const pdfs = transaction.objectStore('pdfs')
      const history = transaction.objectStore('history')
      const attachmentIds = attachments.map(attachment => attachment.id)
      const activeIds = new Set(attachmentIds)
      const prior = history.get('current')
      prior.onsuccess = () => {
        const savedIds = new Set<string>(prior.result?.attachmentIds)
        for (const {id, file} of attachments) {
          if (!savedIds.has(id)) pdfs.put(file, id)
        }
        for (const id of savedIds) {
          if (!activeIds.has(id)) pdfs.delete(id)
        }
        history.put({tasks, index, attachmentIds}, 'current')
      }
      await committed(transaction)
    },
  }
}

export type ConversationStorage = Awaited<ReturnType<typeof openConversationStorage>>
