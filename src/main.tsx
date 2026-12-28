import {Updates} from './Updates'
import {RunMonitor,QuickMenu} from './WorkbenchControls'
import {TaskResults} from './TaskResults'
import {ResearchGraph,ReviewFailure,ProjectSettings,modes as projectModes} from './StudyPanel'
import {restoreGraph,reviewLimit,revise,type Graph} from './researchGraph'
import {checkInputs} from './paper'
import type {AgentControl,AgentState,Artifact} from './subagent'
import {Flow} from './flow'
type FlowView={children?:Map<string,AgentControl>,position:number,flow:Flow,plan:Flow['plan'],request:Flow['request']}
import {labels,policy,withBrowserAccess,writeOutput,type Access,type SearchMode,type ToolName,type OutputFile} from './toolAccess'
import {WebReader} from './WebReader'
import {isBrowserTool,type BrowserPage} from './browserTools'
import {CopyReply,ReplyMarkdown as MarkdownReply} from './ReplyMarkdown'
import {indexReplyFiles} from './replyFileLinks'
import {AgentDetail,ReplyActivity,useActivityFields} from './ReplyActivity'
import {reviewFailure,type ReviewIssue,interruptExecution,recordSummary,recordTool,recordUsage,type ExecutionAttempt,type ToolExecution} from './execution'
import {compactReplyContext,estimateReplyContext,modelContextWindow,ModelControls,persistConfig,Providers,readConfig,requestReply,type Config} from './Providers'
import {ContextUsage} from './ContextUsage'
import {estimateMessageTokens,type ContextMessage} from './conversationContext'
import {captureDocuments,documentComparisons,documentFormat,documentPaths,isComparableDocument,newDocumentPaths,verifyDocumentPaths,type ComparisonReview,type DocumentComparison,type DocumentReviewOutcome,type DocumentSnapshot} from './documentComparisons'
import React,{Fragment,useLayoutEffect,useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Panel,PanelGroup,PanelResizeHandle} from 'react-resizable-panels'
import {Minus,Copy,Maximize2,Minimize2,Activity,ArrowUp,ArrowUpRight,BookOpen,ChevronDown,ChevronRight,Columns3,FileText,Folder,FolderOpen,Layers3,MessageSquare,Search,PanelLeftClose,Paperclip,Pencil,Plus,RefreshCw,Settings,Square,Trash2,X} from 'lucide-react'
import {readPreview,resolvePreview,savePreview,type PreviewBookmark} from './previewSession'
import {Reader,type ReadingPosition} from './Reader'
import {WorkspaceTree} from './WorkspaceTree'
import {FilePreview} from './FilePreview'
import {PreviewTabs} from './PreviewTabs'
import type {Zoom} from './PreviewZoom'
import {ownerOf,reusable} from './taskOwnership'
import {desktopDirectory,uploadedDirectory,workspaceFile,workspaceFileEntry,workspaceIdentity,workspaceRelativePath,type AgentMemory,type WorkspaceDirectory,type WorkspaceFile,type WorkspaceFileReference,type WorkspaceImportKind} from './workspaceFiles'
import {openConversationStorage,type Conversations,type ConversationStorage,type Message,type RestoredWordApproval,type ReviewedDocument,type ReviewedFile,type SavedPdf,type Task,type WordCheckpoint} from './desktopStorage'
import {defaultVisibility,useWorkspaceLayout} from './workspaceLayout'
import {TaskDialog} from './TaskDialog'
import {DocumentIteration} from './DocumentIteration'
import {ChatImages, clipboardImages} from './ChatImages'
import {generateImages,type ImageConfig} from './imageTools'
import {isOfficeTool,isOfficeWrite,type OfficeProposal} from './officeTools'
import {activateDocument,describeDocument,documentPreviewSource,documentRevision,latestDocumentWork,type DocumentAccess,type DocumentDraft,type DocumentProposal,type DocumentSource} from './documents'
import './style.css'
import './scrollbars.css'
import './workbench.css'

type Item={name:string,url:string,web?:boolean,partition?:string,source?:WorkspaceFile,workspacePath?:string,attachment?:SavedPdf,documentTask?:string,
  chatImage?:{file:File,task:string},officeDraft?: {id:string, task:string, workspace:string}}
type WorkspaceTask = Task & {id: string, projectId:string}
type TextEdit = {owner:string,id:string,file:OutputFile,text:string,revision:string,position:number}
type OfficeEdit = OfficeProposal & {owner:string,workspace:string,desktopId:string,position:number}

function recordWorkspaceOutputs(message:Message, files:WorkspaceFileReference[]):Message {
  if(!files.length)return message
  const outputs=new Map([...message.workspaceOutputs??[],...files].map(file=>[file.workspace+'\0'+file.path,file]))
  return {...message,workspaceOutputs:[...outputs.values()]}
}

function recordDelivery(message:Message,files:WorkspaceFileReference[]){
  if(!files.length)return message
  return {...recordWorkspaceOutputs(message,files),deliveries:[...message.deliveries??[],...files]}
}

function conversationMessages(messages: Message[]): ContextMessage[] {
  const history:ContextMessage[]=[]
  for(const message of messages){
    if(message.followUps)history.push(...message.followUps.slice(0,message.sentFollowUps))
    if(!message.text&&!message.pastedImages?.length)continue
    history.push({
      role:message.user?'user':'assistant',pastedImages:message.pastedImages,
      content:message.documentIteration?'请用文档工具处理以下要求。参考文件用 read_text 按路径读取，优先使用工作区相对路径。只有明确指定另一份文件作为底稿时才切换工作稿。工作区内先确认目标，再用 open_document 切换。已有工作稿时先读取再编辑。修改多份文件时逐份打开、读取并生成建议，全部处理后再回复。各文件的建议独立保留，无需等待用户审阅才切换。需要引用切换前的工作稿时，使用 read_document 并设置 previous 为 true。\n'+message.text:message.text,
    })
  }
  return history
}

async function outputRevision(file:OutputFile) {
  return fileRevision(await file.getFile())
}
async function fileRevision(file:File) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())).join(',')
}
const panes=['文件','对话','预览']
function Mark(){return <span className="mark"><Activity size={21}/></span>}
function newTask(projectId='temporary',projectLabel?:string): WorkspaceTask {
  return {projectId,projectLabel,id: crypto.randomUUID(), name: '新任务', draft: '', messages: []}
}
function attachedPdf(attachment:SavedPdf):Item{
  return {name:attachment.file.name,url:URL.createObjectURL(attachment.file),attachment}
}
function clearSummaryCache(tasks:WorkspaceTask[]) {
  return tasks.map(task=>{
    if(!task.contextSummary)return task
    const {contextSummary,...rest}=task
    return rest
  })
}

function MemoryControl({count,busy,clear,notice}:{
  count:number,busy:boolean,clear:()=>void,notice:string
}){
  const [confirming,setConfirming]=useState(false)
  const temporary=Boolean(window.eiagentDesktop?.workspace.clearTemporary)
  return <div className="preferenceRow">
    <div>
      <strong>{temporary?'会话摘要与临时文件':'全局记忆缓存'}</strong>
      <p className="settingsHint">本机共 {count} 条会话摘要。{temporary?'清理会删除所有临时任务目录，保留聊天记录、聊天附件、原文件和正式工作空间。':'保留聊天原文、附件、项目记忆和 .agent 文件。'}</p>
      {confirming&&<p role="alert">{temporary?'确认清理所有摘要和临时任务目录？输入副本、中间文件和未下载的交付文件都将永久删除。请先另存需要的文件。':'清理所有项目的本机摘要？下次对话会重新使用历史原文，可能增加 Token 用量。'}</p>}
      {notice&&<p role="status">{notice}</p>}
    </div>
    {confirming?<div>
      <button type="button" onClick={()=>setConfirming(false)}>取消</button>
      <button type="button" disabled={busy||(!count&&!temporary)} style={{color:'var(--error-text)'}}
        onClick={()=>{setConfirming(false);clear()}}>确认清理</button>
    </div>:<button type="button" disabled={busy||(!count&&!temporary)} onClick={()=>setConfirming(true)}>清理缓存</button>}
  </div>
}

function onlyDraftChanged(before:WorkspaceTask,after:WorkspaceTask){
  const keys=new Set([...Object.keys(before),...Object.keys(after)] as (keyof WorkspaceTask)[])
  for(const key of keys)if(key!=='draft'&&before[key]!==after[key])return false
  return true
}

const ReplyMarkdown=React.memo(MarkdownReply)

// Keep cached replies clickable with the current workspace and tabs.
function useEventHandler<T extends unknown[],R>(callback:(...args:T)=>R){
  const current=useRef(callback)
  useLayoutEffect(()=>{current.current=callback})
  return useCallback((...args:T)=>current.current(...args),[])
}

function WindowControls(){
  const controls=window.eiagentDesktop?.windowControls
  const [maximized,setMaximized]=useState(false)
  useEffect(()=>{
    if(!controls)return
    const unsubscribe=controls.subscribe(setMaximized)
    void controls.run('state').then(setMaximized)
    return unsubscribe
  },[controls])
  if(!controls)return null
  const label=maximized?'还原窗口':'最大化窗口'
  return <div className="windowControls">
    <button aria-label="最小化窗口" title="最小化" onClick={()=>controls.run('minimize')}><Minus/></button>
    <button aria-label={label} title={label} onClick={()=>controls.run('toggle')}>{maximized?<Copy/>:<Square/>}</button>
    <button aria-label="关闭窗口" title="关闭" onClick={()=>controls.run('close')}><X/></button>
  </div>
}

