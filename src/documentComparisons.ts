import {workspaceFile,workspaceRelativePath,type WorkspaceDirectory} from './workspaceFiles'
import {blankWordDocument} from './documents'

export type DocumentReviewOutcome = 'accepted' | 'partial' | 'rejected'
export type ComparisonReview = {
  outcome: DocumentReviewOutcome | 'viewed',
  decisions: Record<string, 'accepted' | 'rejected'>,
}
export type DocumentComparison = {id: string, path: string, before?: File, after: File, reviewed?: boolean,
  review?: ComparisonReview, finalOutcome?: DocumentReviewOutcome}

const documentExtension = /\.(docx|md|pdf)$/i
const ignoredDirectories = new Set(['.git','.eiagent','node_modules','__pycache__'])

export function documentFormat(path: string) {
  return path.match(documentExtension)?.[1].toLowerCase()
}

export function isComparableDocument(path: string) {
  return Boolean(documentFormat(path)) && !path.split('/').at(-1)?.startsWith('~$')
}

export type DocumentSnapshot = Map<string, {file: File, digest: string}>

async function snapshotFile(file: File) {
  const bytes = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return {file, digest: new Uint8Array(digest).join(',')}
}

export async function captureDocuments(workspace: WorkspaceDirectory, signal: AbortSignal, paths?: Iterable<string>) {
  const files: DocumentSnapshot = new Map()
  if (paths) {
    for(const path of paths){
      signal.throwIfAborted()
      const file = await workspaceFile(workspace,path)
      if (file) files.set(path,await snapshotFile(file))
    }
    return files
  }
  async function walk(directory: WorkspaceDirectory, prefix: string) {
    signal.throwIfAborted()
    for await (const entry of directory.values()) {
      signal.throwIfAborted()
      const name = prefix+entry.name
      if (entry.kind==='directory') {
        if (!ignoredDirectories.has(entry.name)) await walk(entry,name+'/')
      } else if (isComparableDocument(name)) {
        const file = await entry.getFile(true).catch(()=>undefined)
        if(file) files.set(name,await snapshotFile(file))
      }
    }
  }
  await walk(workspace,'')
  return files
}

export function documentPaths(value: unknown) {
  const sources = new Map<string,string>()
  if(value===undefined)return sources
  if(!Array.isArray(value))throw Error('document_versions 必须是文档路径数组')
  for(const pair of value){
    const from=workspaceRelativePath(pair?.before_path)
    const to=workspaceRelativePath(pair?.after_path)
    if(!isComparableDocument(from)||!isComparableDocument(to))throw Error('请提供 Word、Markdown 或 PDF 的工作区路径')
    if(sources.has(to))throw Error('同一输出文件只能指定一份原稿：'+to)
    sources.set(to,from)
  }
  return sources
}

export function newDocumentPaths(value:unknown, sources:Map<string,string>){
  if(value===undefined)return new Set<string>()
  if(!Array.isArray(value))throw Error('new_documents 必须是文档路径数组')
  const paths=new Set(value.map(workspaceRelativePath))
  for(const path of paths){
    if(!isComparableDocument(path)||sources.has(path))throw Error('请为该文档选择一种来源：'+path)
  }
  return paths
}

export function verifyDocumentPaths(before:DocumentSnapshot,sources:Map<string,string>,created:Set<string>){
  for(const [output,input] of sources){
    if(!before.has(input))throw Error('迭代开始前未找到原稿：'+input+' → '+output)
  }
  for(const path of created){
    if(before.has(path))throw Error('此文档已有原稿，不能标记为新建：'+path)
  }
}

export async function documentComparisons(before:DocumentSnapshot,after:DocumentSnapshot,sources:Map<string,string>,
  created:Set<string>,observed:Set<string>){
  const comparisons: DocumentComparison[] = []
  for(const [path,output] of after){
    const previous=before.get(path)
    if(previous?.digest===output.digest)continue
    if(created.has(path)){
      if(documentFormat(path)==='docx')comparisons.push({id:crypto.randomUUID(),path,
        before:await blankWordDocument('生成前（空白）.docx'),after:output.file})
      continue
    }
    const input=sources.get(path)
    const candidates=[...observed].filter(candidate=>before.has(candidate)&&documentFormat(candidate)===documentFormat(path))
    const original=input?before.get(input)?.file:previous?.file??(candidates.length===1?before.get(candidates[0])?.file:undefined)
    comparisons.push({id:crypto.randomUUID(),path,before:original,after:output.file})
  }
  return comparisons
}