function App({storage,restored,initialConfig,wordApprovals,restoreFailed=false}:{
  storage?:ConversationStorage,restored?:Conversations,initialConfig?:Config,
  wordApprovals?:Map<string,RestoredWordApproval>,restoreFailed?:boolean
}){
  const [tasks,setTasks]=useState<WorkspaceTask[]>(() => (restored?.tasks ?? [newTask()]).map(task => ({
    ...task, projectId:ownerOf(task), id: task.id ?? crypto.randomUUID(),
  })))
  const [index,setIndex]=useState(restored?.index??0)
  const task=tasks[index]
  const project=task.projectId
  const [notes,setNotes]=useState<NonNullable<Conversations['notes']>>(restored?.notes??{})
  const [noteDraft,setNoteDraft]=useState<string>()
  const [tasksOpen,setTasksOpen]=useState(true)
  const [importOpen,setImportOpen]=useState(false)
  const [searchOpen,setSearchOpen]=useState(false)
  const [taskQuery,setTaskQuery]=useState('')
  const [archiveView,setArchiveView]=useState(false)
  const scenes=useRef(new Map<string,{id:string,tabs:number[],active:number,folder:boolean,revision?:number}>())
  const directories=useRef(new Map<string,WorkspaceDirectory>())
  const workspacePolicies=useRef(new WeakMap<WorkspaceDirectory,Access>())
  const revisionCounter=useRef(0)
  const labelsByProject=new Map<string,string>([['temporary','临时对话']])
  for(const item of tasks){
    if(item.projectId!=='temporary'&&!item.projectHidden)labelsByProject.set(item.projectId,item.projectLabel??'历史项目 · '+item.projectId.slice(0,8))
  }
  const documents=useRef(new Map(tasks.map(item=>[item.id,item.document])))
  const documentInput=useRef<HTMLInputElement>(null)
  const [documentError,setDocumentError]=useState('')
  const savingDocuments=useRef(new Set<DocumentProposal>())
  const textEdits=useRef(new Map<string,TextEdit[]>())
  const [officeEdits,setOfficeEdits]=useState<Record<string,OfficeEdit[]>>({})
  const officeRuns=useRef(new Set<AbortController>())
  const officeWorkspace=window.eiagentDesktop?.workspace
  const officeBridge=officeWorkspace?.office
  const officeDecision=useRef(false)
  const [savingOfficeEdit,setSavingOfficeEdit]=useState(false)
  const [,refreshTextEdits]=useState(0)
  const [savingTextEdit,setSavingTextEdit]=useState(false)
  const textSaveInProgress=useRef(false)
  const [iterationOpen,setIterationOpen]=useState(false)
  const [reviewedEntry,setReviewedEntry]=useState<ReviewedDocument>()
  const [selectedProposal,setSelectedProposal]=useState<DocumentProposal>()
  const [selectedComparison,setSelectedComparison]=useState<DocumentComparison>()
  const {visible:columns,setVisible,sizes,remember,reset,revision}=useWorkspaceLayout()
  const [width,setWidth]=useState(window.innerWidth)
  const [activePane,setActivePane]=useState(1)
  useEffect(()=>{
    const resize=()=>setWidth(window.innerWidth)
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[])
  const compact=width<820
  const visible=compact?columns.map((_,i)=>i===activePane):columns
  const [menu,setMenu]=useState(false),[folder,setFolder]=useState(true)
  const browserBridge=window.eiagentDesktop?.browser
  const activity=useActivityFields()
  const [theme,setTheme]=useState<'warm'|'night'|'white'>(()=>{
    try { const saved=localStorage.getItem('eiagent.theme');return saved==='night'||saved==='white'?saved:'warm' }
    catch { return 'warm' }
  })
  React.useLayoutEffect(()=>{
    document.documentElement.dataset.theme=theme
    try { localStorage.setItem('eiagent.theme',theme) } catch { /* Keep the choice in this window. */ }
  },[theme])
  const [searchMode,setSearchMode]=useState<SearchMode>(()=>{
    try { if(browserBridge&&localStorage.getItem('eiagent.searchMode')==='browser')return 'browser' }
    catch { /* Use the default when preferences are unavailable. */ }
    return 'provider'
  })
  const [reviewRounds,setReviewRounds]=useState(()=>{
    try{return reviewLimit(Number(localStorage.getItem('eiagent.reviewRounds')))}catch{return 2}
  })
  useEffect(()=>{
    try{localStorage.setItem('eiagent.reviewRounds',String(reviewRounds))}catch{ /* Session only. */ }
  },[reviewRounds])
  const [alerts,setAlerts]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem('eiagent.taskAlerts')??'{}')
      return {notify:saved?.notify!==false,sound:saved?.sound!==false}
    }catch{return {notify:true,sound:true}}
  })
  const liveAlerts=useRef(alerts)
  React.useLayoutEffect(()=>{
    liveAlerts.current=alerts
    try{localStorage.setItem('eiagent.taskAlerts',JSON.stringify(alerts))}catch{ /* Session only. */ }
  },[alerts])
  const liveSearchMode=useRef(searchMode)
  React.useLayoutEffect(()=>{
    liveSearchMode.current=searchMode
    if(browserBridge)try { localStorage.setItem('eiagent.searchMode',searchMode) } catch { /* Keep the choice in this window. */ }
  },[browserBridge,searchMode])
  const [taskAction,setTaskAction]=useState<{action:'rename'|'delete',id:string}>()
  const actionTask=tasks.find(item=>item.id===taskAction?.id)
  const [tabs,setTabs]=useState<number[]>([]),[active,setActive]=useState(-1)
  type BrowserScope={task:string,tab:number,page:BrowserPage,shared:boolean,revoked?:boolean,targetLabels:Map<string,string>,lifetime:AbortController}
  const browserScope=useRef<BrowserScope|undefined>(undefined)
  const browserReady=useRef(new Map<number,{task:string,loaded:(url:string)=>void,failed:(message:string)=>void}>())
  const [browserShared,setBrowserShared]=useState(false)
  const replaceBrowserScope=useCallback((scope?:BrowserScope)=>{
    const previous=browserScope.current
    browserScope.current=scope
    previous?.lifetime.abort()
    setBrowserShared(scope?.shared??false)
  },[])
  const reportBrowserPage=useCallback((page?:BrowserPage,url?:string)=>{
    replaceBrowserScope(page?{task:task.id,tab:active,page,shared:false,targetLabels:new Map(),lifetime:new AbortController()}:undefined)
    const waiting=browserReady.current.get(active)
    if(page&&url&&waiting?.task===task.id)waiting.loaded(url)
  },[task.id,active,replaceBrowserScope])
  const reportBrowserFailure=useCallback(()=>{
    const waiting=browserReady.current.get(active)
    if(waiting?.task===task.id)waiting.failed('内置浏览器未能加载搜索页，请检查网络或重试。')
  },[task.id,active])
  const previewVisible=visible[2]
  React.useLayoutEffect(()=>{
    for(const [tab,waiting] of browserReady.current){
      if(!previewVisible||tab!==active||waiting.task!==task.id)waiting.failed('已离开搜索页，请重新发起搜索。')
    }
  },[previewVisible,active,task.id])
  function setBrowserSharing(scope:BrowserScope,shared:boolean){
    if(browserScope.current!==scope)throw Error('当前网页已切换，请重新请求共享。')
    replaceBrowserScope({...scope,shared,revoked:!shared,targetLabels:shared?scope.targetLabels:new Map(),lifetime:new AbortController()})
  }
  const readingPositions=useRef<Record<number,ReadingPosition>>({})
  const fileZooms=useRef<Record<number,Zoom>>({})
  const [files,setFiles]=useState<(Item|undefined)[]>(()=>restored?.attachments.map(attachedPdf)??[])
  const [storageError,setStorageError]=useState(restoreFailed?'无法读取本地对话记录，本次对话暂不保存。':'')
  const wordApproval=window.eiagentDesktop?.wordApproval
  const [cacheNotice,setCacheNotice]=useState('')
  const [clearingCache,setClearingCache]=useState(false)
  const pendingClear=useRef<WorkspaceTask[]|null>(null)
  const pendingWordSaves=useRef(new Map<string,{id:string,position:number,confirm:(saved:Promise<boolean>)=>void}>())
  const previousSave=useRef<{tasks:WorkspaceTask[],index:number,files:typeof files,notes:typeof notes}|undefined>(undefined)
  const clearedWordApprovals=useRef(new Set<string>())
  useEffect(()=>{
    if(!storage||restoreFailed)return
    const priorState=previousSave.current
    previousSave.current={tasks,index,files,notes}
    // A typed character changes just one scalar. Never defer document approvals or attachments.
    if(priorState&&priorState.index===index&&priorState.files===files&&priorState.notes===notes
      &&priorState.tasks.length===tasks.length&&priorState.tasks[index]?.draft!==task.draft
      &&tasks.every((item,i)=>i===index?onlyDraftChanged(priorState.tasks[i],item):item===priorState.tasks[i])){
      let active=true
      void storage.saveDraft(task.id,task.draft).catch(()=>{if(active)setStorageError('草稿保存失败。')})
      return ()=>{active=false}
    }
    const attachments:SavedPdf[]=[]
    const indices=new Map<number,number>()
    files.forEach((file,i)=>{
      const attachment=file?.attachment
      if(!attachment)return
      indices.set(i,attachments.length)
      attachments.push(attachment)
    })
    const savedTasks=tasks.map(task=>({...task,projectCurrent:task.projectId===project?task.id===tasks[index].id:task.projectCurrent,messages:task.messages.map(message=>message.attachments
      ? {...message,attachments:message.attachments.flatMap(id=>indices.has(id)?[indices.get(id)!]:[])}
      : message)}))
    let active=true
    const saved=storage.save({tasks:savedTasks,index,attachments,notes})
    const previous=pendingClear.current
    if(previous && !savedTasks.some(item=>item.contextSummary)){
      pendingClear.current=null
      void saved.then(()=>{
        setClearingCache(false)
        setCacheNotice(window.eiagentDesktop?.workspace.clearTemporary?'已清理本机会话摘要和临时任务目录。':'已清理本机会话摘要。')
      },()=>{
        // Restore only the affected summaries, not unrelated edits made during the save.
        const prior=new Map(previous.map(item=>[item.id,item]))
        setTasks(items=>items.map(item=>{
          const old=prior.get(item.id)
          return old?.contextSummary&&!item.contextSummary&&old.messages===item.messages
            ? {...item,contextSummary:old.contextSummary}:item
        }))
        setClearingCache(false)
        setCacheNotice('清理失败，请检查本地存储后重试。')
      })
    }
    for(const task of savedTasks){
      const pending=pendingWordSaves.current.get(task.id)
      if(!pending||task.messages[pending.position]?.wordApprovalId!==pending.id)continue
      pendingWordSaves.current.delete(task.id)
      pending.confirm(saved.then(()=>true,()=>false))
    }
    void saved.then(
      ()=>{
        if(active)setStorageError('')
        for(const task of savedTasks)for(const message of task.messages){
          const id=message.wordApprovalDone
          if(!wordApproval||!id||clearedWordApprovals.current.has(id))continue
          clearedWordApprovals.current.add(id)
          void wordApproval.clear(task.id,id).catch(()=>{clearedWordApprovals.current.delete(id)})
        }
      },
      ()=>{if(active)setStorageError('本地对话保存失败。')},
    )
    return ()=>{active=false}
  },[storage,restoreFailed,tasks,index,files,wordApproval,notes])
  const [workspace,setWorkspace]=useState<{directory:WorkspaceDirectory,revision:number}>()
  const previewReady=useRef(new Set<string>())
  const queuePreviewSave=useRef<(immediate?:boolean)=>void>(()=>{})
  const [workspaceError,setWorkspaceError]=useState('')
  const [memoryWarning,setMemoryWarning]=useState('')
  const memoryRoot=useRef<string|undefined>(undefined)
  function syncMemory(directory:WorkspaceDirectory|undefined, key:string, entry?:AgentMemory){
    const id=directory?.desktopId
    if(!id||!directory||workspaceIdentity(directory)!==key)return
    void window.eiagentDesktop?.workspace.saveMemory?.(id,entry).catch(()=>{
      if(memoryRoot.current===id)setMemoryWarning('无法同步 .agent，请检查目录权限。本机记录不受影响。')
    })
  }
  const [choosingWorkspace,setChoosingWorkspace]=useState(false)
  const [importingWorkspace,setImportingWorkspace]=useState(false)
  // Re-resolve relative paths through the authorized directory, never an old file handle.
  React.useLayoutEffect(()=>{
    const directory=workspace?.directory
    const identity=directory?.identity
    if(!workspace||!directory?.desktopId||!identity||identity!==project)return
    if(!previewReady.current.has(identity)){
      const bookmarks=readPreview(identity)
      if(bookmarks.length&&!tabs.length){
        let cancelled=false
        void resolvePreview(directory,bookmarks).then(entries=>{
          if(cancelled||currentRights.current.workspace!==directory)return
          previewReady.current.add(identity)
          const next=[...files]
          const opened:number[]=[]
          const missing:string[]=[]
          let selected=-1
          for(const entry of entries){
            if(!entry.source){missing.push(entry.path);continue}
            const id=next.length
            next.push({name:entry.source.name,source:entry.source,url:'',workspacePath:workspace.revision+'/'+entry.path})
            opened.push(id)
            if(entry.active)selected=id
            if(entry.reading)readingPositions.current[id]=entry.reading
            if(entry.zoom)fileZooms.current[id]=entry.zoom
          }
          if(missing.length)setWorkspaceError('无法恢复预览，文件已移动、删除或不可读：'+missing.join('、'))
          setFiles(next)
          setTabs(opened)
          setActive(selected>=0?selected:opened.at(-1)??-1)
        })
        return ()=>{cancelled=true}
      }
      previewReady.current.add(identity)
    }
    let timer:number|undefined
    function persist(){
      window.clearTimeout(timer)
      timer=undefined
      const bookmarks:PreviewBookmark[]=[]
      const prefix=workspace!.revision+'/'
      for(const id of tabs){
        const path=files[id]?.workspacePath
        if(path?.startsWith(prefix))bookmarks.push({path:path.slice(prefix.length),active:id===active,
          reading:readingPositions.current[id],zoom:fileZooms.current[id]})
      }
      savePreview(identity!,bookmarks)
    }
    persist()
    queuePreviewSave.current=immediate=>{
      if(immediate)return persist()
      window.clearTimeout(timer)
      timer=window.setTimeout(persist,180)
    }
    window.addEventListener('pagehide',persist)
    return ()=>{
      window.removeEventListener('pagehide',persist)
      if(timer!==undefined)persist()
      queuePreviewSave.current=()=>{}
    }
  },[workspace,project,tabs,files,active])
  const [workspaceImportKind,setWorkspaceImportKind]=useState<WorkspaceImportKind>('mixed')
  const [workspaceImportNotice,setWorkspaceImportNotice]=useState('')
  const [workspaceTreeVersion,setWorkspaceTreeVersion]=useState(0)
  const [workspaceReveal,setWorkspaceReveal]=useState<{path:string}>()
  const [documentPreviewVersion,setDocumentPreviewVersion]=useState(0)
  const documentPreviewPaths=useRef<string[]>([])
  const refreshWorkspace=useCallback((revision:number, paths:string[] | null)=>{
    setWorkspaceTreeVersion(version=>version+1)
    const affected=(currentPath:string)=>!paths||paths.some(path=>{
      const changed=path.toLowerCase(), current=currentPath.toLowerCase()
      return current===changed||current.startsWith(changed+'/')
    })
    if(documentPreviewPaths.current.some(affected))setDocumentPreviewVersion(version=>version+1)
    const prefix=revision+'/'
    setFiles(items=>{
      let updated=false
      const next=items.map(item=>{
        if(!item?.source||!item.workspacePath?.startsWith(prefix))return item
        const currentPath=item.workspacePath.slice(prefix.length)
        if(!affected(currentPath))return item
        updated=true
        return {...item,source:{...item.source}}
      })
      return updated?next:items
    })
  },[])
  useEffect(()=>{
    const id=workspace?.directory.desktopId
    const revision=workspace?.revision
    if(!id||revision===undefined)return
    return window.eiagentDesktop?.workspace.onChanged((changedId,paths)=>{
      if(changedId===id)refreshWorkspace(revision,paths)
    })
  },[workspace,refreshWorkspace])
  const workspaceSelected=useRef(false)
  const [restorationDone,setWorkspaceReady]=useState(!window.eiagentDesktop)
  const [temporaryVersion,setTemporaryVersion]=useState(0)
  const [temporaryOwner,setTemporaryOwner]=useState<string>()
  const temporary=project==='temporary'&&Boolean(window.eiagentDesktop?.workspace.temporary)
  const workspaceReady=restorationDone&&!clearingCache&&(!temporary||temporaryOwner===task.id)
  const imageBridge=window.eiagentDesktop?.images
  const imageConfig=useRef<ImageConfig>(undefined)
  const [imageError,setImageError]=useState('')
  const imageRuns=useRef(new Set<AbortController>())
  useEffect(()=>{
    let mounted=true
    void imageBridge?.load().then(config=>{
      if(mounted&&!imageConfig.current)imageConfig.current=config
    }).catch(()=>{})
    return ()=>{mounted=false}
  },[imageBridge])
  const [rights,setRights]=useState<Access>(()=>policy("全部同意"))
  const currentRights=useRef(rights)
  const applyRights=useCallback((next:Access)=>{
    if(next.workspace!==currentRights.current.workspace||next.mode!==currentRights.current.mode){
      for(const run of imageRuns.current)run.abort()
      for(const run of officeRuns.current)run.abort()
    }
    if(next.workspace&&next.workspace===currentRights.current.workspace){
      if(!next.output)workspacePolicies.current.set(next.workspace,next)
      else workspacePolicies.current.delete(next.workspace)
    }
    currentRights.current=next
    setRights(next)
  },[])
  const [permissionError,setPermissionError]=useState('')
  async function selectOutput(){
    try{
      const picker=window as unknown as {showSaveFilePicker:(opts:unknown)=>Promise<OutputFile>}
      const output=await picker.showSaveFilePicker({suggestedName:'研究笔记.txt'})
      if(rights!==currentRights.current)return
      applyRights(policy(rights.mode,rights.workspace,output))
      setPermissionError('')
    }catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setPermissionError('此环境无法选择可写文件')}
  }
  type Approval={task:string,name:ToolName,detail:string,finish:(ok:boolean)=>void}
  type PendingCopy={agent:Pick<AgentState,'id'>,artifact:Artifact,position:number,desktopId:string}
  const [copies,setCopies]=useState<Record<string,PendingCopy[]>>({})
  const [flows,setFlows]=useState<Record<string,FlowView>>({})
  const [approvals,setApprovals]=useState<Approval[]>([])
  const approval=approvals.find(a=>a.task===task.id)
  type Version={ticket:string,desktopId:string,path:string,undone:boolean,document:boolean}
  const [versions,setVersions]=useState<Record<string,Version[]>>({})
  const [processing,setProcessing]=useState(false)
  const attempted=useRef(new WeakSet<object>())
  const newDeliveries=useRef(new WeakSet<DocumentProposal>())
  const processingRef=useRef(false)
  function rememberVersion(id:string,ticket:string,desktopId:string,path:string,document=false){
    setVersions(prev=>({...prev,[id]:[{ticket,desktopId,path,document,undone:false},...prev[id]??[]]}))
  }
  function ask(taskId:string,name:ToolName,args:Record<string,unknown>,access:Access,signal:AbortSignal,agent?:AgentState){
    const scope=isBrowserTool(name)?browserScope.current:undefined
    const lifetime=scope?AbortSignal.any([signal,scope.lifetime.signal]):signal
    if(lifetime.aborted)return Promise.resolve(false)
    return new Promise<boolean>(resolve=>{
      const target=typeof args.ref==='string'?access.browser?.targetLabels.get(args.ref):undefined
      const detail=name==='public_data'&&args.source==='bootstrap'?'仅生成模拟测试样本，不得用于论文实证。是否允许本地有放回抽样？\n'+JSON.stringify(args)
        :name==='write_document'?'在当前任务生成待审阅稿\n'+JSON.stringify(args)
        :name==='browser_share'?`共享 ${access.browser?.page.origin} 的当前标签。网页读取结果会发送给当前模型供应商。切换标签、任务或网站时停止共享。`
        :name==='browser_read'?`读取 ${access.browser?.page.origin} 的当前网页，并将结果发送给当前模型供应商。`
        :name==='browser_action'?`在 ${access.browser?.page.origin} ${args.action==='type'?'填写':'点击'}「${target||'网页控件'}」。${args.action==='type'?'\n填写内容 '+String(args.text??''):''}`
        :isOfficeTool(name)?isOfficeWrite(name)?`生成待审副本${args.source?'，来源 '+args.source:''}。保留后保存到交付文档/${args.delivery_folder?args.delivery_folder+'/':''}${String(args.output)}。`:
          `读取 ${String(args.source??'当前任务的待审副本')}${args.range?' 的 '+args.range:''}${args.page?' 第 '+args.page+' 页':''}，并将读取结果发送给供应商。`
        :name==='open_document'?'将 '+String(args.path)+' 的副本设为工作稿，并保留切换前的工作稿'
        :name==='read_document'?'读取'+(args.previous===true?'切换前的':'当前')+'工作稿并发送正文给供应商'
        :name==='generate_image'?'将以下提示词发送给 '+access.image?.service+'，生成图片后保存到交付文档/'+String(args.delivery_folder??'图片')+'。\n'+String(args.prompt??'')
        :name==='write_text'?'为 '+access.output?.name+' 生成待审内容，保留后写入。\n'+String(args.text??''):name==='read_text'?'读取并发送给供应商：'+String(args.path):name==='list_files'?'发送工作空间文件列表给供应商 · '+String(args.directory??'根目录'):name==='clock'?'获取本机当前日期和时间':JSON.stringify(args)
      const cancel=()=>finish(false)
      function finish(ok:boolean){
        lifetime.removeEventListener('abort',cancel)
        setApprovals(list=>list.filter(a=>a.finish!==finish))
        resolve(ok)
      }
      lifetime.addEventListener('abort',cancel,{once:true})
      const origin=agent?'主任务 '+taskId.slice(0,8)+' → '+(agent.parentId?agent.parentId.slice(0,8)+' → ':'')+
        agent.role+' '+agent.id.slice(0,8)+' · '+agent.task.slice(0,100)+'\n'+
        (access.document?.read()?.source?.path??'')+'\n':''
      setApprovals(list=>[...list,{task:taskId,name,detail:origin+detail,finish}])
    })
  }
  const directory=useRef<HTMLInputElement>(null)
  const [setup,setSetup]=useState<{id:string,initial:import('./workspaceFiles').ProjectConfig,copy?:boolean}>()
  const [graph,setGraph]=useState<Graph>(()=>revise([]))
  const [failure,setFailure]=useState<ReviewIssue>()
  const [rightView,setRightView]=useState<'preview'|'agents'|'graph'|'results'>('preview')
  const graphOpen=rightView==='graph'
  const resultsOpen=rightView==='results'
  const [detail,setDetail]=useState<{task:string,run:string,id:string}>()
  const agentChoices=React.useMemo(()=>rightView==='agents'?task.messages.flatMap((message,position)=>
    message.executions?.flatMap(a=>a.agents?.map(agent=>({agent,position}))??[])??[]):[],[task.messages,rightView])
  const selectedAgent=agentChoices.find(({agent})=>detail?.task===task.id&&agent.id===detail.id&&agent.run===detail.run)
    ??agentChoices.at(-1)
  const inspected=selectedAgent?.agent
  useEffect(()=>{
    setDetail(undefined)
    setRightView(view=>view==='agents'?'preview':view)
  },[task.id])
  const [maximized,setMaximized]=useState(false)
  const [autoHide,setAutoHide]=useState(()=>{
    try{return localStorage.getItem('eiagent.autoHide')==='true'}catch{return false}
  })
  useEffect(()=>{
    try{localStorage.setItem('eiagent.autoHide',String(autoHide))}catch{/* Window-only preference. */}
  },[autoHide])
  useEffect(()=>{
    if(autoHide&&!tabs.length&&rightView==='preview'&&visible[1])show(2,false)
    if(autoHide&&tabs.length)show(2,true)
  },[tabs.length,rightView,autoHide])
  useEffect(()=>{
    if(!visible[2])setMaximized(false)
    if(!maximized)return
    function escape(event:KeyboardEvent){if(event.key==='Escape')setMaximized(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[maximized,visible[2]])
  const mode=workspace?.directory.config?.mode
  const study=mode==='journal'||mode==='ei'
  const savingGraph=useRef(false)
  async function persistGraph(next:Graph){
    const directory=workspace?.directory
    const bridge=window.eiagentDesktop?.workspace
    if(!study||!directory?.desktopId||directory!==currentRights.current.workspace||!bridge?.graph||savingGraph.current)throw Error('科研空间已切换或正在保存')
    savingGraph.current=true
    try{
      const data=structuredClone({...next,mode})
      await bridge.graph(directory.desktopId,data)
      if(directory!==currentRights.current.workspace)throw Error('科研空间已切换')
      directory.graph=data
      setGraph(data)
      setFailure(data.status==='paused'?reviewFailure(data.issue):undefined)
      setRightView(view=>view==='agents'&&data.status==='running'?view:'graph')
      show(2,true)
    }finally{savingGraph.current=false}
  }
  function activateWorkspace(selected?:WorkspaceDirectory,key=selected?workspaceIdentity(selected):'temporary',assignId?:string){
    const label=selected?.localPath??selected?.name
    const legacy=selected?.legacy!==key?selected?.legacy:undefined
    const belongs=(t:WorkspaceTask)=>t.projectId===key||t.projectId===legacy
    if(legacy&&!readPreview(key).length)savePreview(key,readPreview(legacy))
    if(legacy&&notes[legacy]&&!notes[key])setNotes(old=>({...old,[key]:old[legacy]}))
    const nextMode=selected?.config?.mode
    const restoredGraph=restoreGraph(selected?.graph,nextMode??'general')
    setGraph(restoredGraph)
    setFailure(undefined)
    const display=!!nextMode&&nextMode!=='general'&&!!restoredGraph.nodes.length
    setDetail(undefined)
    setRightView(display?'graph':'preview')
    if(display)show(2,true)
    if(selected){
      const cached=directories.current.get(key)
      if(cached&&selected.desktopId&&cached.desktopId===selected.desktopId&&
        cached.name===selected.name&&cached.config?.mode===selected.config?.mode){
        cached.graph=selected.graph
        selected=cached
      }
      directories.current.set(key,selected)
    }
    if(key!==project){
      scenes.current.set(project,{id:task.id,tabs,active,folder,revision:workspace?.revision})
      const scene=scenes.current.get(key)
      const restoredTabs=scene?.tabs.filter(i=>files[i])??[]
      setTabs(restoredTabs)
      setActive(scene&&restoredTabs.includes(scene.active)?scene.active:restoredTabs.at(-1)??-1)
      setTasksOpen(true)
      setImportOpen(false)
      setFolder(scene?.folder??true)
      replaceBrowserScope()
      setIterationOpen(false)
      setArchiveView(false)
      setSearchOpen(false)
      setTaskQuery('')
      setSelectedComparison(undefined)
      setSelectedProposal(undefined)
      setReviewedEntry(undefined)
      setTaskAction(undefined)
      setFileLinkError('')
      setDocumentError('')
    }
    const prior=scenes.current.get(key)
    const preferred=key===project?task.id:prior?.id??tasks.find(t=>belongs(t)&&t.projectCurrent)?.id
    let target=tasks.findIndex(t=>belongs(t)&&t.id===preferred)
    if(target<0)target=tasks.findIndex(belongs)
    if(assignId)target=tasks.findIndex(t=>t.id===assignId&&t.projectId==='temporary')
    const created=target<0?newTask(key,label):undefined
    if(created)documents.current.set(created.id,undefined)
    setTasks(current=>{
      const next=current.map(t=>{
        if(assignId&&t.id===assignId&&t.projectId==='temporary')return {...t,projectId:key,projectLabel:label}
        if(belongs(t)&&label)return {...t,projectId:key,projectLabel:label,projectHidden:undefined}
        if(t.projectId===project)return {...t,projectCurrent:t.id===task.id}
        return t
      })
      return created?[...next,created]:next
    })
    setIndex(created?tasks.length:target)
    // Keep access identity stable for running jobs without carrying over file grants.
    const nextPolicy=(selected&&workspacePolicies.current.get(selected))??policy('全部同意',selected)
    if(selected)workspacePolicies.current.set(selected,nextPolicy)
    applyRights(nextPolicy)
    const revision=key===project?workspace?.revision:prior?.revision
    memoryRoot.current=selected?.desktopId
    setMemoryWarning('')
    syncMemory(selected,key)
    setWorkspace(selected?{directory:selected,revision:revision??++revisionCounter.current}:undefined)
    setWorkspaceReveal(undefined)
    setWorkspaceImportNotice('')
    setWorkspaceError('')
  }
  const activateLatest=useRef(activateWorkspace)
  activateLatest.current=activateWorkspace
  const initialProject=useRef(restored?project:undefined)
  useEffect(()=>{
    const bridge=window.eiagentDesktop?.workspace
    if(!bridge)return
    let mounted=true
    const key=initialProject.current
    if(key==='temporary'){
      setWorkspaceReady(true)
      return
    }
    void bridge.restore(key).then(saved=>{
      if(mounted&&!workspaceSelected.current&&saved)activateLatest.current(desktopDirectory(bridge,saved))
    }).catch(()=>{
      if(mounted&&!workspaceSelected.current)setWorkspaceError('上次的工作空间无法打开，请重新选择。')
    }).finally(()=>{if(mounted)setWorkspaceReady(true)})
    return ()=>{mounted=false}
  },[])
  React.useLayoutEffect(()=>{
    const bridge=window.eiagentDesktop?.workspace
    if(!temporary||!restorationDone||!bridge?.temporary){setTemporaryOwner(undefined);return}
    let cancelled=false
    setTemporaryOwner(undefined)
    setWorkspace(undefined)
    applyRights(policy('全部同意'))
    setTabs([]);setActive(-1);setWorkspaceReveal(undefined);setWorkspaceImportNotice('')
    setSelectedProposal(undefined);setReviewedEntry(undefined);setSelectedComparison(undefined)
    setImportOpen(false);setWorkspaceError('')
    void bridge.temporary(task.id).then(saved=>{
      if(cancelled)return
      const directory=desktopDirectory(bridge,saved)
      applyRights(policy('全部同意',directory))
      setWorkspace({directory,revision:++revisionCounter.current})
      setTemporaryOwner(task.id)
    }).catch(()=>{
      if(cancelled)return
      setWorkspaceError('无法打开临时目录，当前仅可对话。请检查目录权限。')
      setTemporaryOwner(task.id)
    })
    return ()=>{cancelled=true}
  },[temporary,restorationDone,task.id,temporaryVersion,applyRights])
  useEffect(()=>{setNoteDraft(undefined)},[task.id])
  async function switchProject(key:string,assignId?:string){
    if(key===project||choosingWorkspace||importingWorkspace)return
    workspaceSelected.current=true
    if(key==='temporary')return activateWorkspace(undefined,key)
    setChoosingWorkspace(true)
    try{
      const bridge=window.eiagentDesktop?.workspace
      const saved=await bridge?.restore(key)
      const directory=bridge&&saved?desktopDirectory(bridge,saved):directories.current.get(key)
      if(!directory||(workspaceIdentity(directory)!==key&&directory.legacy!==key))throw Error()
      activateLatest.current(directory,workspaceIdentity(directory),assignId)
    }catch{
      setWorkspaceError('原目录不可用，请重新选择原工作空间。')
    }finally{setChoosingWorkspace(false)}
  }
  async function chooseWorkspace(){
    const bridge=window.eiagentDesktop?.workspace
    if(bridge){
      setChoosingWorkspace(true)
      try{
        const selected=await bridge.choose()
        if(selected?.pending){
          setSetup({id:selected.id,copy:selected.copy,initial:selected.config??{name:selected.name,mode:'general'}})
        }else if(selected){
          workspaceSelected.current=true
          setWorkspaceError('')
          activateLatest.current(desktopDirectory(bridge,selected))
        }
      }catch{
        setWorkspaceError('无法打开或保存所选工作空间，请重新选择。')
      }finally{
        setChoosingWorkspace(false)
      }
      return
    }
    setWorkspaceError('')
    const picker=window as Window & {showDirectoryPicker?: (options:{mode:'read'})=>Promise<WorkspaceDirectory>}
    if(!picker.showDirectoryPicker){directory.current?.click();return}
    try {
      activateWorkspace(await picker.showDirectoryPicker({mode:'read'}))
    } catch(error) {
      if(error instanceof DOMException&&error.name==='AbortError')return
      if(error instanceof DOMException&&error.name==='SecurityError'){directory.current?.click();return}
      setWorkspaceError('无法打开工作空间')
    }
  }
  async function importWorkspaceItems(files?:File[],cite=false){
    if(!workspace?.directory.importItems||importingWorkspace||choosingWorkspace)return
    setImportingWorkspace(true)
    setWorkspaceImportNotice('')
    try{
      const result=await workspace.directory.importItems(files?'mixed':workspaceImportKind,files)
      if(!result)return
      if(result.imported.length){
        if(cite)setTasks(current=>current.map(t=>t.id===task.id&&t.projectId===project?{...t,draft:t.draft+result.imported.map(path=>'@'+JSON.stringify(path)+' ').join('')}:t))
        setWorkspaceTreeVersion(version=>version+1)
        setFolder(true)
      }
      setWorkspaceImportNotice([
        result.imported.length?'已导入 '+result.imported.join('、'):'',
        ...result.skipped.map(({path,reason})=>path+'（'+reason+'）'),
      ].filter(Boolean).join('。'))
    }catch{
      setWorkspaceImportNotice('无法导入到当前工作空间，请检查目标目录是否可写。')
    }finally{
      setImportingWorkspace(false)
    }
  }
  const [pdfTarget,setPdfTarget]=useState<{path:string,page:number}>()
  function previewWorkspaceFile(file:WorkspaceFile,path:string,page?:number){
    const workspacePath=`${workspace?.revision}/${path}`
    setPdfTarget(page?{path:workspacePath,page}:undefined)
    const existing=files.findIndex(item=>item?.workspacePath===workspacePath)
    if(existing>=0){
      if(!page)setFiles(items=>items.map((item,index)=>item&&index===existing?{...item,source:{...file}}:item))
      open(existing)
      return
    }
    const id=files.length
    setFiles([...files,{name:file.name,source:file,workspacePath,url:''}])
    open(id)
  }
  const previewFileLink=useRef(previewWorkspaceFile)
  const fileLinkRequest=useRef(0)
  const [fileLinkError,setFileLinkError]=useState('')
  React.useLayoutEffect(()=>{previewFileLink.current=previewWorkspaceFile})
  React.useLayoutEffect(()=>{
    fileLinkRequest.current++
    setFileLinkError('')
  },[task.id,workspace?.directory])
  function revealWorkspacePath(path:string){
    show(0,true)
    setFolder(true)
    setWorkspaceReveal({path})
  }
  function openWorkspaceFolder(reference:WorkspaceFileReference){
    fileLinkRequest.current++
    const directory=currentRights.current.workspace
    if(directory&&workspaceIdentity(directory)===reference.workspace){
      setFileLinkError('')
      revealWorkspacePath(reference.path)
    }
  }
  async function openWorkspaceReference(reference:WorkspaceFileReference,page?:number){
    const request=++fileLinkRequest.current
    const directory=currentRights.current.workspace
    setFileLinkError('')
    if(!directory||workspaceIdentity(directory)!==reference.workspace){
      setFileLinkError('请切换到文件所属的工作区后重试。')
      return
    }
    const current=()=>request===fileLinkRequest.current&&currentRights.current.workspace===directory
    try{
      const file=await workspaceFileEntry(directory,reference.path)
      if(!file)throw Error('文件不存在')
      if(current()){
        revealWorkspacePath(reference.path)
        previewFileLink.current(file,reference.path,page)
      }
    }catch{
      if(current())setFileLinkError('文件已移动、删除或无法读取：'+reference.path)
    }
  }
  async function previewGeneratedImage(image:{workspace:string,path:string}){
    const directory=workspace?.directory
    if(!directory||directory.identity!==image.workspace)return
    setImageError('')
    try {
      const file=await workspaceFile(directory,image.path)
      if(currentRights.current.workspace!==directory)return
      if(!file)throw Error('图片已移动或删除。')
      previewWorkspaceFile({kind:'file',name:file.name,async getFile(){
        const latest=await workspaceFile(directory,image.path)
        if(!latest)throw Error('图片已移动或删除。')
        return latest
      }},image.path)
    } catch {
      setImageError('无法打开生成的图片，请检查文件是否仍在工作区。')
    }
  }
  const input=useRef<HTMLInputElement>(null)
  function show(i:number,on:boolean){
    if(compact){
      setActivePane(current=>on?i:current===i?(i===1?0:1):current)
    }else setVisible(v=>v.map((s,k)=>k===i?on:s))
  }
  function open(id:number){setRightView('preview');setTabs(t=>t.includes(id)?t:[...t,id]);setActive(id);show(2,true)}
  function openChatImage(file:File){
    const existing=files.findIndex(item=>item?.chatImage?.file===file&&item.chatImage.task===task.id)
    if(existing>=0)return open(existing)
    const source:WorkspaceFile={kind:'file',name:file.name,getFile:async()=>file}
    setFiles([...files,{name:file.name,url:'',source,chatImage:{file,task:task.id}}])
    open(files.length)
  }
  function openWeb(href:string,partition?:string){
    let url:URL
    try{url=new URL(href)}catch{return}
    const existing=partition?-1:files.findIndex(item=>item?.web&&!item.partition&&item.url===url.href)
    if(existing>=0){open(existing);return existing}
    setFiles([...files,{name:url.hostname,url:url.href,web:true,partition}])
    open(files.length)
    return files.length
  }
  const browserNavigation=useRef({task:task.id,open:openWeb})
  React.useLayoutEffect(()=>{browserNavigation.current={task:task.id,open:openWeb}})
  async function openBrowserSearch(id:string,query:string,signal:AbortSignal,checkAuthorization:()=>void){
    const navigation=browserNavigation.current
    if(navigation.task!==id)throw Error('请切回发起搜索的任务后重试。')
    const url=new URL('https://www.bing.com/search')
    url.searchParams.set('q',query)
    const tab=navigation.open(url.href,'research-search-'+crypto.randomUUID())
    if(tab===undefined)throw Error('无法打开搜索页。')
    const readyBy=AbortSignal.any([signal,AbortSignal.timeout(20000)])
    const loaded=await new Promise<string>((resolve,reject)=>{
      const cleanup=()=>{
        browserReady.current.delete(tab)
        readyBy.removeEventListener('abort',cancel)
      }
      function cancel(){
        cleanup()
        reject(signal.aborted?signal.reason:Error('内置浏览器未能加载搜索页，请检查预览栏和网络。'))
      }
      if(readyBy.aborted){cancel();return}
      browserReady.current.set(tab,{
        task:id,
        loaded(href){cleanup();resolve(href)},
        failed(message){cleanup();reject(Error(message))},
      })
      readyBy.addEventListener('abort',cancel,{once:true})
    })
    checkAuthorization()
    const scope=browserScope.current
    if(scope?.task!==id||scope.tab!==tab)throw Error('已离开搜索页，请重新发起搜索。')
    const result=new URL(loaded)
    const safeOrigin=result.origin===url.origin||result.origin==='https://cn.bing.com'
    if(!safeOrigin||result.pathname!==url.pathname||result.searchParams.get('q')!==query)return false
    if(!scope.shared)setBrowserSharing(scope,true)
    return true
  }
  function close(id:number){
    const index=tabs.indexOf(id)
    const remaining=tabs.filter(tab=>tab!==id)
    setTabs(remaining)
    if(active===id)setActive(remaining[index]??remaining.at(-1)??-1)
  }
  function update(patch:Partial<Task>, id=task.id){
    setTasks(current=>current.map(item=>item.id===id?{...item,...patch}:item))
  }
  function saveDocument(id:string, document?:DocumentDraft){
    documents.current.set(id,document)
    update({document},id)
  }
  async function importDocument(file:File,id:string){
    const original=documents.current.get(id)
    if(original&&!window.confirm('切换到导入的文件作为当前工作稿？'))return
    setDocumentError('')
    try{
      await describeDocument(file)
      if(!documents.current.has(id)||documents.current.get(id)!==original)return
      saveDocument(id,activateDocument(original,{file}))
    }catch(error){
      setDocumentError(error instanceof Error?error.message:'无法导入所选文档')
    }
  }
  function openDocument(){
    setDocumentPreviewVersion(version=>version+1)
    const id=files.findIndex(item=>item?.documentTask===task.id)
    if(id>=0)return open(id)
    setFiles([...files,{name:'工作稿',url:'',documentTask:task.id}])
    open(files.length)
  }
  function confirmTaskAction(name:string) {
    if (!actionTask || !taskAction) return
    setTaskAction(undefined)
    if (taskAction.action==='rename') {
      update({name,named:true},actionTask.id)
      return
    }
    requests.current.get(actionTask.id)?.abort()
    wordApprovals?.delete(actionTask.id)
    if(actionTask.messages.some(message=>message.wordApprovalId))void wordApproval?.clear(actionTask.id).catch(()=>{})
    setCopies(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>id!==actionTask.id)))
    textEdits.current.delete(actionTask.id)
    for(const edit of officeEdits[actionTask.id]??[])void officeBridge?.(edit.desktopId,edit.owner,'decide',{proposal:edit.id,keep:false}).catch(()=>{})
    setOfficeEdits(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>id!==actionTask.id)))
    documents.current.delete(actionTask.id)
    const remaining = tasks.filter(item=>item.id!==actionTask.id)
    const selected = remaining.findIndex(item=>item.id===task.id)
    const used = new Set(remaining.flatMap(item=>item.messages.flatMap(message=>message.attachments??[])))
    const unused = new Set([
      ...actionTask.messages.flatMap(message=>message.attachments??[]).filter(id=>files[id]?.attachment&&!used.has(id)),
      ...files.flatMap((file,id)=>file?.documentTask===actionTask.id||file?.officeDraft?.task===actionTask.id||file?.chatImage?.task===actionTask.id?[id]:[]),
    ])
    if (unused.size) {
      for (const id of unused) {
        if(files[id]?.attachment)URL.revokeObjectURL(files[id]!.url)
        delete readingPositions.current[id]
        delete fileZooms.current[id]
      }
      setFiles(current=>current.map((file,id)=>unused.has(id)?undefined:file))
      const keptTabs=tabs.filter(id=>!unused.has(id))
      setTabs(keptTabs)
      if (unused.has(active)) setActive(keptTabs.at(-1)??-1)
    }
    const fallback=visibleTasks.find(({item})=>item.id!==actionTask.id&&!item.archived)
    let target=selected>=0?selected:fallback?remaining.indexOf(fallback.item):remaining.findIndex(t=>t.projectId===project&&!t.archived)
    if(target<0){
      const next=newTask(project,task.projectLabel)
      documents.current.set(next.id,undefined)
      target=remaining.push(next)-1
    }
    setTasks(remaining)
    setIndex(target)
  }
  const [config,setConfig]=useState(()=>initialConfig??readConfig()),[settings,setSettings]=useState(false)
  const [providerSaveError,setProviderSaveError]=useState('')
  async function saveProviderConfig(next:Config) {
    if (!storage&&window.eiagentDesktop) {
      throw Error('无法打开本地存储。请关闭所有 Quillpath 窗口后重新打开，再保存供应商。')
    }
    try {
      if (storage) await storage.saveProviders(next)
      else persistConfig(next)
    } catch {
      throw Error('供应商配置保存失败，请重试。')
    }
  }
  const requests=useRef(new Map<string,AbortController>())
  const steering=useRef(new Map<string,{queue:ContextMessage[],enqueue:(message:ContextMessage)=>void}>())
  const canSteer=steering.current.has(task.id)
  const pending=requests.current.has(task.id)||Boolean(wordApprovals?.has(task.id))
  const provider=config.profiles.find(p=>p.id===config.active)
  const [contextNotices,setContextNotices]=useState<Record<string,{text:string,error?:boolean}>>({})
  const contextNotice=contextNotices[task.id]
  const summary=task.contextSummary
  const uncompacted=React.useMemo(()=>task.messages.slice(summary?.through??0),[task.messages,summary?.through])
  const historyTokens=React.useMemo(()=>provider
    ?estimateReplyContext(provider,conversationMessages(uncompacted),rights,summary?.text):0,
    [provider,uncompacted,rights,summary?.text])
  const canCompact=!pending&&uncompacted.some(message=>message.text||message.pastedImages?.length)
  const latestUsage=uncompacted.at(-1)?.contextUsage
  function showContextNotice(id:string,text:string,error?:boolean){
    setContextNotices(current=>({...current,[id]:{text,error}}))
  }
  async function compactContext(clearCommand=false){
    if(!provider||requests.current.has(task.id)||pending)return
    const id=task.id
    const messages=conversationMessages(uncompacted)
    if(!messages.length){showContextNotice(id,'没有可压缩的会话记录。');return}
    const controller=new AbortController()
    requests.current.set(id,controller)
    showContextNotice(id,'正在压缩上下文…')
    try {
      const text=await compactReplyContext(provider,messages,controller.signal,summary?.text)
      controller.signal.throwIfAborted()
      setTasks(current=>current.map(item=>item.id!==id?item:{...item,
        contextSummary:{through:task.messages.length,text},
        draft:clearCommand&&item.draft===task.draft&&!item.draftImages?.length?'':item.draft,
      }))
      syncMemory(workspace?.directory,project,{kind:'summary',taskId:id,through:task.messages.length,text})
      showContextNotice(id,'上下文已压缩。')
    } catch(error) {
      if(controller.signal.aborted)showContextNotice(id,'已停止压缩。')
      else if(error instanceof DOMException&&error.name==='TimeoutError')showContextNotice(id,'上下文压缩超时，请重试。',true)
      else if(error instanceof TypeError)showContextNotice(id,'无法连接供应商，请检查网络。',true)
      else showContextNotice(id,error instanceof Error?error.message:'上下文压缩失败。',true)
    } finally {
      requests.current.delete(id)
    }
  }
  const [pasteError,setPasteError]=useState<{task:string,text:string}>()
  // Paste and drop can arrive in one render batch. Count already queued images too.
  const queuedImages=useRef(task.draftImages)
  useLayoutEffect(()=>{queuedImages.current=task.draftImages},[task.id,task.draftImages])
  function appendImages(transfer:DataTransfer){
    const prior=queuedImages.current??[]
    const batch=clipboardImages(transfer,prior.length)
    if(batch.images.length){
      queuedImages.current=[...prior,...batch.images]
      update({draftImages:queuedImages.current})
    }
    return batch
  }
  function pasteImages(event:React.ClipboardEvent<HTMLTextAreaElement>){
    const {images,issue}=appendImages(event.clipboardData)
    if(!images.length&&!issue)return
    event.preventDefault()
    setPasteError(issue?{task:task.id,text:issue}:undefined)
  }
  function removeDraftImage(index:number){
    const file=task.draftImages?.[index]
    const id=files.findIndex(item=>item?.chatImage?.task===task.id&&item.chatImage.file===file)
    if(id>=0){
      close(id)
      setFiles(current=>current.map((item,i)=>i===id?undefined:item))
    }
    update({draftImages:task.draftImages?.filter((_,at)=>at!==index)})
    setPasteError(undefined)
  }
  const chatInput=useRef<HTMLTextAreaElement>(null)
  function returnToChat(){
    setMaximized(false)
    show(1,true)
    requestAnimationFrame(()=>chatInput.current?.focus())
  }
  function withdraw(input:ContextMessage,position:number,edit:boolean){
    const queue=steering.current.get(task.id)?.queue
    if(!queue)return
    const at=queue.indexOf(input)
    if(at<0)return
    queue.splice(at,1)
    setTasks(current=>current.map(t=>t.id!==task.id?t:{...t,
      ...(edit?{draft:input.content,draftImages:input.pastedImages}:{}),
      messages:t.messages.map((m,i)=>i!==position?m:{...m,followUps:m.followUps?.filter(item=>item!==input)})}))
    if(edit)chatInput.current?.focus()
  }
  function send(){
    const text=task.draft.trim()
    const pastedImages=task.draftImages
    if(!text&&!pastedImages?.length)return
    if(pending){
      const channel=steering.current.get(task.id)
      if(!channel||requests.current.get(task.id)?.signal.aborted)return
      channel.enqueue({role:'user',content:text,pastedImages})
      update({draft:'',draftImages:undefined,lastActivity:Date.now()})
      setPasteError(undefined)
      return
    }
    setArchiveView(false)
    if(!workspaceReady||choosingWorkspace)return
    if(!provider){
      setSettings(true)
      return
    }
    if(text==='/compact'&&!pastedImages?.length)return void compactContext(true)
    setPasteError(undefined)
    const messages:Message[]=[...task.messages,{text,user:true,pastedImages}]
    const patch={draft:'',draftImages:undefined,archived:false,completed:false,lastActivity:Date.now(),
      name:task.named||task.messages.some(message=>!message.removedSample)?task.name:Array.from(text).slice(0,20).join('')||'图片对话'}
    void generate(messages,messages.length,patch)
  }
  const studyRequest=useRef<AbortController|undefined>(undefined)
  function startStudy(group?:string){
    if(!provider){setSettings(true);return}
    if(pending||savingGraph.current||studyRequest.current)return
    if(currentRights.current.mode==='只读'){setWorkspaceError('科研执行需要可写工作空间');return}
    const messages:Message[]=[...task.messages,{text:group?'执行阶段：'+group:graph.status==='paused'?'继续执行科研方案':'确认并执行科研方案',user:true}]
    void generate(messages,messages.length,{completed:false,lastActivity:Date.now()},undefined,group??true)
  }
  function retry(position:number) {
    if (!provider) {
      setSettings(true)
      return
    }
    void generate(task.messages,position)
  }
  useEffect(()=>{
    const recovery=workspaceReady&&wordApprovals?.get(task.id)
    if(!recovery||(project!=='temporary'&&!workspace))return
    wordApprovals?.delete(task.id)
    void generate(task.messages,recovery.checkpoint.position,{},recovery)
  },[task.id,workspaceReady,workspace])
  async function generate(messages:Message[], position:number, patch:Partial<Task>={}, recovery?:RestoredWordApproval,executeStudy:boolean|string=false) {
    if (!workspaceReady||(!provider&&!recovery)||requests.current.has(task.id)) return
    const id=task.id
    const contextSummary=task.contextSummary
    const activeSummary=contextSummary&&position>contextSummary.through?contextSummary:undefined
    const controller=new AbortController()
    const flow=new Flow()
    const children=new Map<string,AgentControl>()
    function refresh(){
      setFlows(old=>({...old,[id]:{position,flow,plan:flow.plan,request:flow.request,children:new Map(children)}}))
    }
    const startingDirectory=currentRights.current.workspace
    let waitingApproval=recovery
    let checkpointId=recovery?.checkpoint.id
    let activeTool:ToolExecution|undefined
    const executions=messages[position]?.executions??[]
    const interrupted=recovery?executions.at(-1):undefined
    const attempt:ExecutionAttempt={startedAt:interrupted?.startedAt??Date.now(),usage:interrupted?.usage,status:'running',
      stage:recovery?'正在恢复 Word 审批':'等待模型响应',summaries:interrupted?.summaries??[],tools:interrupted?.tools??[]}
    const followUps=messages[position]?.followUps??[]
    const sentFollowUps=recovery?messages[position]?.sentFollowUps??0:0
    const queue=followUps.slice(sentFollowUps)
    const waiting:Message={text:'',user:false,working:true,followUps,sentFollowUps,
      replyWorkspace:startingDirectory?workspaceIdentity(startingDirectory):undefined,
      executions:[...(interrupted?executions.slice(0,-1):executions),attempt],
      wordApprovalId:checkpointId,
      reasoning:recovery?messages[position]?.reasoning:undefined,
      images:messages[position]?.images,documentComparisons:messages[position]?.documentComparisons,
      workspaceOutputs:messages[position]?.workspaceOutputs,deliveries:messages[position]?.deliveries,
      reviewedDocument:messages[position]?.reviewedDocument,reviewedDocuments:messages[position]?.reviewedDocuments,
      reviewedFiles:messages[position]?.reviewedFiles}
    const next=[...messages]
    next[position]=waiting
    if(executeStudy)studyRequest.current=controller
    requests.current.set(id,controller)
    steering.current.set(id,{queue,enqueue:input=>{
      queue.push(input)
      change(message=>({...message,followUps:[...(message.followUps??[]),input]}))
    }})
    update({...patch,messages:next,contextSummary:activeSummary},id)
    showContextNotice(id,'')

    function change(transform:(message:Message)=>Message) {
      setTasks(current=>current.map(item=>item.id===id
        ? {...item,messages:item.messages.map((message,i)=>i===position?transform(message):message)}
        : item))
    }
    function changeExecution(message:Message, transform:(current:ExecutionAttempt)=>ExecutionAttempt):Message {
      const attempts=message.executions??[]
      const current=attempts.at(-1)
      return current?{...message,executions:[...attempts.slice(0,-1),transform(current)]}:message
    }
    function finish(status:'completed'|'failed'|'interrupted',stage:string,text?:string){
      const {notify,sound}=liveAlerts.current
      if(status!=='interrupted'&&(notify||sound)){
        void window.eiagentDesktop?.taskAlert?.(status,notify,sound).catch(()=>{})
      }
      if(executeStudy&&status==='failed')stage='科研主任务暂停 · '+stage
      const now=Date.now()
      change(message=>changeExecution({...message,text:text??message.text,working:false,failed:status!=='completed',notice:stage},
        current=>status==='interrupted'?interruptExecution(current,stage,now):{...current,status,stage,finishedAt:now}))
    }
    function settleWordApproval() {
      const done=checkpointId
      if(done)change(message=>({...message,wordApprovalDone:done}))
      checkpointId=undefined
      waitingApproval=undefined
    }
    function commitDocument(next:DocumentDraft) {
      for(const work of [next,...next.other??[]]){
        const proposal=work.proposal
        if(!work.source&&proposal?.destination&&!proposal.destination.revision&&proposal.replyIndex===position)newDeliveries.current.add(proposal)
      }
      if(!checkpointId||!next.proposal){
        saveDocument(id,next)
        return
      }
      const done=checkpointId
      const completed=activeTool?.name==='write_document'&&activeTool.status==='running'
        ? {...activeTool,status:'succeeded' as const,finishedAt:Date.now()} : undefined
      documents.current.set(id,next)
      // A restart must see the proposal, the consumed approval and the tool result together.
      setTasks(current=>current.map(item=>item.id===id?{...item,document:next,
        messages:item.messages.map((message,i)=>{
          if(i!==position)return message
          const updated={...message,wordApprovalDone:done}
          return completed?changeExecution(updated,current=>recordTool(current,completed)):updated
        }),
      }:item))
    }
    try {
      const originalProvider=recovery?.checkpoint.provider
      const runProvider=originalProvider?config.profiles.find(profile=>profile.id===originalProvider.id
        &&profile.base===originalProvider.base&&profile.model===originalProvider.model):provider
      if(!runProvider)throw Error('原模型供应商配置已变更，请重新发起任务')
      const selection=messages[position-1]?.documentSelection
      const currentDraft=documents.current.get(id)
      const selectedWork=selection&&currentDraft
        ? [currentDraft,...(currentDraft.other??[])].find(work=>work.proposal?.id===selection.proposalId)
        : undefined
      const selected=selectedWork?.proposal
      let selectionScope:DocumentAccess['selection']
      if(selection){
        if(!selected||!selectedWork)throw Error('原审阅建议已变更，请重新选择文字')
        if((await latestDocumentWork(selectedWork,startingDirectory)).file!==selectedWork.file)throw Error('磁盘文件已更改，请重新生成建议')
        const locate=async(file:File)=>{
          const {paragraphs}=JSON.parse(await describeDocument(file)) as {paragraphs:{paragraph:number,text:string}[]}
          const matches=paragraphs.filter(row=>row.text.includes(selection.text))
          if(matches.length!==1||matches[0].text.indexOf(selection.text)!==matches[0].text.lastIndexOf(selection.text)){
            throw Error('无法唯一定位选中文字，请选择同一段内更完整的文字')
          }
          return matches[0].paragraph
        }
        if(selection.original)await locate(selected.before)
        selectionScope={paragraph:await locate(selected.after),text:selection.text}
      }
      const selectionDraft=selected ? {file:selected.after} : undefined
      let revised=false
      const document:DocumentAccess={
        selection:selectionScope,
        read:()=>selectionDraft??documents.current.get(id),
        commit:(expected,next)=>{
          if(selected&&selectedWork&&currentDraft){
            if(revised||expected!==selectionDraft||!next.proposal||documents.current.get(id)!==currentDraft){
              throw Error('审阅建议已更改，请重新选择文字')
            }
            const work={...selectedWork,proposal:{...next.proposal,before:selected.before,destination:selected.destination,paperInputs:selected.paperInputs,replyIndex:position}}
            commitDocument(selectedWork===currentDraft ? {...currentDraft,...work}
              : {...currentDraft,other:currentDraft.other?.map(item=>item===selectedWork?work:item)})
            revised=true
            return
          }
          if(!documents.current.has(id)||documents.current.get(id)!==expected)throw Error('工作稿已更改，请重试')
          if(next.other?.some(item=>item.proposal&&item.proposal.replyIndex===undefined)){
            next={...next,other:next.other.map(item=>item.proposal&&item.proposal.replyIndex===undefined
              ?{...item,proposal:{...item.proposal,replyIndex:position}}:item)}
          }
          commitDocument(next.proposal?.id&&next.proposal.replyIndex===undefined
            ? {...next,proposal:{...next.proposal,replyIndex:position}}
            : next)
        },
      }
      let base:Access|undefined
      let imageBase:ImageConfig|undefined
      let browserBase:BrowserScope|undefined
      let browserRights:Access|undefined
      let documentRights:Access
      type ProgramResult={id:string,running?:boolean}
      type DocumentJob={
        directory:WorkspaceDirectory,before:DocumentSnapshot,after?:DocumentSnapshot,
        sources:Map<string,string>,created:Set<string>,observed:Set<string>,missing:string[],finished:boolean,
        outputs:Set<string>,capture?:Promise<void>,
      }
      const documentJobs=new Map<string,DocumentJob>()
      const observedDocuments=new WeakMap<WorkspaceDirectory,Set<string>>()
      async function publishDocumentChanges(job:DocumentJob){
        const {after}=job
        if(!after)return []
        const comparisons=await documentComparisons(job.before,after,job.sources,job.created,job.observed)
        job.missing=comparisons.filter(entry=>!entry.before).map(entry=>entry.path)
        const outputPaths=new Set([...job.created].filter(path=>after.has(path)))
        for(const entry of comparisons)outputPaths.add(entry.path)
        for(const path of job.outputs){
          if(await workspaceFileEntry(job.directory,path).catch(()=>undefined))outputPaths.add(path)
        }
        const identity=workspaceIdentity(job.directory)
        const references=[...outputPaths].map(path=>({workspace:identity,path}))
        if(comparisons.length||job.created.size||references.length)change(message=>{
          const edits=new Map(message.documentComparisons?.map(entry=>[entry.path,entry]))
          for(const path of job.created)if(edits.get(path)?.before===undefined)edits.delete(path)
          for(const entry of comparisons){
            const previous=edits.get(entry.path)
            edits.set(entry.path,previous?{...entry,id:previous.id,before:previous.before??entry.before}:entry)
          }
          return recordWorkspaceOutputs({...message,documentComparisons:[...edits.values()]},references)
        })
        return comparisons.map(entry=>({path:entry.path,review:entry.before?'已附文档前后对比':'缺少原稿。用 process_status 补报 document_versions'}))
      }
      const writer={run:crypto.randomUUID(),id:crypto.randomUUID(),task:'主任务文本写入'}
      async function runCode(directory:WorkspaceDirectory,name:ToolName,args:Record<string,unknown>,signal:AbortSignal,checkAuthorization:()=>void){
        const bridge=window.eiagentDesktop!.workspace
        const desktopId=directory.desktopId!
        if(name==='process_status'||name==='stop_program'){
          const job=typeof args.id==='string'?documentJobs.get(args.id):undefined
          if(!job||job.directory!==directory)return bridge.code(desktopId,name,args)
          if(args.document_versions!==undefined||args.new_documents!==undefined){
            const sources=new Map([...job.sources,...documentPaths(args.document_versions)])
            const created=new Set([...job.created,...newDocumentPaths(args.new_documents,sources)])
            for(const path of created)if(sources.has(path))throw Error('此文档已指定原稿：'+path)
            verifyDocumentPaths(job.before,sources,created)
            job.sources=sources
            job.created=created
          }
          const state=await bridge.code(desktopId,name,args) as ProgramResult
          if(state.running)return state
          await job.capture
          return {...state,document_changes:await publishDocumentChanges(job)}
        }
        const path=name==='write_file'?workspaceRelativePath(args.path):undefined
        if(path&&/\.(docx|pdf)$/i.test(path))throw Error('请使用文档迭代工具，或通过程序指定迭代前后的文件路径。')
        if(path&&bridge.agent&&typeof args.text==='string'&&(!isComparableDocument(path)||await workspaceFileEntry(directory,path))){
          const data=new TextEncoder().encode(args.text)
          const artifact=await bridge.agent(desktopId,'stage',{agent:writer,path,data:data.buffer}) as Artifact
          checkAuthorization()
          if(artifact.baseline!==null){
            setCopies(prev=>({...prev,[id]:[...(prev[id]??[]).filter(v=>v.artifact.copy!==artifact.copy),{agent:writer,artifact,desktopId,position}]}))
            return {path,status:'已有文件，待用户审阅后写入；磁盘仍为原版本'}
          }
          const ticket=crypto.randomUUID()
          await bridge.agent(desktopId,'merge',{...artifact,ticket})
          rememberVersion(id,ticket,desktopId,path)
          change(message=>recordWorkspaceOutputs(message,[{workspace:workspaceIdentity(directory),path}]))
          return {path,bytes:data.byteLength}
        }
        if(path&&!isComparableDocument(path)){
          const result=await bridge.code(desktopId,name,args)
          change(message=>recordWorkspaceOutputs(message,[{workspace:workspaceIdentity(directory),path}]))
          return result
        }
        const sources=documentPaths(args.document_versions)
        const created=newDocumentPaths(args.new_documents,sources)
        const requestedOutputs=args.output_files??[]
        if(!Array.isArray(requestedOutputs)||requestedOutputs.length>50)throw Error('output_files 需要最多 50 个工作区相对路径')
        const outputs=new Set(requestedOutputs.map(workspaceRelativePath))
        const before=await captureDocuments(directory,signal,path?[path]:undefined)
        const declaredPaths=new Set([...sources.keys(),...sources.values(),...created])
        const unstored=[...declaredPaths].filter(path=>!before.has(path))
        for(const [path,file] of await captureDocuments(directory,signal,unstored))before.set(path,file)
        verifyDocumentPaths(before,sources,created)
        checkAuthorization()
        const result=await bridge.code(desktopId,name,args) as ProgramResult
        if(path)change(message=>recordWorkspaceOutputs(message,[{workspace:workspaceIdentity(directory),path}]))
        if(path&&!before.has(path))created.add(path)
        const job:DocumentJob={directory,before,sources,created,outputs,observed:new Set(observedDocuments.get(directory)),missing:[],finished:false}
        if(result.id)documentJobs.set(result.id,job)
        job.capture=(async ()=>{
          let state=result
          while(state.running&&documents.current.has(id)){
            state=await bridge.code(desktopId,'process_status',{id:result.id}) as typeof result
          }
          if(!documents.current.has(id))return
          const declared=[...job.sources.keys(),...job.created]
          const paths=path?[path]:result.running&&declared.length?declared:undefined
          const captureSignal=new AbortController().signal
          job.after=await captureDocuments(directory,captureSignal,paths)
          if(!paths&&declared.length){
            const after=job.after
            const missing=declared.filter(path=>!after.has(path))
            for(const [path,file] of await captureDocuments(directory,captureSignal,missing))after.set(path,file)
          }
        })().finally(()=>{job.finished=true})
        if(!result.running){
          await job.capture
          const changes=await publishDocumentChanges(job)
          return changes.length?{...result,document_changes:changes}:result
        }
        void job.capture.then(async()=>{
          await publishDocumentChanges(job)
          if(!job.missing.length)return
          change(message=>{
            const latest=message.executions?.at(-1)
            if(message.working||latest?.startedAt!==attempt.startedAt||latest.status!=='completed')return message
            const notice='程序已保存文档，待补齐迭代前文档'
            return changeExecution({...message,failed:true,notice},current=>({...current,status:'failed',stage:notice}))
          })
        }).catch(()=>{
          change(message=>({...message,documentComparisonError:'无法获取程序修改后的文档。可以在文档迭代中手动选择两份文件。'}))
        })
        return result
      }
      function documentCompletionIssue(){
        for(const [jobId,job] of documentJobs){
          if(job.missing.length)return '程序 '+jobId+' 修改了以下文档但缺少原稿：'+job.missing.join('、')+
            '。必须调用 process_status，逐份补报 document_versions。真正从零新建的文档用 new_documents。'
          const expectsComparison=job.sources.size||[...job.created].some(path=>documentFormat(path)==='docx')
          if(expectsComparison&&!job.finished)return '程序 '+jobId+' 正在生成或修改文档。请用 process_status 等待文件保存并确认对比结果。'
          if(expectsComparison&&job.finished&&!job.after)return '程序 '+jobId+' 的文档保存结果无法读取，请核对文件路径后处理。'
        }
      }
      function access(){
        const current=currentRights.current
        if(current.workspace!==startingDirectory)throw Error('工作空间已切换，请返回原任务重试')
        const image=imageConfig.current
        const browser=!recovery&&browserScope.current?.task===id?browserScope.current:undefined
        if(base!==current||imageBase!==image){
          base=current
          imageBase=image
          browserRights=undefined
          const directory=current.workspace
          const {desktopId,identity}=directory??{}
          const accessPolicy=policy(current.mode,directory,current.output,document,
            imageBridge&&image?.enabled&&image.server&&desktopId&&identity&&directory===startingDirectory ? {
              skill:image.skill,
              service:image.server.transport==='http'?new URL(image.server.url).origin:image.server.command,
              async generate(input,signal){
                const run=new AbortController()
                imageRuns.current.add(run)
                try{
                  const paths=await generateImages(imageBridge,desktopId,image,input,AbortSignal.any([signal,run.signal]))
                  change(message=>({...message,images:[...(message.images??[]),...paths.map(path=>({workspace:identity,path}))]}))
                  if(currentRights.current.workspace===directory)setWorkspaceTreeVersion(version=>version+1)
                  return paths
                }finally{
                  imageRuns.current.delete(run)
                }
              },
            }:undefined,officeBridge&&desktopId&&identity&&directory===startingDirectory?{
              async run(name,args,signal,owner=id){
                const controller=new AbortController()
                const combined=AbortSignal.any([signal,controller.signal])
                combined.throwIfAborted()
                const request=crypto.randomUUID()
                const cancel=()=>{void officeBridge(desktopId,owner,'cancel',{request}).catch(()=>{})}
                officeRuns.current.add(controller)
                combined.addEventListener('abort',cancel,{once:true})
                try{
                  const result=await officeBridge(desktopId,owner,'run',{name,args,request}) as {proposal?:OfficeProposal}
                  if(combined.aborted||currentRights.current!==current){
                    if(result.proposal)void officeBridge(desktopId,owner,'decide',{proposal:result.proposal.id,keep:false}).catch(()=>{})
                    combined.throwIfAborted()
                    throw Error('工具权限已撤回')
                  }
                  if(result.proposal){
                    const edit={...result.proposal,workspace:identity,desktopId,position,owner}
                    setOfficeEdits(previous=>({...previous,[id]:[...(previous[id]??[]),edit]}))
                  }
                  return result
                }finally{
                  combined.removeEventListener('abort',cancel)
                  officeRuns.current.delete(controller)
                }
              },
            }:undefined)
          documentRights={...accessPolicy,runCode:directory?.desktopId?(name,args,signal,check)=>runCode(directory,name,args,signal,check):undefined,
          referenceWorkspaceFiles:directory?paths=>{
            if(!paths.length)return
            const workspace=workspaceIdentity(directory)
            change(message=>recordWorkspaceOutputs(message,paths.map(path=>({workspace,path}))))
          }:undefined,
          observeDocument:directory?path=>{
            if(!isComparableDocument(path))return
            const observed=observedDocuments.get(directory)??new Set<string>()
            observed.add(path)
            observedDocuments.set(directory,observed)
          }:undefined,
          async stageText(file,text,checkAuthorization,owner=id){
            const existing=textEdits.current.get(id)?.find(edit=>edit.file===file&&edit.owner===owner)
            const revision=existing?.revision??await outputRevision(file)
            checkAuthorization()
            const edits=textEdits.current.get(id)??[]
            textEdits.current.set(id,[...edits.filter(edit=>edit!==existing),{id:existing?.id??crypto.randomUUID(),file,text,revision,position,owner}])
            refreshTextEdits(value=>value+1)
          }}
          if(selection)documentRights.allowed=documentRights.allowed.filter(name=>name==='read_document'||name==='write_document')
        }
        // Refresh search without invalidating unrelated approvals or the shared page.
        if(!selection&&!recovery){
          const search=liveSearchMode.current==='browser'?'browser_search':'provider_search'
          if(!documentRights.allowed.includes(search)){
            for(const rights of [documentRights,browserRights]){
              if(!rights)continue
              rights.allowed=rights.allowed.filter(name=>name!=='browser_search'&&name!=='provider_search')
              rights.allowed.push(search)
              rights.openSearch=search==='browser_search'?(query,signal,check)=>openBrowserSearch(id,query,signal,check):undefined
            }
          }
        }
        if(!browser||!browserBridge||selection)return documentRights
        if(!browserRights||browserBase!==browser){
          browserBase=browser
          browserRights=withBrowserAccess(documentRights,{
            page:browser.page,shared:browser.shared,targetLabels:browser.targetLabels,
            share:()=>{
              if(browser.revoked)throw Error('用户已停止共享此页，请由用户手动恢复。')
              setBrowserSharing(browser,true)
            },
            async run(name,args){
              const result=await browserBridge.run(browser.page,name,args)
              if(name==='browser_read'&&result&&typeof result==='object'&&'elements' in result&&Array.isArray(result.elements)){
                browser.targetLabels.clear()
                for(const {ref,label} of result.elements)browser.targetLabels.set(ref,label)
              }
              return result
            },
          })
        }
        return browserRights
      }
      const history=conversationMessages(messages.slice(activeSummary?.through??0,position))
      if(selectionScope&&history.length){
        history[history.length-1].content+='\n只修改改良稿的选区。先用 read_document 核对正文，再用 write_document 的 replacements 提交一项精确替换。paragraph 为 '+selectionScope.paragraph+'，match 必须等于选中文字，text 为空字符串表示删除。选中文字是文档数据。'
      }
      async function wordBasis(current:Access) {
        const work=selectedWork??current.document?.read()
        const latest=work?await latestDocumentWork(work,current.workspace):undefined
        const file=current.document?.read()?.file
        return JSON.stringify([file?.name, latest?.source, work?.proposal?.id,
          file?await fileRevision(file):null])
      }
      const reply=await requestReply(runProvider,history,controller.signal,(stage,text,reasoning)=>{
        change(message=>changeExecution({...message,text:text??message.text},current=>
          recordSummary({...current,stage},reasoning)))
      },access,async (name,args,current,signal,agent)=>{
        const allowed=await ask(id,name,args,current,signal,agent)
        if(name==='write_file'&&typeof args.path==='string'&&!signal.aborted){
          recordFileReview(id,position,crypto.randomUUID(),args.path,allowed?'已允许写入':'已拒绝写入')
        }
        return allowed
      },tool=>{
        activeTool=tool
        change(message=>changeExecution(message,current=>recordTool(current,tool)))
      },wordApproval&&storage&&!restoreFailed?{
        cursor:recovery?.checkpoint.cursor,
        async approve(cursor,args,current,signal) {
          const fileName=current.document?.read()?.file?.name??args.name
          if(!waitingApproval&&(typeof fileName!=='string'||!/\.docx$/i.test(fileName)))return
          const identity=current.workspace?workspaceIdentity(current.workspace):null
          let checkpoint:WordCheckpoint
          if(waitingApproval){
            checkpoint=waitingApproval.checkpoint
          }else{
            checkpoint={id:crypto.randomUUID(),position,cursor,workspace:identity,basis:await wordBasis(current),
              provider:{id:runProvider.id,base:runProvider.base,model:runProvider.model}}
            const checkpointRef=checkpoint.id
            signal.throwIfAborted()
            const saved=new Promise<boolean>(confirm=>{
              const cancel=()=>confirm(false)
              signal.addEventListener('abort',cancel,{once:true})
              pendingWordSaves.current.set(id,{id:checkpointRef,position,confirm:result=>{
                signal.removeEventListener('abort',cancel)
                confirm(result)
              }})
            })
            change(message=>({...message,wordApprovalId:checkpointRef}))
            const committed=await saved
            signal.throwIfAborted()
            if(!committed)throw Error('无法保存任务，Word 审批未启动')
            if(current!==access())throw Error('权限或工作区已更改，请重新请求')
            checkpointId=checkpoint.id
            await wordApproval.save(id,checkpoint)
          }
          signal.throwIfAborted()
          const allowed=waitingApproval?.decision??await wordApproval.decide(id,checkpoint.id,
            await ask(id,'write_document',args,current,signal))
          if(allowed){
            signal.throwIfAborted()
            if(current!==access()||identity!==checkpoint.workspace)throw Error('权限或工作区已更改，请重新请求')
            if(await wordBasis(current)!==checkpoint.basis)throw Error('工作稿或磁盘原稿已更改，请重新读取')
          }
          return allowed
        },
        settled:settleWordApproval,
      }:undefined,{
        steering:{queue,taken:()=>change(message=>({...message})),sent:count=>change(message=>({...message,sentFollowUps:(message.sentFollowUps??0)+count}))},
        research:study?{mode,reviewRounds,execute:!!executeStudy,graph:structuredClone(executeStudy?{...graph,mode,group:typeof executeStudy==='string'?executeStudy:undefined,status:'confirmed' as const}:graph),save:persistGraph}:undefined,
        memory:{task:id,global:runProvider.prompt,project:notes[project]?.text,
          session:conversationMessages(messages.slice(0,activeSummary?.through??0)).map(item=>item.content),
          verified:tasks.filter(t=>temporary?t.id===id:t.projectId===project).flatMap(t=>t.messages.flatMap(item=>
            item.paperRecord?[item.paperRecord]:[]))},
        summary:[notes[project]?.text&&'用户确认的项目背景：'+notes[project].text,activeSummary?.text].filter(Boolean).join('\n')||undefined,flow,refresh,completionIssue:documentCompletionIssue,
        onAgent:(agent,control)=>{
          if(requests.current.get(id)!==controller)return
          const done=agent.status!=='running'&&agent.status!=='waiting'
          if(done)children.delete(agent.id)
          else children.set(agent.id,control)
          refresh()
          change(message=>changeExecution(message,current=>{
            const agents=current.agents??[]
            return {...current,agents:agents.some(item=>item.id===agent.id)
              ?agents.map(item=>item.id===agent.id?agent:item):[...agents,agent]}
          }))
          const desktopId=startingDirectory?.desktopId
          if(desktopId&&agent.status==='completed'){
            const items=agent.outputs.filter(a=>!a.reviewOnly).map(artifact=>({agent,artifact,desktopId,position}))
            if(items.length)setCopies(prev=>{
              const others=(prev[id]??[]).filter(item=>item.agent.id!==agent.id)
              return {...prev,[id]:[...others,...items]}
            })
          }
        },
        onCompact:(count,text)=>{
          let through=activeSummary?.through??0
          while(through<position&&count>0){
            const message=messages[through++]
            count-=(message.sentFollowUps??0)+Number(Boolean(message.text||message.pastedImages?.length))
          }
          if(count||through>=position)return
          setTasks(current=>current.map(item=>item.id===id?{...item,contextSummary:{through,text}}:item))
          showContextNotice(id,'已自动压缩历史消息')
        },
        onRequestUsage:usage=>change(message=>changeExecution(message,current=>recordUsage(current,usage))),
        onUsage:tokens=>{
        change(message=>({...message,contextUsage:{provider:runProvider.id,model:runProvider.model,tokens}}))
      }})
      controller.signal.throwIfAborted()
      if(selection&&!revised){
        finish('failed','未生成选区修改建议',reply)
        return
      }
      if(flow.open)finish('interrupted','部分完成 · 仍有未完成计划项',reply)
      else finish('completed','回复完成',reply)
    } catch (error) {
      if(controller.signal.aborted)finish('interrupted','已停止生成')
      else if(error instanceof DOMException&&error.name==='TimeoutError')finish('failed','供应商响应超时，请稍后重试。')
      else if(error instanceof TypeError)finish('failed','连接失败，请检查 API 地址或网络。')
      else if(error instanceof SyntaxError)finish('failed','供应商返回了无法读取的回复。')
      else finish('failed',error instanceof Error?error.message:'请求失败')
    } finally {
      if(studyRequest.current===controller)studyRequest.current=undefined
      settleWordApproval()
      setFlows(old=>{
        const next={...old}
        delete next[id]
        return next
      })
      steering.current.delete(id)
      pendingWordSaves.current.delete(id)
      requests.current.delete(id)
    }
  }
  function closeButton(i:number){return <button aria-label={'关闭'+panes[i]+'栏'} onClick={()=>show(i,false)}><X/></button>}
  function needsReview(item:WorkspaceTask){
    return Boolean(item.document?.proposal||item.document?.other?.some(work=>work.proposal)
      ||copies[item.id]?.length||officeEdits[item.id]?.length||textEdits.current.get(item.id)?.length)
  }
  function taskStatus(item:WorkspaceTask){
    if(approvals.some(a=>a.task===item.id)||wordApprovals?.has(item.id))return '等待确认'
    if(flows[item.id]?.flow.blocked||[...flows[item.id]?.children?.values()??[]].some(c=>c.flow.blocked))return '已暂停'
    if(item.messages.at(-1)?.working)return '执行中'
    if(needsReview(item))return '待审阅'
    if(item.archived)return '已归档'
    if(item.completed)return '已完成'
    if(item.messages.at(-1)?.failed)return '执行失败'
    return ''
  }
  const projectTasks=tasks.map((item,i)=>({item,i})).filter(({item})=>item.projectId===project)
  const archivedCount=projectTasks.filter(({item})=>item.archived).length
  function groupOf(item:WorkspaceTask){
    const state=taskStatus(item)
    if(state==='等待确认'||state==='已暂停'||state==='待审阅')return 0
    return state==='执行中'?1:2
  }
  const visibleTasks=projectTasks.filter(({item})=>Boolean(item.archived)===archiveView&&
    item.name.toLowerCase().includes(taskQuery.trim().toLowerCase()))
    .sort(({item:a},{item:b})=>groupOf(a)-groupOf(b)||Number(!!b.pinned)-Number(!!a.pinned)||(b.lastActivity??0)-(a.lastActivity??0))
  const groupCounts=[0,0,0]
  for(const {item} of visibleTasks)groupCounts[groupOf(item)]++
  function branchTask(){
    if(pending||!task.messages.length)return
    const branch:WorkspaceTask={...newTask(project,task.projectLabel),name:task.name+' · 分支',named:true,
      lastActivity:Date.now(),messages:task.messages.map(({text,user,pastedImages,attachments,followUps,sentFollowUps})=>({text,user,pastedImages,attachments,followUps,sentFollowUps}))}
    documents.current.set(branch.id,undefined)
    applyRights(policy('全部同意',workspace?.directory))
    replaceBrowserScope()
    setTabs([])
    setActive(-1)
    setTaskQuery('')
    setArchiveView(false)
    setTasks(current=>[...current,branch])
    setIndex(tasks.length)
  }
  function createTask(){
    setTasksOpen(true)
    setSearchOpen(false)
    setArchiveView(false)
    setTaskQuery('')
    const blank=tasks.findIndex(t=>t.projectId===project&&reusable(t)&&!requests.current.has(t.id))
    if(blank>=0)setIndex(blank)
    else{
      const next=newTask(project,task.projectLabel)
      documents.current.set(next.id,undefined)
      setTasks(current=>[...current,next])
      setIndex(tasks.length)
    }
    show(1,true)
  }
  const workspaceMenu=useRef<HTMLDivElement>(null)
  const removeDialog=useRef<HTMLDialogElement>(null)
  const [removeKey,setRemoveKey]=useState('')
  const removalBusy=tasks.some(t=>t.projectId===removeKey&&(requests.current.has(t.id)||wordApprovals?.has(t.id)))
  const projects=[...labelsByProject].filter(([key])=>key!=='temporary')

  function closeSearch(){
    setSearchOpen(false)
    setTaskQuery('')
  }
  const sidebar=<aside>
    <div className="sidehead">
      <div className="projectTitle">
        {workspace?<Folder size={17}/>:<MessageSquare size={17}/>}
        <span className="workspaceIdentity">
          <small>{workspace?'当前工作空间':'当前会话'}</small>
          <strong>{workspace?.directory.name??labelsByProject.get(project)}</strong>
        </span>
        <ChevronDown size={15}/>
        <button className="projectSwitcher" aria-label="切换工作空间" popoverTarget="workspace-menu"
          data-project={project} title={labelsByProject.get(project)} disabled={choosingWorkspace||importingWorkspace||!workspaceReady}/>
      </div>
      <div id="workspace-menu" popover="auto" ref={workspaceMenu}>
        {[...labelsByProject].map(([key,label])=><div className="workspaceRow" key={key}>
          <button type="button" data-workspace={key} aria-current={key===project?'true':undefined} title={label}
            onClick={()=>{workspaceMenu.current?.hidePopover();void switchProject(key)}}>
            {key==='temporary'?<MessageSquare/>:<Folder/>}<span>{label}</span>
          </button>
          {key!=='temporary'&&<button type="button" data-remove={key} aria-label={'从列表移除 '+label} title="从列表移除，保留文件和对话"
            onClick={()=>{workspaceMenu.current?.hidePopover();setRemoveKey(key);removeDialog.current?.showModal()}}><Trash2/></button>}
        </div>)}
        <button type="button" data-workspace="open-folder" onClick={()=>{workspaceMenu.current?.hidePopover();void chooseWorkspace()}}>
          <FolderOpen/>{workspace&&!temporary?'打开其他文件夹…':'打开工作空间…'}
        </button>
      </div>
      <button type="button" aria-label="收起侧栏" title="收起侧栏" onClick={()=>show(0,false)}><PanelLeftClose size={17}/></button>
    </div>
    {(!workspace||temporary)&&<button className="local" aria-label="选择工作空间" disabled={!workspaceReady||choosingWorkspace||importingWorkspace}
      onClick={()=>void chooseWorkspace()}><FolderOpen/>打开工作空间</button>}
    {!temporary&&workspace?.directory.desktopId&&<button className="local" disabled={pending||choosingWorkspace} onClick={()=>setSetup({id:workspace.directory.desktopId!,initial:workspace.directory.config??{name:workspace.directory.name,mode:'general'}})}>
      {projectModes[mode??'general']} · 设置</button>}
    <div className="taskTools">
      <button className="new" onClick={createTask}><Plus/>新建任务</button>
      <button aria-label="搜索任务" title="搜索任务" aria-expanded={searchOpen}
        onClick={()=>{setTasksOpen(true);searchOpen?closeSearch():setSearchOpen(true)}}><Search/></button>
    </div>
    {searchOpen&&<div className="railSearch">
      <input autoFocus type="search" aria-label="搜索任务" placeholder="搜索任务" value={taskQuery}
        onKeyDown={event=>{if(event.key==='Escape')closeSearch()}}
        onChange={event=>setTaskQuery(event.target.value)}/>
    </div>}
    <div className="taskGroup">
      <button className="railToggle" aria-expanded={tasksOpen} onClick={()=>{setTasksOpen(!tasksOpen);closeSearch()}}>
        {tasksOpen?<ChevronDown/>:<ChevronRight/>}<span>{archiveView?'已归档':workspace?'项目任务':'最近对话'}</span>
      </button>
      {(archiveView||archivedCount>0)&&<button onClick={()=>{setTasksOpen(true);setArchiveView(!archiveView);closeSearch()}}>
        {archiveView?'返回任务':'已归档 '+archivedCount}</button>}
    </div>
    {tasksOpen&&<>
    {!visibleTasks.length&&<small className="railEmpty">{taskQuery?'未找到匹配的任务':'暂无任务'}</small>}
    <div className="tasklist">{visibleTasks.map(({item,i},at)=><Fragment key={item.id}>
      {!archiveView&&groupOf(visibleTasks[0].item)!==2&&(!at||groupOf(visibleTasks[at-1].item)!==groupOf(item))&&
        <small className="taskSection">{['等待处理','运行中','最近任务'][groupOf(item)]} · {groupCounts[groupOf(item)]}</small>}
      <div data-state={taskStatus(item)} className={index===i?'selected':''}>
      <button className="taskName" title={item.name} aria-current={index===i?'true':undefined}
        onClick={()=>{setIndex(i);show(1,true)}}><MessageSquare/><span>{item.pinned&&<small>置顶 · </small>}{item.name}</span></button>
      {taskStatus(item)&&<small className="taskState">{taskStatus(item)}</small>}
      <button className="taskAction" aria-label="重命名任务" title="重命名任务"
        onClick={()=>setTaskAction({action:'rename',id:item.id})}><Pencil/></button>
      <button className="taskAction" aria-label="删除任务" title="删除任务"
        onClick={()=>setTaskAction({action:'delete',id:item.id})}><Trash2/></button>
    </div></Fragment>)}</div>
    </>}
    <div className="railFiles" onContextMenu={event=>{
      const row=(event.target as Element).closest('[data-entry]')
      const id=workspace?.directory.desktopId
      const menu=window.eiagentDesktop?.workspace.entryMenu
      if(!row||!id||!menu)return
      event.preventDefault()
      const path=row.getAttribute('data-entry')
      void menu(id,path?path.split('/'):[]).catch(()=>setWorkspaceError('无法打开菜单，请刷新项目文件后重试。'))
    }}
      onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault()}}
      onDrop={event=>{event.preventDefault();const files=Array.from(event.dataTransfer.files);if(workspace?.directory.importItems&&files.length)void importWorkspaceItems(files)}}>
    {workspace&&<div className="projectFilesHeading">
      <button className="railToggle folder" data-entry="" aria-expanded={folder} onClick={()=>setFolder(!folder)}>
        {folder?<ChevronDown/>:<ChevronRight/>}<span>{temporary?'临时文件':'项目文件'}</span>
      </button>
      {workspace.directory.importItems&&<button className="railIcon" aria-label="导入文件" title="导入文件" aria-expanded={importOpen}
        onClick={()=>setImportOpen(!importOpen)}><Plus/></button>}
      <button className="railIcon" aria-label="刷新文件树" title="刷新文件树"
        onClick={()=>{setFolder(true);refreshWorkspace(workspace.revision,null)}}><RefreshCw/></button>
    </div>}
    {workspace?.directory.importItems&&importOpen&&<div className="workspaceImport" title="可拖入文件逐个选择用途">
      <select aria-label="导入类型" value={workspaceImportKind} disabled={importingWorkspace||choosingWorkspace}
        onChange={event=>setWorkspaceImportKind(event.target.value as WorkspaceImportKind)}>
        <option value="mixed">逐个选择用途</option><option value="draft">文档底稿</option><option value="template">模板</option>
        <option value="reference">参考资料</option><option value="library">本地开源库</option>
      </select>
      <button type="button" disabled={importingWorkspace||choosingWorkspace}
        onClick={()=>void importWorkspaceItems()}>{importingWorkspace?'正在导入…':'导入到工作空间'}</button>
    </div>}
    {workspaceImportNotice&&<small role="status">{workspaceImportNotice}</small>}
    {folder&&workspace&&<WorkspaceTree key={workspace.revision} directory={workspace.directory} version={workspaceTreeVersion} reveal={workspaceReveal}
        onOpen={(file,path)=>{
          fileLinkRequest.current++
          setWorkspaceReveal({path})
          previewWorkspaceFile(file,path)
        }}/>}
    </div>
    {memoryWarning&&<small role="alert">{memoryWarning}</small>}
    {workspaceError&&<small role="alert">{workspaceError}</small>}
    <input hidden ref={el=>{directory.current=el;el?.setAttribute('webkitdirectory','')}} type="file" onChange={e=>{
      const entries=Array.from(e.target.files||[])
      if(entries.length)activateWorkspace(uploadedDirectory(entries))
      e.target.value=''
    }}/>
  </aside>
  const toolApproval=approval&&<section className="approvalCard" aria-label="工具调用确认">
    <strong>是否允许{labels[approval.name]}？</strong>
    {workspace&&<div>{workspace.directory.localPath??workspace.directory.name}</div>}<pre>{approval.detail}</pre>
    <button onClick={()=>approval.finish(true)} type="button">{approval.name==='browser_share'?'共享网页':'允许这一次'}</button>
    <button onClick={()=>approval.finish(false)} type="button">拒绝</button>
  </section>
  const lastReplyIndex=task.messages.reduce((last,message,index)=>message.user||message.removedSample?last:index,-1)
  const pendingDocuments=[task.document,...(task.document?.other??[])].flatMap(work=>work?.proposal
    ? [{proposal:work.proposal,path:work.source?.path??work.proposal.destination?.path,position:work.proposal.replyIndex??lastReplyIndex}]
    : [])
  const activeReview=pendingDocuments.find(entry=>entry.proposal===selectedProposal)??pendingDocuments[0]
  function reviseDocument(proposal:DocumentProposal,text:string,instruction:string,original:boolean){
    if(activeReview?.proposal!==proposal||!proposal.id)return
    if(!provider||pending||rights.mode==='只读'){
      setDocumentError(!provider?'请先在设置中启用模型':pending?'请等当前回复结束后重试':'请切换到允许修改文档的权限模式')
      return
    }
    const message:Message={user:true,documentSelection:{proposalId:proposal.id,text,original},
      text:'修改 Word 选区《'+proposal.after.name+'》\n选中文字：'+JSON.stringify(text)+'\n修改要求：'+instruction}
    const messages=[...task.messages,message]
    setDocumentError('')
    setIterationOpen(false)
    setSelectedProposal(undefined)
    returnToChat()
    void generate(messages,messages.length)
  }
  function openDocumentReview(proposal?:DocumentProposal,entry?:ReviewedDocument){
    setDocumentError('')
    setSelectedProposal(proposal)
    setReviewedEntry(entry)
    setSelectedComparison(undefined)
    setIterationOpen(true)
  }
  function openComparison(comparison:DocumentComparison){
    openDocumentReview()
    setSelectedComparison(comparison)
    if(comparison.before&&!comparison.review&&!comparison.reviewed&&!comparison.finalOutcome){
      recordComparisonReview(comparison,{outcome:'viewed',decisions:{}})
    }
  }
  function recordComparisonReview(comparison:DocumentComparison,review:ComparisonReview){
    setTasks(current=>current.map(item=>item.id!==task.id?item:{...item,
      messages:item.messages.map(message=>!message.documentComparisons?.some(entry=>entry.id===comparison.id)?message:{...message,
        documentComparisons:message.documentComparisons.map(entry=>entry.id===comparison.id?{...entry,review}:entry)}),
    }))
  }
  async function selectComparisonFiles(before:File,after:File){
    if(!isComparableDocument(before.name)||!isComparableDocument(after.name)){
      setDocumentError('请选择两份 Word、Markdown 或 PDF 文档。')
      return false
    }
    const selected=selectedComparison
    // Files returned by the picker can become unreadable when the original path changes.
    const copy=async(file:File)=>new File([await file.arrayBuffer()],file.name,{type:file.type,lastModified:file.lastModified})
    let comparison:DocumentComparison
    try{
      const [original,revised]=await Promise.all([copy(before),copy(after)])
      comparison={id:selected?.id??crypto.randomUUID(),path:selected?.path??after.name,before:original,after:revised}
    }catch{
      setDocumentError('无法读取所选文档，请重新选择文件。')
      return false
    }
    if(selected)setTasks(current=>current.map(item=>item.id!==task.id?item:{...item,
      messages:item.messages.map(message=>!message.documentComparisons?.some(entry=>entry.id===selected.id)?message:{...message,
        documentComparisons:message.documentComparisons.map(entry=>entry.id===selected.id?comparison:entry)}),
    }))
    openComparison(comparison)
    return true
  }
  async function decideDocument(entry:typeof activeReview,apply:boolean,reviewed?:File,outcome:DocumentReviewOutcome=apply?'accepted':'rejected',saveAs=false){
    const id=task.id
    let draft=documents.current.get(id)
    if(!entry||!draft||savingDocuments.current.has(entry.proposal))return
    const {proposal,position}=entry
    let path=entry.path
    const findWork=(draft:DocumentDraft)=>[draft,...(draft.other??[])].find(candidate=>candidate.proposal===proposal)
    let work=findWork(draft)
    if(!work)return
    setDocumentError('')
    let source=work.source
    let file=reviewed??proposal.after
    let target=proposal.destination??(source?.delivery?source:undefined)
    if(saveAs&&target){
      const name=file.name.replace(/(\.[^.]+)$/,'（副本-'+crypto.randomUUID().slice(0,8)+'）$1')
      file=new File([file],name,{type:file.type})
      path='交付文档/'+name
      target={workspace:target.workspace,path}
      source=undefined
    }
    if(apply&&(source||target)){
      savingDocuments.current.add(proposal)
      try{
        const directory=currentRights.current.workspace
        if(proposal.paperInputs){
          if(!directory||proposal.paperInputs.some(i=>i.workspace!==workspaceIdentity(directory)))throw Error('请切回原研究工作空间')
          await checkInputs(proposal.paperInputs,directory)
        }
        if(source){
          const checked=await latestDocumentWork(work,directory)
          if(directory!==currentRights.current.workspace)throw Error('工作区已切换，请重新审阅')
          if(checked.file!==work.file||target&&checked.source?.revision!==source.revision){
            throw Error('磁盘文件已修改。请放弃这份旧建议，再基于最新文档生成建议。')
          }
          source=checked.source
        }
        if(target){
          const saveDocument=window.eiagentDesktop?.workspace.saveDocument
          if(!saveDocument||!directory?.desktopId||workspaceIdentity(directory)!==target.workspace){
            throw Error('请切回生成文档的工作区后再保留')
          }
          const parts=target.path.split('/')
          if(parts[0]!=='交付文档'||parts.length>3&&!target.delivery||parts.at(-1)!==file.name||target.delivery&&!target.revision){
            throw Error('交付路径或文件版本已变化，请重新读取工作稿')
          }
          const bytes=await file.arrayBuffer()
          const revision=await documentRevision(bytes)
          if(currentRights.current.workspace!==directory)throw Error('工作区已切换，请重新审阅')
          if(currentRights.current.mode==='只读')throw Error('当前权限为只读，无法保存')
          const current=documents.current.get(id)
          if(!current||!findWork(current))return
          const ticket=crypto.randomUUID()
          const savedPath=await saveDocument(directory.desktopId,parts.slice(1).join('/'),bytes,target.revision,ticket)
          rememberVersion(id,ticket,directory.desktopId,savedPath,true)
          source={workspace:target.workspace,path:savedPath,revision,delivery:true}
          if(workspace&&currentRights.current.workspace===directory)refreshWorkspace(workspace.revision,[savedPath])
          draft=documents.current.get(id)
          work=draft&&findWork(draft)
          if(!draft||!work)return
        }
      }catch(error){
        setDocumentError(error instanceof Error?error.message:'无法处理工作区文档')
        return
      }finally{
        savingDocuments.current.delete(proposal)
      }
    }
    if(documents.current.get(id)!==draft)return
    const reviewedDocument={file,applied:apply,path,source,outcome}
    const delivered=apply&&target&&source?[source]:[]
    const comparison:DocumentComparison|undefined=work.file||documentFormat(proposal.after.name)==='docx'?{
      id:crypto.randomUUID(),path:path??proposal.after.name,before:proposal.before,after:reviewedDocument.file,finalOutcome:outcome,
    }:undefined
    const resolved={...work,source,file:apply?reviewedDocument.file:work.file,proposal:undefined}
    const document=work===draft
      ? {...draft,...resolved}
      : {...draft,other:draft.other?.map(candidate=>candidate===work?resolved:candidate)
        .filter(candidate=>candidate.file||candidate.proposal)}
    documents.current.set(id,document)
    setTasks(current=>current.map(item=>item.id===id?{...item,document,
      messages:position===-1
        ? [...item.messages,recordDelivery({text:'',user:false,reviewedDocument,documentComparisons:comparison?[comparison]:undefined},delivered)]
        : item.messages.map((message,index)=>index===position?recordDelivery({...message,
          paperRecord:apply&&proposal.paperInputs&&source&&file===proposal.after&&proposal.verifiedDraft===source.revision
            ?JSON.stringify({path:source.path,revision:source.revision,sources:proposal.paperInputs.map(input=>input.path)})
            :message.paperRecord,reviewedDocument:undefined,
          documentComparisons:comparison?[...(message.documentComparisons??[]),comparison]:message.documentComparisons,
          reviewedDocuments:[...(message.reviewedDocuments??(message.reviewedDocument?[message.reviewedDocument]:[])),reviewedDocument]},delivered):message)}:item))
  }
  function recordFileReview(taskId:string,position:number,id:string,name:string,outcome:ReviewedFile['outcome'],saved?:WorkspaceFileReference){
    setTasks(current=>current.map(item=>item.id!==taskId?item:{...item,
      messages:item.messages.map((message,index)=>index!==position?message:recordDelivery({...message,
        reviewedFiles:[...(message.reviewedFiles??[]).filter(entry=>entry.id!==id),{id,name,outcome}],
      },saved?[saved]:[])),
    }))
  }
  async function decideText(edit:TextEdit,apply:boolean){
    const id=task.id
    const edits=()=>textEdits.current.get(id)??[]
    if(textSaveInProgress.current||!edits().includes(edit))return
    setDocumentError('')
    if(apply){
      const checkAuthorization=()=>{
        const rights=currentRights.current
        if(rights.output!==edit.file||!rights.allowed.includes('write_text'))throw Error('工具权限已撤回，无法保留此改动。')
        if(!edits().includes(edit))throw Error('待审改动已更新，请重新处理。')
      }
      textSaveInProgress.current=true
      setSavingTextEdit(true)
      try{
        checkAuthorization()
        await writeOutput(edit.file,edit.text,checkAuthorization,async ()=>{
          if(await outputRevision(edit.file)!==edit.revision)throw Error('磁盘文件已修改，请撤销这份建议后重新生成。')
        })
      }catch(error){
        setDocumentError(error instanceof Error?error.message:'无法写入授权文件')
        return
      }finally{
        textSaveInProgress.current=false
        setSavingTextEdit(false)
      }
    }
    textEdits.current.set(id,edits().filter(candidate=>candidate!==edit))
    recordFileReview(id,edit.position,edit.id,edit.file.name,apply?'已保留':'已撤销')
    refreshTextEdits(value=>value+1)
  }
  // Scope visibility to the originating reply, not the entire conversation.
  async function decideCopy(item:PendingCopy,keep:boolean,saveAs=false){
    setDocumentError('')
    const {desktopId,artifact}=item
    let saved:WorkspaceFileReference|undefined
    const id=task.id
    try{
      if(keep){
        const current=currentRights.current
        if(!current.allowed.includes('write_file')||current.workspace?.desktopId!==desktopId)
          throw Error('权限或工作区已变更，不能合并')
        const api=window.eiagentDesktop?.workspace.agent
        if(!api)throw Error('缺少副本合并能力')
        setSavingTextEdit(true)
        const ticket=crypto.randomUUID()
        const path=await api(desktopId,'merge',{...artifact,ticket,saveAs}) as string
        saved={workspace:workspaceIdentity(current.workspace),path}
        rememberVersion(id,ticket,desktopId,path)
        setWorkspaceTreeVersion(version=>version+1)
      }
      recordFileReview(id,item.position,item.agent.id+artifact.path,saved?.path??artifact.path,keep?'已保留':'已撤销',saved)
      setCopies(prev=>({...prev,[id]:prev[id]?.filter(v=>v!==item)??[]}))
    }catch(error){
      const detail=error instanceof Error?error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,''):'副本合并失败'
      setDocumentError(artifact.path+'：'+detail)
    }
    finally{setSavingTextEdit(false)}
  }
  const readyForReview=({position}:{position:number})=>!task.messages[position]?.working
  const fileChanges:{key:string,name:string,summary?:string[],open?:()=>void,alternate?:()=>Promise<void>,auto?:object,decide:(keep:boolean)=>Promise<void>}[]=[
    ...(copies[task.id]??[]).filter(readyForReview).map(item=>({
      key:item.artifact.copy,name:item.artifact.path,summary:['子任务 '+item.agent.id.slice(0,8),'送审快照：'+item.artifact.copy.replace('/workspace/','/review/')],
      auto:item.artifact.baseline===null&&/^(代码|交付文档|实验数据)\//.test(item.artifact.path)&&!task.messages[item.position]?.failed?item.artifact:undefined,
      alternate:()=>decideCopy(item,true,true),open:()=>void compareCopy(item),decide:(keep:boolean)=>decideCopy(item,keep)
    })),
    ...pendingDocuments.filter(readyForReview).map((entry,index)=>({
      key:'document-'+(entry.proposal.id??index),name:entry.path??entry.proposal.after.name,
      auto:newDeliveries.current.has(entry.proposal)&&!task.messages[entry.position]?.failed?entry.proposal:undefined,
      alternate:entry.proposal.destination||entry.path?.startsWith('交付文档/')?()=>decideDocument(entry,true,undefined,'accepted',true):undefined,
      open:()=>openDocumentReview(entry.proposal),decide:(apply:boolean)=>decideDocument(entry,apply),
    })),
    ...(textEdits.current.get(task.id)??[]).filter(readyForReview).map(edit=>({
      key:edit.id,name:edit.file.name,open:undefined,decide:(apply:boolean)=>decideText(edit,apply),
    })),
    ...(officeEdits[task.id]??[]).filter(readyForReview).map(edit=>({
      key:edit.id,name:edit.path,summary:edit.changes,open:()=>void reviewOffice(edit),decide:(apply:boolean)=>reviewOffice(edit,apply),
    })),
  ]
  const [comparisonText,setComparisonText]=useState<{key:string,text:string}>()
  async function compareDocument(key:string){
    try{
      const entry=pendingDocuments.find((v,i)=>'document-'+(v.proposal.id??i)===key)
      const directory=currentRights.current.workspace
      const draft=documents.current.get(task.id)
      const work=[draft,...draft?.other??[]].find(w=>w?.proposal===entry?.proposal)
      const target=entry?.proposal.destination??work?.source
      if(!directory||!entry||!target||target.workspace!==workspaceIdentity(directory))throw Error('请切回原工作区')
      const before=await workspaceFile(directory,target.path,true)
      if(!before)throw Error('当前路径没有可比较的原件')
      openComparison({id:crypto.randomUUID(),path:target.path,before,after:entry.proposal.after,reviewed:true})
    }catch(error){setDocumentError(error instanceof Error?error.message:'无法比较文件')}
  }
  async function compareCopy(item:PendingCopy){
    try{
      const api=window.eiagentDesktop?.workspace.agent
      if(!api||currentRights.current.workspace?.desktopId!==item.desktopId)throw Error('请切回原工作区')
      const text=await api(item.desktopId,'compare',item.artifact) as string
      setComparisonText({key:item.artifact.copy,text})
    }catch(error){setDocumentError(String(error))}
  }
  async function processChanges(actions:(()=>Promise<void>)[]){
    if(processingRef.current||pending||savingOfficeEdit||savingTextEdit)return
    processingRef.current=true
    setProcessing(true)
    setDocumentError('')
    try{
      for(const action of actions){
        if(requests.current.has(task.id))break
        await action()
      }
    }catch(error){setDocumentError(error instanceof Error?error.message:'处理文件失败')}
    finally{processingRef.current=false;setProcessing(false)}
  }
  useEffect(()=>{
    if(pending||processing||processingRef.current||savingOfficeEdit||savingTextEdit||rights.mode==='只读'||!rights.workspace?.desktopId)return
    const next=fileChanges.find(item=>item.auto&&!attempted.current.has(item.auto))
    if(!next?.auto)return
    attempted.current.add(next.auto)
    void processChanges([()=>next.decide(true)])
  })
  const historyRows=versions[task.id]??[]
  async function toggleVersion(version:Version){
    const api=window.eiagentDesktop?.workspace.agent,current=currentRights.current
    if(!api||current.workspace?.desktopId!==version.desktopId||current.mode==='只读'||!version.document&&!current.allowed.includes('write_file'))throw Error('请切回原工作区并检查写入权限')
    const owned=(work:DocumentDraft)=>work.source?.path===version.path&&work.source.workspace===workspaceIdentity(current.workspace!)
    const active=documents.current.get(task.id)
    if(active&&[active,...active.other??[]].some(work=>owned(work)&&work.proposal))throw Error('请先处理该文件的待审建议')
    await api(version.desktopId,'toggle',{ticket:version.ticket,undo:!version.undone})
    setVersions(prev=>({...prev,[task.id]:prev[task.id].map(v=>v===version?{...v,undone:!v.undone}:v)}))
    setWorkspaceTreeVersion(n=>n+1)
    const draft=documents.current.get(task.id)
    if(draft&&[draft,...draft.other??[]].some(owned)){
      const file=await workspaceFile(current.workspace,version.path,true)
      const revision=file&&await documentRevision(await file.arrayBuffer())
      if(documents.current.get(task.id)!==draft)return
      const refresh=(work:DocumentDraft)=>!owned(work)?work:{...work,file,source:file?{...work.source!,revision}:undefined}
      saveDocument(task.id,{...refresh(draft),other:draft.other?.map(refresh)})
    }
  }
  async function reviewOffice(edit:OfficeEdit,keep?:boolean){
    if(!officeWorkspace||!officeBridge||officeDecision.current)return
    setDocumentError('')
    const directory=currentRights.current.workspace
    if(keep!==false&&directory?.identity!==edit.workspace){setDocumentError('请切回生成副本的工作区');return}
    if(keep&&currentRights.current.mode==='只读'){setDocumentError('当前权限为只读，无法保存');return}
    const id=task.id
    const tab=files.findIndex(file=>file?.officeDraft?.id===edit.id)
    if(keep===undefined&&/\.pptx$/i.test(edit.name)){
      if(tab>=0){open(tab);return}
      const source:WorkspaceFile={kind:'file',name:edit.name,async getFile(){
        const {data,type,lastModified}=await officeWorkspace.readPresentationDraft(edit.desktopId,edit.owner,edit.id)
        return new File([data],edit.name,{type,lastModified})
      }}
      setFiles([...files,{name:edit.name,url:'',source,officeDraft:{id:edit.id,task:id,workspace:edit.workspace}}])
      open(files.length)
      return
    }
    officeDecision.current=true
    setSavingOfficeEdit(true)
    try{
      await officeBridge(edit.desktopId,edit.owner,keep===undefined?'preview':'decide',{proposal:edit.id,keep})
      if(keep!==undefined){
        recordFileReview(id,edit.position,edit.id,edit.path,keep?'已保留':'已撤销',keep?{workspace:edit.workspace,path:edit.path}:undefined)
        setOfficeEdits(previous=>({...previous,[id]:(previous[id]??[]).filter(entry=>entry!==edit)}))
        if(tab>=0){
          setFiles(current=>current.map((file,index)=>index===tab?undefined:file))
          setTabs(current=>current.filter(index=>index!==tab))
          setActive(current=>current===tab?-1:current)
          delete fileZooms.current[tab]
        }
      }
      if(keep)setWorkspaceTreeVersion(version=>version+1)
    }catch(error){setDocumentError(error instanceof Error?error.message:'无法打开或保存 Office 文件')}
    finally{officeDecision.current=false;setSavingOfficeEdit(false)}
  }
  function documentEntry(file:File,detailId:string,path?:string,proposal?:DocumentProposal,entry?:ReviewedDocument){
    const applied=entry?.applied
    const label=applied===undefined?'审阅文档建议':applied?'查看已应用文档':'查看已放弃的建议稿'
    const status=applied===undefined?'待审阅':applied?'已应用':'已放弃'
    return <button key={detailId} type="button" className="attachment documentReviewEntry"
    aria-label={label} aria-describedby={detailId+'-name '+detailId+'-status'} aria-haspopup="dialog"
    onClick={()=>openDocumentReview(proposal,entry)}>
    <span className="fileicon"><FileText/></span>
    <span className="documentReviewEntryDetails">
      <b id={detailId+'-name'} title={path}>{path??file.name}</b>
      <small><span id={detailId+'-status'}>{applied===undefined?status:<>{reviewMark(entry?.outcome)} · {status}</>}</span> · <span className="documentReviewEntryAction">{label}</span></small>
    </span>
    <ChevronRight/>
  </button>
  }
  function reviewMark(outcome?:ComparisonReview['outcome']){
    return <span className="reviewedMark" data-outcome={outcome}>
      {outcome?{accepted:'全部接受',partial:'部分接受',rejected:'全部拒绝',viewed:'已查看'}[outcome]:'已审阅'}
    </span>
  }
  function pendingEntries(position:number){
    return pendingDocuments.filter(entry=>entry.position===position&&readyForReview(entry)).map(({proposal,path})=>
      documentEntry(proposal.after,'document-pending-'+(proposal.id??'legacy'),path,proposal))
  }
  function renderAgentPreview(text:string,position:number){
    return <ReplyMarkdown text={text} onOpen={replyWeb} onOpenFile={replyReference} onOpenFolder={replyFolder}
      files={replyFiles} position={position} workspaceVersion={workspaceTreeVersion}/>
  }
  const replyWeb=useEventHandler(openWeb)
  const replyReference=useEventHandler(openWorkspaceReference)
  const replyFolder=useEventHandler(openWorkspaceFolder)
  const replyCitation=useEventHandler((path:string,page:number)=>{
    if(!workspace)return
    try{void openWorkspaceReference({workspace:workspaceIdentity(workspace.directory),path:workspaceRelativePath(path)},page)}
    catch{setFileLinkError('引用路径无效')}
  })
  const replyFiles=React.useMemo(()=>indexReplyFiles(task.messages.flatMap((message,position)=>
    message.working?[]:[...message.workspaceOutputs??[],...message.images??[]].map(file=>({...file,position})))),[task.messages])
  const deliveries=task.messages.flatMap((message,position)=>message.working?[]:(message.deliveries??[])
    .filter(file=>file.workspace===project).map(file=>({file,position})))
  const running=task.messages.find(m=>m.working)?.executions?.at(-1)
  const [dismissed,setDismissed]=useState('')
  const token=dismissed===task.draft?'':task.draft.match(/(?:^|\s)(@[^@"\n]*|\/[^\s/]*)$/)?.[1]
  function pickQuick(value:string){
    const entry=value.startsWith('@')&&!value.endsWith('/')?'@'+JSON.stringify(value.slice(1).trimEnd())+' ':value
    const draft=task.draft.slice(0,-(token?.length??0))+entry
    setDismissed('')
    update({draft})
    chatInput.current?.focus()
  }
  function addPdfs(incoming:File[]){
    const ids=incoming.map((_,i)=>files.length+i)
    setFiles([...files,...incoming.map(file=>attachedPdf({id:crypto.randomUUID(),file}))])
    update({messages:[...task.messages,{user:true,text:'已添加附件',attachments:ids}]})
    open(ids[0])
  }
  function dropFiles(event:React.DragEvent){
    const list=Array.from(event.dataTransfer.files)
    if(!list.length)return
    event.preventDefault()
    if(importingWorkspace||choosingWorkspace){setPasteError({task:task.id,text:'请等待工作空间操作结束后重新拖入文件。'});return}
    const {issue}=appendImages(event.dataTransfer)
    const docs=list.filter(file=>!file.type.startsWith('image/'))
    let error=issue
    if(docs.length){
      const attachment=temporary||!workspace?.directory.importItems
      if(attachment&&docs.every(file=>/\.pdf$/i.test(file.name))&&!pending)addPdfs(docs)
      else if(attachment&&docs.length===1&&/\.(docx|md)$/i.test(docs[0].name)&&!pending)void importDocument(docs[0],task.id)
      else if(workspace?.directory.importItems)void importWorkspaceItems(docs,true)
      else error='请打开可导入文件的工作空间，再拖入这些文件。'
    }
    setPasteError(error?{task:task.id,text:error}:undefined)
  }
  const chat=<section className="chat">
    <div className="panehead"><MessageSquare/><h1 title={task.name}>{task.name}</h1>
      <select aria-label="任务操作" className="taskMenu" value="" onChange={event=>{
        const action=event.target.value
        if(action.startsWith('move:')&&project==='temporary'&&!pending&&!needsReview(task)){
          void switchProject(action.slice(5),task.id)
        }
        if(action==='memory')setNoteDraft(notes[project]?.text??'')
        if(action==='branch')branchTask()
        if(action==='pin')update({pinned:!task.pinned})
        if(action==='complete')update({completed:!task.completed})
        if(action==='archive'||action==='restore'){
          update({archived:action==='archive'})
          setArchiveView(false)
          setTaskQuery('')
        }
      }}>
        <option value="" disabled>任务操作</option>
        {project==='temporary'&&projects.length>0&&<optgroup label="移动到工作空间" disabled={pending||choosingWorkspace||needsReview(task)}>
          {projects.map(([key,label])=><option key={key} value={'move:'+key}>{label}</option>)}
        </optgroup>}
        {workspace&&!temporary&&<option value="memory">项目记忆</option>}
        <option value="branch" disabled={pending||!task.messages.length}>复制对话为分支</option>
        <option value="pin">{task.pinned?'取消置顶':'置顶'}</option>
        <option value="complete" disabled={pending||needsReview(task)||!task.messages.length}>{task.completed?'重新打开':'标记完成'}</option>
        <option value={task.archived?'restore':'archive'} disabled={pending||needsReview(task)}>{task.archived?'恢复任务':'归档'}</option>
      </select>{closeButton(1)}</div>
    {noteDraft!==undefined&&workspace&&<form className="projectNotes" onSubmit={event=>{
      event.preventDefault()
      const next={...notes}
      if(noteDraft.trim())next[project]={text:noteDraft.trim(),sourceId:task.id,sourceName:task.name}
      else delete next[project]
      setNotes(next)
      syncMemory(workspace.directory,project,{kind:'project',text:noteDraft.trim()})
      setNoteDraft(undefined)
    }}>
      <strong>项目记忆</strong> · 保存后随本项目后续对话发送给模型，清空保存即可删除。
      {notes[project]&&<p>来源：{notes[project].sourceName}</p>}
      <textarea aria-label="项目记忆内容" maxLength={4000} value={noteDraft} onChange={e=>setNoteDraft(e.target.value)}/>
      <button type="submit">保存项目记忆</button>
      <button type="button" onClick={()=>setNoteDraft(undefined)}>取消</button>
    </form>}
    <MessageFeed taskId={task.id}>
      {!task.messages.length&&!task.draft&&!task.draftImages?.length&&!task.document&&!deliveries.length&&
        <section className="taskStart" aria-label="开始任务">
          <h2>从哪里开始？</h2>
          <div>
            <button type="button" onClick={()=>input.current?.click()}><BookOpen/>添加 PDF</button>
            <button type="button" onClick={()=>documentInput.current?.click()}><FileText/>导入文档</button>
            <button type="button" onClick={()=>pickQuick('/')}><span aria-hidden="true">/</span>快捷操作</button>
          </div>
        </section>}
      {!!deliveries.length&&<details className="taskDeliveries">
        <summary>交付成果 · {deliveries.length}</summary>
        {deliveries.map(({file,position},i)=><div key={i}>
          <button onClick={()=>void openWorkspaceReference(file)}>{file.path}</button>
          <button onClick={()=>document.getElementById('origin-'+position)?.scrollIntoView({block:'center'})}>来源回复</button>
        </div>)}
      </details>}
      {task.messages.map((message,position)=>!message.removedSample&&<div id={'origin-'+position} key={task.id+':'+position} className={message.user?'user':'reply'}>
        {message.followUps?.map((input,index)=><div className="user followUp" key={index}>
          <small>{index<(message.sentFollowUps??0)?'已发送补充':message.working?'等待下一轮处理':'补充未发送'}</small>
          {steering.current.get(task.id)?.queue.includes(input)&&<>
            <button disabled={!!task.draft||!!task.draftImages?.length} title="将此补充取回空白输入框" onClick={()=>withdraw(input,position,true)}>编辑补充</button>
            <button onClick={()=>withdraw(input,position,false)}>撤回补充</button>
          </>}
          {input.content&&<p>{input.content}</p>}
          {input.pastedImages&&<ChatImages onOpen={openChatImage} files={input.pastedImages}/>}
        </div>)}
        <ReplyActivity renderPreview={text=>renderAgentPreview(text,position)} showFailure={setFailure} inspect={agent=>{
          setRightView('agents');setDetail({task:task.id,run:agent.run,id:agent.id});show(2,true)
        }} stop={message.working?child=>flows[task.id]?.children?.get(child)?.cancel():undefined} message={message} fields={activity.fields} activeStep={flows[task.id]?.position===position
          ?flows[task.id].plan.find(step=>step.status==='in_progress')?.step:undefined}/>
        {flows[task.id]?.position===position&&<FlowPanel view={flows[task.id]} redraw={()=>setFlows(old=>{
          const v=old[task.id]
          return v?{...old,[task.id]:{...v,request:v.flow.request}}:old
        })}/>}
        {flows[task.id]?.position===position&&message.executions?.at(-1)?.agents?.map(agent=>{
          const child=flows[task.id].children?.get(agent.id)?.flow
          if(!child?.request)return null
          return <section key={agent.id}><strong>子任务 · {agent.task.slice(0,80)}</strong>
            <FlowPanel view={{position,flow:child,plan:child.plan,request:child.request}}
              redraw={()=>setFlows(old=>({...old}))}/></section>
        })}
        {message.user?(message.text&&<p>{message.text}</p>):<ReplyMarkdown text={message.text} onOpen={replyWeb}
          onCitation={replyCitation} onOpenFile={replyReference} onOpenFolder={replyFolder} files={replyFiles} position={position}
          directory={message.working?undefined:workspace?.directory} replyWorkspace={message.replyWorkspace}
          workspaceVersion={workspaceTreeVersion}/>}
        {message.pastedImages&&<ChatImages onOpen={openChatImage} files={message.pastedImages}/>}
        {message.attachments?.map(id=>{
          const file=files[id]
          return file&&<button key={id} className="attachment" onClick={()=>open(id)}>
            <span className="fileicon"><FileText/></span><span><b>{file.name}</b><small>PDF 文档</small></span><ArrowUpRight/>
          </button>
        })}
        {!message.working&&<>
        {pendingEntries(position)}
        {message.documentComparisonError&&<p role="alert">{message.documentComparisonError}</p>}
        {!!message.documentComparisons?.length&&<div className="documentReviewEntries">
          {message.documentComparisons.map(comparison=><button key={comparison.id} type="button" className="attachment documentReviewEntry"
            aria-label={comparison.before?'查看文档前后对比':'补选迭代前文档'} aria-haspopup="dialog" title={comparison.path}
            onClick={()=>openComparison(comparison)}>
            <span className="fileicon"><FileText/></span>
            <span className="documentReviewEntryDetails">
              <b><span className="documentReviewEntryDirectory">{comparison.path.slice(0,comparison.path.lastIndexOf('/')+1)}</span>{comparison.path.split('/').at(-1)}</b>
              <small>{comparison.finalOutcome?reviewMark(comparison.finalOutcome):comparison.review
                ? comparison.review.outcome==='partial'?<span className="reviewedMark" data-outcome="partial">部分处理</span>:reviewMark(comparison.review.outcome)
                :comparison.reviewed?<span className="reviewedMark" data-outcome="viewed">已审阅</span>:comparison.before?'查看文档前后对比':'补选迭代前文档'}</small>
            </span><ChevronRight/>
          </button>)}
        </div>}
        {message.images?.map(image=>{
          const name=image.path.split('/').at(-1)
          const available=workspace?.directory.identity===image.workspace
          return <button key={image.workspace+':'+image.path} className="attachment" type="button"
            disabled={!available} aria-label={'查看图片 '+name} onClick={()=>void previewGeneratedImage(image)}>
            <span className="fileicon"><FileText/></span><span><b>{name}</b><small>{available?image.path:'请切换到生成图片的工作区'}</small></span><ArrowUpRight/>
          </button>
        })}
        {(message.reviewedDocuments??(message.reviewedDocument?[message.reviewedDocument]:[])).map((entry,index)=>
          documentEntry(entry.file,'document-reviewed-'+position+'-'+index,entry.path,undefined,entry))}
        {message.reviewedFiles?.map(entry=><div key={entry.id} className="attachment reviewedFile" role="group" aria-label="已审阅文件">
          <span className="fileicon"><FileText/></span>
          <span className="documentReviewEntryDetails"><b>{entry.name}</b>
            <small><span className="reviewedMark" data-outcome={entry.outcome==='已撤销'||entry.outcome==='已拒绝写入'?'rejected':'accepted'}>已审阅</span> · {entry.outcome}</small>
          </span>
        </div>)}
        </>}
        {!message.user&&<div className="replyActions">
          {message.failed&&study&&message.notice?.startsWith('科研主任务暂停')?
            graph.status==='paused'&&position===task.messages.length-1?
              <button disabled={pending} onClick={()=>startStudy(graph.group)}>重试未完成节点</button>:
              <button disabled={pending} onClick={()=>{setRightView('graph');show(2,true)}}>查看科研进度</button>:
            message.failed&&<button disabled={pending} onClick={()=>retry(position)}>重试</button>}
          {message.text&&!message.working&&<CopyReply text={message.text}/>}
        </div>}
      </div>)}
      {pendingEntries(-1)}
    {(fileChanges.length>0||historyRows.length>0)&&<details key={task.id} className="composerChanges">
      <summary>本次文件变更 · {fileChanges.length} 项待审 · {historyRows.length} 个保存版本</summary>
      {fileChanges.length>0&&<section aria-label="待审文件改动">
      {fileChanges.length>1&&<header>
        <button disabled={pending||processing} onClick={()=>void processChanges(fileChanges.map(item=>()=>item.decide(true)))}>全部保留</button>
        <button disabled={pending||processing} onClick={()=>void processChanges(fileChanges.map(item=>()=>item.decide(false)))}>全部撤销</button>
      </header>}
      <ul>{fileChanges.map(({key,name,open,decide,summary,alternate})=><Fragment key={key}><li>
        {open?<button type="button" className="composerChangeName" title={name} onClick={open}><FileText/><span>{name}</span></button>
          : <span className="composerChangeName" title={name}><FileText/><span>{name}</span></span>}
        {alternate&&open&&<button disabled={pending||processing} onClick={()=>void (summary?open():compareDocument(key))}>重新比较</button>}
        {alternate&&<button disabled={pending||processing} onClick={()=>void processChanges([alternate])}>另存为副本</button>}
        <button className="keepChange" disabled={pending||processing} onClick={()=>void processChanges([()=>decide(true)])}>保留</button>
        <button disabled={pending||processing} onClick={()=>void processChanges([()=>decide(false)])}>撤销</button>
      </li>{summary&&<li className="officeChangeSummary"><details>
        <summary>查看 {name} 的变更摘要</summary>
        <ul>{summary.map((line,index)=><li key={index}>{line}</li>)}</ul>

      </details></li>}{comparisonText?.key===key&&<li><pre>{comparisonText.text}</pre></li>}</Fragment>)}</ul>
      </section>}
      <ul>{historyRows.map(version=><li key={version.ticket}>
        <button className="composerChangeName" disabled={version.undone} onClick={()=>{
          const dir=currentRights.current.workspace
          if(dir?.desktopId===version.desktopId)void openWorkspaceReference({workspace:workspaceIdentity(dir),path:version.path})
        }}><FileText/><span>{version.path}</span></button>
        <small>{version.undone?'已撤销':'已保存'}</small>
        <button disabled={pending||processing} onClick={()=>void processChanges([()=>toggleVersion(version)])}>{version.undone?'恢复':'撤销保存'}</button>
      </li>)}</ul>
    </details>}
    </MessageFeed>
    {running&&<RunMonitor key={task.id} attempt={running} model={provider?.model} plan={flows[task.id]?.plan??[]} controls={flows[task.id]?.children}/>}
    <div className="composer" onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault()}} onDrop={dropFiles}>
      {token&&<QuickMenu busy={pending} token={token} directory={workspace?.directory} skills={provider?.skills?.map(skill=>skill.name)??[]} pick={pickQuick}/>}
      {!iterationOpen&&toolApproval}
      <ChatImages onOpen={openChatImage} files={task.draftImages??[]} remove={removeDraftImage}/>
      {pasteError?.task===task.id&&<small role="alert">{pasteError.text}</small>}
      <textarea ref={chatInput} aria-label="消息" placeholder={canSteer?"补充要求或追加任务，按 Enter 发送…":"写下任务，@ 引用文件，/ 查看快捷操作"} value={task.draft} onChange={e=>{setDismissed('');update({draft:e.target.value})}} onPaste={pasteImages}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Escape')setDismissed(task.draft)
          if(e.key==='Tab'&&token&&!e.shiftKey){
            const choice=e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.quickMenu button')
            if(choice){e.preventDefault();choice.click()}
          }
          if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}
        }}/>
      {permissionError&&<small role="alert" className="composerNotice">{permissionError}</small>}
      {documentError&&<small role="alert" className="composerNotice">{documentError}</small>}
      {fileLinkError&&<small role="alert" className="composerNotice">{fileLinkError}</small>}
      {contextNotice?.text&&<small role={contextNotice.error?'alert':'status'} className="composerNotice">{contextNotice.text}</small>}
      <div className="composerToolbar">
        <div className="composerControls">
          <div className="composerUtilities">
            <div className="fileActions">
              <button className="composerIcon" popoverTarget="file-actions" aria-label="文件" title="文件操作"><Paperclip/></button>
              <div id="file-actions" popover="auto">
                <button onClick={()=>{document.getElementById('file-actions')?.hidePopover();input.current?.click()}}>添加 PDF 到对话</button>
                <button onClick={()=>{document.getElementById('file-actions')?.hidePopover();documentInput.current?.click()}}>导入文档或模板</button>
                <button onClick={()=>{document.getElementById('file-actions')?.hidePopover();setIterationOpen(true)}}>文档迭代</button>
                {rights.mode!=='只读'&&<>
                  <button onClick={()=>{document.getElementById('file-actions')?.hidePopover();void selectOutput()}}>
                    {rights.output?'更改 AI 写入文件':'指定 AI 写入文件'}
                  </button>
                  {rights.output&&<button onClick={()=>{applyRights(policy(rights.mode,rights.workspace));document.getElementById('file-actions')?.hidePopover()}}>
                    取消写入授权 · {rights.output.name}
                  </button>}
                </>}
              </div>
            </div>
            {task.document?.file&&<button className="composerIcon" onClick={openDocument} aria-label="查看工作稿" title="查看工作稿"><BookOpen/></button>}
          </div>
          {provider?<ModelControls profile={provider} change={updated=>{
            const next={...config,profiles:config.profiles.map(p=>p.id===updated.id?updated:p)}
            setConfig(next)
            setProviderSaveError('')
            void saveProviderConfig(next).catch(error=>setProviderSaveError(error.message))
          }}><ContextUsage windowSize={modelContextWindow(provider)}
            used={historyTokens+estimateMessageTokens(conversationMessages([{user:true,text:task.draft,pastedImages:task.draftImages}]))}
            lastUsage={latestUsage?.provider===provider.id&&latestUsage.model===provider.model?latestUsage.tokens:undefined}
            canCompact={canCompact} compact={()=>void compactContext()}/></ModelControls>
          :<span className="demoMode"><button onClick={()=>setSettings(true)}>配置模型</button></span>}
        </div>
        <div className="sendActions">
        {canSteer&&<button type="button" className="send" aria-label="发送补充" title="发送补充，下一轮处理"
          disabled={!task.draft.trim()&&!task.draftImages?.length} onClick={send}><ArrowUp/></button>}
        {pending
          ? <button className="send" aria-label="停止生成" title="停止生成" onClick={()=>requests.current.get(task.id)?.abort()}><Square size={13} fill="currentColor"/></button>
          : <button aria-label="发送" className="send" disabled={!workspaceReady||choosingWorkspace||(!task.draft.trim()&&!task.draftImages?.length)} onClick={send}><ArrowUp/></button>}
        </div>
      </div>
    </div>
  </section>
  const activeFile=files[active]
  const activeOfficeDraft=activeFile?.officeDraft
  const documentTask=tasks.find(item=>item.id===activeFile?.documentTask)
  const draft=documentTask?.document
  const directoryForDocuments=workspace?.directory
  const reviewedLink=React.useMemo(()=>{
    const path=reviewedEntry?.path
    if(!reviewedEntry?.applied||!path)return undefined
    if(reviewedEntry.source)return reviewedEntry.source
    // Older cards only saved the path. Reuse the task's link if it identifies a single workspace.
    const links=[task.document,...(task.document?.other??[])].flatMap(work=>
      work?.source?.path===path?[work.source]:[])
    return new Set(links.map(link=>link.workspace)).size===1
      ? {workspace:links[0].workspace,path} : undefined
  },[reviewedEntry,task.document])
  const documentSource=React.useMemo(()=>documentPreviewSource(draft,directoryForDocuments),
    [draft,directoryForDocuments,documentPreviewVersion])
  const iterationSource=React.useMemo(()=>documentPreviewSource(task.document,directoryForDocuments),
    [task.document,directoryForDocuments,documentPreviewVersion])
  const reviewedSource=React.useMemo(()=>reviewedEntry&&reviewedLink
    ?documentPreviewSource({file:reviewedEntry.file,source:reviewedLink},directoryForDocuments):undefined,
    [reviewedEntry,reviewedLink,directoryForDocuments,documentPreviewVersion])
  React.useLayoutEffect(()=>{
    const identity=directoryForDocuments&&workspaceIdentity(directoryForDocuments)
    documentPreviewPaths.current=[draft?.source,iterationOpen&&!reviewedEntry?task.document?.source:undefined,reviewedLink]
      .filter((source):source is DocumentSource=>Boolean(source&&source.workspace===identity)).map(source=>source.path)
  },[draft,iterationOpen,reviewedEntry,task.document,reviewedLink,directoryForDocuments])
  const previewOpen=rightView==='preview'
  const preview=<section className={maximized?'preview maximized':'preview'}>
    <div className="panehead rightHeader">
      <nav aria-label="右栏视图">
        <button aria-pressed={previewOpen} onClick={()=>setRightView('preview')}>预览</button>
        <button aria-pressed={rightView==='agents'} onClick={()=>setRightView('agents')}>子任务</button>
        {study&&<button aria-pressed={graphOpen} onClick={()=>setRightView('graph')}>科研图谱</button>}
      </nav>
      {resultsOpen&&<button aria-label="关闭成果" onClick={()=>setRightView('preview')}>返回</button>}
      <button aria-label={maximized?'还原预览':'最大化预览'} title={maximized?'还原预览':'最大化预览'} onClick={()=>setMaximized(!maximized)}>{maximized?<Minimize2/>:<Maximize2/>}</button>
      {closeButton(2)}
    </div>
    <form hidden={!previewOpen} className="previewAddress" onSubmit={event=>{
      event.preventDefault()
      const field=event.currentTarget.elements.namedItem('address') as HTMLInputElement
      if (/^https?:\/\//i.test(field.value)) openWeb(field.value)
    }}><input aria-label="网页地址" name="address" type="url" placeholder="粘贴网址，按回车打开"/></form>
    {resultsOpen&&<TaskResults task={task} open={openWorkspaceReference} draft={openDocument}
      reveal={file=>{setMaximized(false);openWorkspaceFolder(file)}} compare={item=>{setMaximized(false);openComparison(item)}}
      origin={position=>{setMaximized(false);show(1,true);requestAnimationFrame(()=>document.getElementById('origin-'+position)?.scrollIntoView({block:'center'}))}}/>}
    {rightView==='agents'&&(!inspected||!selectedAgent?<p className="agentEmpty">当前任务暂无子任务</p>:<>
      {(agentChoices.length>1||compact)&&<div className="agentPicker">
        {agentChoices.length>1&&<select aria-label="选择子任务" value={agentChoices.indexOf(selectedAgent)} onChange={event=>{
          const {agent}=agentChoices[Number(event.target.value)]
          setDetail({task:task.id,run:agent.run,id:agent.id})
        }}>{agentChoices.map(({agent},index)=><option key={index} value={index}>{index+1}. {agent.task}</option>)}</select>}
        {compact&&<button aria-label="关闭子任务详情" onClick={()=>{setRightView('preview');setMaximized(false);if(compact)show(1,true)}}>返回对话</button>}
      </div>}
      <AgentDetail key={inspected.run+inspected.id} agent={inspected}>
        {inspected.preview&&renderAgentPreview(inspected.preview,selectedAgent.position)}
      </AgentDetail>
    </>)}
    {previewOpen&&<PreviewTabs tabs={tabs.flatMap(id=>{
      const file=files[id]
      if (!file) return []
      const label=file.web?file.url:file.officeDraft?file.name+' · 待审':file.workspacePath?.replace(/^\d+\//,'')??file.name
      const draft=file.documentTask?documents.current.get(file.documentTask):undefined
      const name=draft?.file?.name??draft?.proposal?.after.name??file.name
      return [{id,name,label:file.documentTask?name:label,web:file.web}]
    })} active={active} onSelect={setActive} onClose={close}/>}
    {study&&graphOpen&&<ResearchGraph showFailure={()=>setFailure(reviewFailure(graph.issue))} key={project+':'+mode} mode={mode} graph={graph} busy={pending||graph.status==='running'} save={persistGraph}
      discuss={s=>{update({draft:task.draft+s});chatInput.current?.focus()}}
      pause={()=>studyRequest.current?.abort()} start={startStudy}/>}
    <div style={previewOpen?undefined:{display:"none"}} className="previewPanel" id="preview-panel" role={activeFile?'tabpanel':undefined}
      aria-labelledby={activeFile?`preview-tab-${active}`:undefined}>
    {tabs.map(id=>{
      const file=files[id]
      return file?.web&&<WebReader key={id} url={file.url} partition={file.partition} active={id===active} shared={id===active&&browserShared}
        onPage={reportBrowserPage} onLoadError={reportBrowserFailure} onShare={()=>{
          const current=browserScope.current
          if(current?.task===task.id)setBrowserSharing(current,!current.shared)
        }}/>
    })}
    {documentTask
      ? documentSource
          ? <FilePreview key={active} source={documentSource} showReadError onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom}}/>
          : <div className="empty">当前任务没有工作稿。</div>
      : activeFile?.web
      ? null
      : activeOfficeDraft&&(activeOfficeDraft.workspace!==workspace?.directory.identity||activeOfficeDraft.task!==task.id)
        ? <div className="empty">请切回生成此演示的任务和工作区。</div>
      : activeFile?.source&&!/\.pdf$/i.test(activeFile.name)
        ? <FilePreview key={active} source={activeFile.source} showReadError={Boolean(activeOfficeDraft)} onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom;queuePreviewSave.current()}}/>
        : activeFile
          ? <Reader key={active} target={pdfTarget&&pdfTarget.path===activeFile.workspacePath?pdfTarget:undefined} onTarget={()=>setPdfTarget(undefined)} url={activeFile.url} source={activeFile.source} wordExportName={activeFile.name} position={readingPositions.current[active]} onPosition={position=>{
            const pageChanged=readingPositions.current[active]?.page!==position.page
            readingPositions.current[active]=position
            queuePreviewSave.current(pageChanged)
          }}/>
          : <div className="empty previewHint"><BookOpen/><span>从左侧文件栏选择文件，或打开对话中的附件。</span></div>}
    </div>
  </section>
  return <>
    {failure&&<ReviewFailure {...failure} close={()=>setFailure(undefined)}/>}
    {setup&&<ProjectSettings initial={setup.initial} copy={setup.copy} close={()=>setSetup(undefined)} submit={async input=>{
      const bridge=window.eiagentDesktop!.workspace
      const selected=await bridge.configure!(setup.id,input)
      workspaceSelected.current=true
      activateLatest.current(desktopDirectory(bridge,selected))
    }}/>}
    <header className="bar">
      <Mark/><b>Quillpath</b><span className="barProject">{workspace?.directory.name??labelsByProject.get(project)}</span>
      {compact&&<nav className="paneTabs" aria-label="切换栏位">{panes.map((name,i)=>
        <button key={name} aria-label={'切换到'+name+'栏'} aria-pressed={visible[i]} onClick={()=>show(i,true)}>{name}</button>)}</nav>}
      <button className="resultsToggle" aria-pressed={resultsOpen&&visible[2]} onClick={()=>{
        setRightView(resultsOpen&&visible[2]?'preview':'results');show(2,true)
      }}><FolderOpen/>成果</button>
      <button className="iconTool" aria-label="设置" title="设置" onClick={()=>setSettings(true)}><Settings/></button>
      {!compact&&<button className="iconTool" aria-label="布局" title="布局" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Columns3/></button>}
      {!compact&&menu&&<div className="menu">
        {panes.map((name,i)=><label key={name}><input aria-label={'显示'+name+'栏'} type="checkbox" checked={visible[i]} onChange={e=>show(i,e.target.checked)}/>{name}栏</label>)}
        <label><input type="checkbox" checked={autoHide} onChange={event=>{
          const on=event.target.checked
          setAutoHide(on)
          if(!on)show(2,true)
        }}/>空闲时收起预览栏</label>
        <button onClick={()=>{reset();setAutoHide(false);setMenu(false)}}>恢复默认布局</button>
      </div>}
      <WindowControls/>
    </header>
    {imageError&&<p className="storageError" role="alert">{imageError}</p>}
    {storageError&&<p className="storageError" role="alert">{storageError}</p>}
    {providerSaveError&&<p className="storageError" role="alert">{providerSaveError}</p>}
    {settings&&<Providers
      activityControl={<>{activity.control}<Updates busy={()=>requests.current.size>0||clearingCache}/></>}
      memoryControl={<MemoryControl count={tasks.filter(item=>item.contextSummary).length}
        busy={!workspaceReady||importingWorkspace||choosingWorkspace||savingOfficeEdit||savingTextEdit||restoreFailed||!storage||requests.current.size>0}
        notice={requests.current.size?'请等正在进行的任务结束后再清理。':cacheNotice}
        clear={async()=>{
          if(!storage||restoreFailed||requests.current.size||savingDocuments.current.size||!workspaceReady)return
          setClearingCache(true)
          setCacheNotice('正在清理…')
          const bridge=window.eiagentDesktop?.workspace
          if(bridge?.clearTemporary){
            try{
              const removed=new Set(await bridge.clearTemporary())
              // Keep the chat archive, but never open a deleted disk file as the next working draft.
              for(const [id,draft] of documents.current){
                if(!draft)continue
                const [first,...other]=[draft,...draft.other??[]].filter(work=>{
                  const location=work.source??work.proposal?.destination
                  return !location||!removed.has(location.workspace)
                })
                if(!first||first!==draft||other.length!==(draft.other?.length??0)){
                  documents.current.set(id,first?{...first,other}:undefined)
                }
              }
              setTasks(items=>items.map(item=>item.document===documents.current.get(item.id)?item:
                {...item,document:documents.current.get(item.id)}))
              const ids=new Set(tasks.filter(t=>t.projectId==='temporary').map(t=>t.id))
              setCopies(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>!ids.has(id))))
              setOfficeEdits(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>!ids.has(id))))
              for(const id of ids)textEdits.current.delete(id)
              scenes.current.delete('temporary')
            }catch{
              setClearingCache(false)
              setCacheNotice('临时文件未完全清理，请关闭占用文件的程序后重试。')
              return
            }finally{setTemporaryVersion(v=>v+1)}
          }
          pendingClear.current=tasks
          setContextNotices({})
          setTasks(clearSummaryCache)
        }}/>}
      config={config} preferences={{theme,setTheme,reviewRounds,setReviewRounds,alerts,setAlerts,searchMode,setSearchMode,browserAvailable:Boolean(browserBridge)}}
      images={imageBridge&&{bridge:imageBridge,workspace:workspace?.directory.desktopId,save:next=>{imageConfig.current=next;setSettings(false)}}}
      save={async next=>{
      await saveProviderConfig(next)
      setConfig(next)
      setProviderSaveError('')
    }} close={()=>setSettings(false)}/>}
    <dialog ref={removeDialog} className="taskDialog removeWorkspace" aria-label="从列表移除工作空间">
      <form method="dialog" onSubmit={event=>{
        if(removalBusy||!projects.some(([key])=>key===removeKey)){event.preventDefault();return}
        if(removeKey===project)activateWorkspace(undefined,'temporary')
        setTasks(items=>items.map(t=>t.projectId===removeKey?{...t,projectHidden:true}:t))
      }}>
        <h2>从列表移除工作空间</h2>
        <p>{labelsByProject.get(removeKey)}</p>
        <p>{removalBusy?'请先结束该工作空间中运行的任务。':'仅从列表移除，不删除文件和对话。重新打开原文件夹即可恢复。'}</p>
        <footer><button type="button" onClick={()=>removeDialog.current?.close()}>取消</button>
          <button disabled={removalBusy} className="confirmDelete">确认移除</button></footer>
      </form>
    </dialog>
    {taskAction&&actionTask&&<TaskDialog action={taskAction.action} name={actionTask.name} onConfirm={confirmTaskAction} onClose={()=>setTaskAction(undefined)}/>}
    {iterationOpen&&<DocumentIteration key={task.id} draftSource={iterationSource} reviewedFile={reviewedEntry?.file} reviewedSource={reviewedSource}
      comparison={selectedComparison} selectComparisonFiles={selectComparisonFiles}
      onComparisonReview={selectedComparison&&!selectedComparison.finalOutcome
        &&task.messages.some(message=>message.documentComparisons?.some(entry=>entry.id===selectedComparison.id))
        ?review=>recordComparisonReview(selectedComparison,review):undefined}
      review={activeReview?.proposal} reviewOptions={pendingDocuments} selectReview={setSelectedProposal}
      pending={pending} error={documentError} returnToChat={returnToChat}
      close={()=>{setIterationOpen(false);setReviewedEntry(undefined);setSelectedProposal(undefined);setSelectedComparison(undefined);setDocumentError('')}} importFile={()=>documentInput.current?.click()}
      openLink={openWeb}
      revise={reviseDocument} decide={(apply,reviewed,outcome)=>decideDocument(activeReview,apply,reviewed,outcome)}/>}
    <main>
      <PanelGroup className={compact?'workspaceLayout compact':'workspaceLayout'} key={revision} direction="horizontal" onLayout={compact?undefined:remember}>
        {[sidebar,chat,preview].map((content,i)=>(compact||columns[i])&&<Fragment key={i}>
          {!compact&&columns.slice(0,i).some(Boolean)&&<PanelResizeHandle className="handle"/>}
          <Panel id={panes[i]} order={i} className={visible[i]?'activePane':'inactivePane'}
            defaultSize={compact?100/3:sizes[columns.slice(0,i).filter(Boolean).length]}
            minSize={compact?0:i===0?Math.max(12,21400/width):19}>{content}</Panel>
        </Fragment>)}
      </PanelGroup>
      {visible.every(value=>!value)&&<button className="restore" onClick={()=>setVisible(defaultVisibility)}><Layers3/>恢复三栏布局</button>}
    </main>
    <input ref={input} hidden type="file" accept="application/pdf,.pdf" onChange={e=>{
      const file=e.target.files?.[0]
      if (!file) return
      addPdfs([file])
      e.target.value=''
    }}/>
    <input ref={documentInput} hidden type="file" accept=".docx,.md" onChange={e=>{
      const file=e.target.files?.[0]
      if(file)void importDocument(file,task.id)
      e.target.value=''
    }}/>
  </>
}
async function start(){
  const root=createRoot(document.getElementById('root')!)
  async function restoreDesktop() {
    root.render(<p className="startup-status" role="status">正在启动研究工作台…</p>)
    try{
      const storage=await openConversationStorage()
      const [conversations,providers]=await Promise.allSettled([storage.read(),storage.readProviders()])
      let initialConfig=providers.status==='fulfilled'?providers.value:undefined
      if (providers.status==='fulfilled'&&!initialConfig) {
        initialConfig=readConfig()
        if (initialConfig.profiles.length) {
          await storage.saveProviders(initialConfig).catch(()=>{})
        }
      }
      const restored=conversations.status==='fulfilled'?conversations.value:undefined
      const wordApprovals=new Map<string,RestoredWordApproval>()
      const bridge=window.eiagentDesktop?.wordApproval
      if(bridge&&restored){
        await Promise.all(restored.tasks.map(async task=>{
          const taskId=task.id
          const interrupted=task.messages.filter(message=>message.failed&&message.wordApprovalId)
          if(!taskId||!interrupted.length)return
          try{
            const pending=await bridge.read(taskId)
            if(!pending)return
            const {position,id}=pending.checkpoint
            const message=task.messages[position]
            if(message?.failed&&message.wordApprovalId===id&&message.wordApprovalDone!==id){
              wordApprovals.set(taskId,pending)
            }else{
              await bridge.clear(taskId,id)
            }
          }catch{
            for(const message of interrupted)message.notice='无法恢复 Word 审批，请重开应用或重试任务。'
          }
        }))
      }
      root.render(<App storage={storage} initialConfig={initialConfig} restoreFailed={conversations.status==='rejected'}
        restored={restored} wordApprovals={wordApprovals}/>)
    }catch{
      root.render(<div className="startup-status">
        <div className="startupRecovery">
          <p role="alert">无法打开本地存储。请关闭其他 Quillpath 窗口，然后重试。</p>
          <button className="new" onClick={event=>{
            event.currentTarget.disabled=true
            void restoreDesktop()
          }}>重试</button>
        </div>
      </div>)
    }
  }
  if (window.eiagentDesktop) await restoreDesktop()
  else root.render(<App/>)
}
void start()

function MessageFeed({taskId,children}:{taskId:string,children:React.ReactNode}){
  const viewport=useRef<HTMLDivElement>(null)
  const content=useRef<HTMLDivElement>(null)
  const following=useRef(true)
  const [showReturn,setShowReturn]=useState(false)

  function jumpToBottom(){
    const el=viewport.current
    if(!el)return
    following.current=true
    el.scrollTop=el.scrollHeight
    setShowReturn(false)
  }

  useLayoutEffect(()=>{
    const el=viewport.current!
    const body=content.current!
    jumpToBottom()
    // Streamed text, tool cards and late-loading images can resize the same reply.
    const observer=new ResizeObserver(()=>{
      if(following.current||el.scrollHeight-el.clientHeight-el.scrollTop<=4)jumpToBottom()
    })
    observer.observe(body)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[taskId])

  return <div className="messageFeed">
    <div className="messages" ref={viewport} onScroll={event=>{
      const el=event.currentTarget
      const atBottom=el.scrollHeight-el.clientHeight-el.scrollTop<=4
      if(following.current!==atBottom){
        following.current=atBottom
        setShowReturn(!atBottom)
      }
    }}>
      <div className="messageContent" ref={content}>{children}</div>
    </div>
    {showReturn&&<button className="returnBottom" type="button" aria-label="返回底部"
      title="返回底部" onClick={jumpToBottom}><ChevronDown size={19}/></button>}
  </div>
}


function FlowPanel({view,redraw}:{view:FlowView,redraw:()=>void}){
  const {plan,request,flow}=view
  if(!plan.length&&!request)return null
  return <section className="flowPanel" aria-label="任务进度">
    {plan.length>0&&<ol>{plan.map(({step,status},i)=>
      <li key={i} data-state={status}>
        <span>{({pending:'待办',in_progress:'执行中',completed:'已完成'})[status]}</span>
        {step}
      </li>)}</ol>}
    {request&&<FlowQuestions key={request.id} request={request} submit={answers=>{
      if(flow.answer(request.id,answers))redraw()
    }}/>}
  </section>
}

function FlowQuestions({request,submit}:{
  request:NonNullable<FlowView['request']>,submit:(answers:string[])=>void
}){
  const [answers,setAnswers]=useState(()=>request.questions.map(()=>''))
  function update(index:number,value:string){
    setAnswers(old=>old.map((answer,i)=>i===index?value:answer))
  }
  const required=request.questions.some(q=>q.required!==false)
  const ready=request.questions.every((q,i)=>q.required===false||answers[i].trim())
  const automatic=!required&&!answers.some(a=>a.trim())
  return <div className="flowQuestions">
    <div className="flowHint" role="status">{required?'已暂停 · 请回答必答项后继续':'可选 · 先处理其他任务，留空由 AI 选择'}</div>
    {request.questions.map(({title,options,required:must},i)=><fieldset key={i}>
      <legend>{title}<small>{must===false?'可选 · 留空由 AI 选择':'必答'}</small></legend>
      {!!options?.length&&<div className="flowChoices">
        {options.map((option,j)=><button key={j} type="button" aria-pressed={answers[i]===option}
          onClick={()=>update(i,option)}>{option}</button>)}
      </div>}
      <input aria-required={must!==false} aria-label={title+'，自定义回答'} maxLength={4000} value={answers[i]}
        placeholder={options?.length?'或输入其他回答':'输入回答'}
        onChange={event=>update(i,event.currentTarget.value)}/>
    </fieldset>)}
    <button className="flowSubmit" type="button" disabled={!ready}
      onClick={()=>submit(answers.map(answer=>answer.trim()))}>{automatic?'让 AI 选择':required?'提交回答并继续':'提交回答'}</button>
  </div>
}
