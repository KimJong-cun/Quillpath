import {labels,modes,policy,writeOutput,type Mode,type Access,type ToolName,type OutputFile} from './toolAccess'
import {WebReader} from './WebReader'
import {ReplyMarkdown} from './ReplyMarkdown'
import {ReplyActivity} from './ReplyActivity'
import {interruptExecution,recordTool,type ExecutionAttempt,type ToolExecution} from './execution'
import {ModelControls,persistConfig,Providers,readConfig,requestReply,type Config} from './Providers'
import React,{Fragment,useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Panel,PanelGroup,PanelResizeHandle} from 'react-resizable-panels'
import {Activity,ArrowUp,ArrowUpRight,BookOpen,ChevronDown,ChevronRight,Columns3,Copy,FileText,Folder,FolderOpen,Layers3,MessageSquare,Monitor,PanelRight,Paperclip,Pencil,Plus,RefreshCw,Settings,Trash2,X} from 'lucide-react'
import {Reader,type ReadingPosition} from './Reader'
import {WorkspaceTree} from './WorkspaceTree'
import {FilePreview} from './FilePreview'
import {PreviewTabs} from './PreviewTabs'
import type {Zoom} from './PreviewZoom'
import {desktopDirectory,uploadedDirectory,workspaceFile,workspaceIdentity,type WorkspaceDirectory,type WorkspaceFile,type WorkspaceImportKind} from './workspaceFiles'
import {openConversationStorage,type Conversations,type ConversationStorage,type Message,type RestoredWordApproval,type ReviewedDocument,type SavedPdf,type Task,type WordCheckpoint} from './desktopStorage'
import {defaultVisibility,useWorkspaceLayout} from './workspaceLayout'
import {TaskDialog} from './TaskDialog'
import {DocumentIteration} from './DocumentIteration'
import {ImageExtension} from './ImageExtension'
import {ChatImages, clipboardImages, maxChatImages} from './ChatImages'
import {generateImages,type ImageConfig} from './imageTools'
import {activateDocument,describeDocument,documentPreviewSource,latestDocumentWork,type DocumentAccess,type DocumentDraft,type DocumentProposal,type DocumentSource} from './documents'
import './style.css'

type Item={name:string,url:string,web?:boolean,source?:WorkspaceFile,workspacePath?:string,attachment?:SavedPdf,documentTask?:string}
type WorkspaceTask = Task & {id: string}
type TextEdit = {id:string,file:OutputFile,text:string,revision:string}

async function outputRevision(file:OutputFile) {
  return fileRevision(await file.getFile())
}
async function fileRevision(file:File) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())).join(',')
}
const reports:Item[]=[{name:'睡眠干预效果报告.pdf',url:'/reports/sleep.pdf'},{name:'研究设计与方法.pdf',url:'/reports/methods.pdf'}]
const panes=['文件','对话','预览']
const first:Task={name:'多中心睡眠干预研究',draft:'',messages:[
  {user:true,text:'请整理三个研究中心的睡眠干预结果，并生成一份可以预览的分析报告。'},
  {user:false,text:'已整理三个研究中心的示例数据。报告对比了基线、第 4 周和第 8 周的睡眠效率变化，并附上研究设计与测量方法。',attachments:[0,1]}]}
function Mark(){return <span className="mark"><Activity size={21}/></span>}
function CopyReply({text}: {text: string}) {
  const [status, setStatus] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('已复制')
    } catch {
      setStatus('复制失败，请选择文本后手动复制')
    }
  }
  return <div className="copyReply">
    <button aria-label="复制回复" title="复制 Markdown 原文" onClick={copy}><Copy/>复制</button>
    <small role="status">{status}</small>
  </div>
}
function newTask(): WorkspaceTask {
  return {id: crypto.randomUUID(), name: '新任务', draft: '', messages: []}
}
function attachedPdf(attachment:SavedPdf):Item{
  return {name:attachment.file.name,url:URL.createObjectURL(attachment.file),attachment}
}
function App({storage,restored,initialConfig,wordApprovals,restoreFailed=false}:{
  storage?:ConversationStorage,restored?:Conversations,initialConfig?:Config,
  wordApprovals?:Map<string,RestoredWordApproval>,restoreFailed?:boolean
}){
  const [tasks,setTasks]=useState<WorkspaceTask[]>(() => (restored?.tasks ?? [first]).map(task => ({
    ...task, id: task.id ?? crypto.randomUUID(),
  })))
  const [index,setIndex]=useState(restored?.index??0)
  const task=tasks[index]
  const documents=useRef(new Map(tasks.map(item=>[item.id,item.document])))
  const documentInput=useRef<HTMLInputElement>(null)
  const [documentError,setDocumentError]=useState('')
  const textEdits=useRef(new Map<string,TextEdit[]>())
  const [,refreshTextEdits]=useState(0)
  const [savingTextEdit,setSavingTextEdit]=useState(false)
  const textSaveInProgress=useRef(false)
  const [iterationOpen,setIterationOpen]=useState(false)
  const [reviewedEntry,setReviewedEntry]=useState<ReviewedDocument>()
  const [selectedProposal,setSelectedProposal]=useState<DocumentProposal>()
  const {visible,setVisible,sizes,remember,reset,revision}=useWorkspaceLayout()
  const [menu,setMenu]=useState(false),[folder,setFolder]=useState(true)
  const [theme,setTheme]=useState(()=>{
    try { return localStorage.getItem('eiagent.theme')==='warm'?'warm':'light' }
    catch { return 'light' }
  })
  React.useLayoutEffect(()=>{
    document.documentElement.dataset.theme=theme
    try { localStorage.setItem('eiagent.theme',theme) } catch { /* The current window can still switch themes. */ }
  },[theme])
  const [taskAction,setTaskAction]=useState<{action:'rename'|'delete',id:string}>()
  const actionTask=tasks.find(item=>item.id===taskAction?.id)
  const [tabs,setTabs]=useState([0]),[active,setActive]=useState(0)
  const readingPositions=useRef<Record<number,ReadingPosition>>({})
  const fileZooms=useRef<Record<number,Zoom>>({})
  const [files,setFiles]=useState<(Item|undefined)[]>(()=>[...reports,...(restored?.attachments.map(attachedPdf)??[])])
  const [storageError,setStorageError]=useState(restoreFailed?'无法读取本地对话记录，本次对话暂不保存。':'')
  const wordApproval=window.eiagentDesktop?.wordApproval
  const pendingWordSaves=useRef(new Map<string,{id:string,position:number,confirm:(saved:Promise<boolean>)=>void}>())
  const clearedWordApprovals=useRef(new Set<string>())
  useEffect(()=>{
    if(!storage||restoreFailed)return
    const attachments:SavedPdf[]=[]
    const indices=new Map(reports.map((_,i)=>[i,i]))
    files.forEach((file,i)=>{
      const attachment=file?.attachment
      if(!attachment)return
      indices.set(i,reports.length+attachments.length)
      attachments.push(attachment)
    })
    const savedTasks=tasks.map(task=>({...task,messages:task.messages.map(message=>message.attachments
      ? {...message,attachments:message.attachments.flatMap(id=>indices.has(id)?[indices.get(id)!]:[])}
      : message)}))
    let active=true
    const saved=storage.save({tasks:savedTasks,index,attachments})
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
  },[storage,restoreFailed,tasks,index,files,wordApproval])
  const [workspace,setWorkspace]=useState<{directory:WorkspaceDirectory,revision:number}>()
  const [workspaceError,setWorkspaceError]=useState('')
  const [choosingWorkspace,setChoosingWorkspace]=useState(false)
  const [importingWorkspace,setImportingWorkspace]=useState(false)
  const [workspaceImportKind,setWorkspaceImportKind]=useState<WorkspaceImportKind>('draft')
  const [workspaceImportNotice,setWorkspaceImportNotice]=useState('')
  const [workspaceTreeVersion,setWorkspaceTreeVersion]=useState(0)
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
  const [workspaceReady,setWorkspaceReady]=useState(!window.eiagentDesktop)
  const imageBridge=window.eiagentDesktop?.images
  const imageConfig=useRef<ImageConfig>(undefined)
  const [imageSettings,setImageSettings]=useState<ImageConfig>()
  const [imageError,setImageError]=useState('')
  const imageRuns=useRef(new Set<AbortController>())
  useEffect(()=>{
    let mounted=true
    void imageBridge?.load().then(config=>{
      if(mounted&&!imageConfig.current)imageConfig.current=config
    }).catch(()=>{})
    return ()=>{mounted=false}
  },[imageBridge])
  async function openImageSettings() {
    setImageError('')
    try {
      if(imageBridge)setImageSettings(imageConfig.current=await imageBridge.load())
    } catch {
      setImageError('无法打开图片扩展设置。')
    }
  }
  const [rights,setRights]=useState<Access>(()=>policy("询问我"))
  const currentRights=useRef(rights)
  const applyRights=useCallback((next:Access)=>{
    if(next.workspace!==currentRights.current.workspace||next.mode!==currentRights.current.mode){
      for(const run of imageRuns.current)run.abort()
    }
    currentRights.current=next
    setRights(next)
  },[])
  const [permissionError,setPermissionError]=useState('')
  async function selectOutput(){
    try{
      const picker=window as unknown as {showSaveFilePicker:(opts:unknown)=>Promise<OutputFile>}
      const output=await picker.showSaveFilePicker({suggestedName:'研究笔记.txt'})
      const current=currentRights.current
      applyRights(policy(current.mode,current.workspace,output))
      setPermissionError('')
    }catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setPermissionError('此环境无法选择可写文件')}
  }
  type Approval={task:string,name:ToolName,detail:string,finish:(ok:boolean)=>void}
  const [approvals,setApprovals]=useState<Approval[]>([])
  const approval=approvals.find(a=>a.task===task.id)
  function ask(taskId:string,name:ToolName,args:Record<string,unknown>,access:Access,signal:AbortSignal){
    if(signal.aborted)return Promise.resolve(false)
    return new Promise<boolean>(resolve=>{
      const detail=name==='write_document'?'在当前任务生成待审阅稿\n'+JSON.stringify(args)
        :name==='open_document'?'将 '+String(args.path)+' 的副本设为工作稿，并保留切换前的工作稿'
        :name==='read_document'?'读取'+(args.previous===true?'切换前的':'当前')+'工作稿并发送正文给供应商'
        :name==='generate_image'?'将以下提示词发送给 '+access.image?.service+'，生成图片后保存到工作区。\n'+String(args.prompt??'')
        :name==='write_text'?'为 '+access.output?.name+' 生成待审内容，保留后写入。\n'+String(args.text??''):name==='read_text'?'读取并发送给供应商：'+String(args.path):name==='list_files'?'发送工作空间文件列表给供应商 · '+String(args.directory??'根目录'):name==='clock'?'获取本机当前日期和时间':JSON.stringify(args)
      const cancel=()=>finish(false)
      function finish(ok:boolean){
        signal.removeEventListener('abort',cancel)
        setApprovals(list=>list.filter(a=>a.finish!==finish))
        resolve(ok)
      }
      signal.addEventListener('abort',cancel,{once:true})
      setApprovals(list=>[...list,{task:taskId,name,detail,finish}])
    })
  }
  const directory=useRef<HTMLInputElement>(null)
  const activateWorkspace=useCallback((selected:WorkspaceDirectory)=>{
    applyRights(policy(currentRights.current.mode,selected))
    setWorkspace(previous=>({directory:selected,revision:(previous?.revision??0)+1}))
    setFolder(true)
    setWorkspaceImportNotice('')
  },[applyRights])
  useEffect(()=>{
    const bridge=window.eiagentDesktop?.workspace
    if(!bridge)return
    let mounted=true
    void bridge.restore().then(saved=>{
      if(mounted&&!workspaceSelected.current&&saved)activateWorkspace(desktopDirectory(bridge,saved))
    }).catch(()=>{
      if(mounted&&!workspaceSelected.current)setWorkspaceError('上次的工作空间无法打开，请重新选择。')
    }).finally(()=>{if(mounted)setWorkspaceReady(true)})
    return ()=>{mounted=false}
  },[activateWorkspace])
  async function chooseWorkspace(){
    const bridge=window.eiagentDesktop?.workspace
    if(bridge){
      setChoosingWorkspace(true)
      try{
        const selected=await bridge.choose()
        if(selected){
          workspaceSelected.current=true
          setWorkspaceError('')
          activateWorkspace(desktopDirectory(bridge,selected))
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
  async function importWorkspaceItems(){
    if(!workspace?.directory.importItems||importingWorkspace||choosingWorkspace)return
    setImportingWorkspace(true)
    setWorkspaceImportNotice('')
    try{
      const result=await workspace.directory.importItems(workspaceImportKind)
      if(!result)return
      if(result.imported.length){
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
  function previewWorkspaceFile(file:WorkspaceFile,path:string){
    const workspacePath=`${workspace?.revision}/${path}`
    const existing=files.findIndex(item=>item?.workspacePath===workspacePath)
    if(existing>=0){
      setFiles(items=>items.map((item,index)=>item&&index===existing?{...item,source:{...file}}:item))
      open(existing)
      return
    }
    const id=files.length
    setFiles([...files,{name:file.name,source:file,workspacePath,url:''}])
    open(id)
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
  const input=useRef<HTMLInputElement>(null),end=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(task.messages.length>2)end.current?.scrollIntoView({block:'end'})},[index,task.messages.length])
  function show(i:number,on:boolean){setVisible(v=>v.map((s,k)=>k===i?on:s))}
  function open(id:number){setTabs(t=>t.includes(id)?t:[...t,id]);setActive(id);show(2,true)}
  function openWeb(href:string){
    let url:URL
    try{url=new URL(href)}catch{return}
    const existing=files.findIndex(item=>item?.web&&item.url===url.href)
    if(existing>=0){open(existing);return}
    setFiles([...files,{name:url.hostname,url:url.href,web:true}])
    open(files.length)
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
    textEdits.current.delete(actionTask.id)
    documents.current.delete(actionTask.id)
    const remaining = tasks.filter(item=>item.id!==actionTask.id)
    const selected = remaining.findIndex(item=>item.id===task.id)
    const removed = tasks.indexOf(actionTask)
    const used = new Set(remaining.flatMap(item=>item.messages.flatMap(message=>message.attachments??[])))
    const unused = new Set([
      ...actionTask.messages.flatMap(message=>message.attachments??[]).filter(id=>files[id]?.attachment&&!used.has(id)),
      ...files.flatMap((file,id)=>file?.documentTask===actionTask.id?[id]:[]),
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
    const next=remaining.length?remaining:[newTask()]
    if(!remaining.length)documents.current.set(next[0].id,undefined)
    setTasks(next)
    setIndex(selected>=0 ? selected : Math.max(0, Math.min(removed, remaining.length-1)))
  }
  const [config,setConfig]=useState(()=>initialConfig??readConfig()),[settings,setSettings]=useState(false)
  const [providerSaveError,setProviderSaveError]=useState('')
  async function saveProviderConfig(next:Config) {
    if (!storage&&window.eiagentDesktop) {
      throw Error('无法打开本地存储。请关闭所有 EIagent 窗口后重新打开，再保存供应商。')
    }
    try {
      if (storage) await storage.saveProviders(next)
      else persistConfig(next)
    } catch {
      throw Error('供应商配置保存失败，请重试。')
    }
  }
  const requests=useRef(new Map<string,AbortController>())
  const pending=requests.current.has(task.id)||Boolean(wordApprovals?.has(task.id))
  const provider=config.profiles.find(p=>p.id===config.active)
  const [pasteError,setPasteError]=useState<{task:string,text:string}>()
  function pasteImages(event:React.ClipboardEvent<HTMLTextAreaElement>){
    const {images,issue}=clipboardImages(event.clipboardData,task.draftImages?.length??0)
    if(!images.length&&!issue)return
    event.preventDefault()
    setPasteError(issue?{task:task.id,text:issue}:undefined)
    if(images.length)setTasks(current=>current.map(item=>item.id===task.id?{
      ...item,draftImages:[...(item.draftImages??[]),...images].slice(0,maxChatImages),
    }:item))
  }
  function removeDraftImage(index:number){
    update({draftImages:task.draftImages?.filter((_,at)=>at!==index)})
    setPasteError(undefined)
  }
  const chatInput=useRef<HTMLTextAreaElement>(null)
  function returnToChat(){
    show(1,true)
    requestAnimationFrame(()=>chatInput.current?.focus())
  }
  function send(){
    const text=task.draft.trim()
    const pastedImages=task.draftImages
    if((!text&&!pastedImages?.length)||pending)return
    if(pastedImages?.length&&!provider){
      setSettings(true)
      return
    }
    setPasteError(undefined)
    const messages:Message[]=[...task.messages,{text,user:true,pastedImages}]
    const patch={draft:'',draftImages:undefined,
      name:task.messages.length||task.named?task.name:Array.from(text).slice(0,20).join('')||'图片对话'}
    if(provider) return void generate(messages,messages.length,patch)
    update({...patch,messages:[...messages,{text:'这里是工作台的示例回复。你可以打开下面的报告，在右侧查看页面并继续提问。',user:false,attachments:[0,1]}]})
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
    if(!recovery)return
    wordApprovals?.delete(task.id)
    void generate(task.messages,recovery.checkpoint.position,{},recovery)
  },[task.id,workspaceReady])
  async function generate(messages:Message[], position:number, patch:Partial<Task>={}, recovery?:RestoredWordApproval) {
    if ((!provider&&!recovery)||requests.current.has(task.id)) return
    const id=task.id
    const controller=new AbortController()
    const startingDirectory=currentRights.current.workspace
    let waitingApproval=recovery
    let checkpointId=recovery?.checkpoint.id
    let activeTool:ToolExecution|undefined
    const executions=messages[position]?.executions??[]
    const interrupted=recovery?executions.at(-1):undefined
    const attempt:ExecutionAttempt={startedAt:interrupted?.startedAt??Date.now(),status:'running',
      stage:recovery?'正在恢复 Word 审批':'等待模型响应',tools:interrupted?.tools??[]}
    const waiting:Message={text:'',user:false,working:true,
      executions:[...(interrupted?executions.slice(0,-1):executions),attempt],
      wordApprovalId:checkpointId,
      images:messages[position]?.images,
      reviewedDocument:messages[position]?.reviewedDocument,reviewedDocuments:messages[position]?.reviewedDocuments}
    const next=[...messages]
    next[position]=waiting
    requests.current.set(id,controller)
    update({...patch,messages:next},id)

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
      const now=Date.now()
      change(message=>changeExecution({...message,text:text??message.text,working:false,failed:status!=='completed',notice:stage},
        current=>status==='interrupted'?interruptExecution(current,stage,now):{...current,status,stage}))
    }
    function settleWordApproval() {
      const done=checkpointId
      if(done)change(message=>({...message,wordApprovalDone:done}))
      checkpointId=undefined
      waitingApproval=undefined
    }
    function commitDocument(next:DocumentDraft) {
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
            const work={...selectedWork,proposal:{...next.proposal,before:selected.before,replyIndex:position}}
            commitDocument(selectedWork===currentDraft ? {...currentDraft,...work}
              : {...currentDraft,other:currentDraft.other?.map(item=>item===selectedWork?work:item)})
            revised=true
            return
          }
          if(!documents.current.has(id)||documents.current.get(id)!==expected)throw Error('工作稿已更改，请重试')
          commitDocument(next.proposal?.id&&next.proposal.replyIndex===undefined
            ? {...next,proposal:{...next.proposal,replyIndex:position}}
            : next)
        },
      }
      let base:Access|undefined
      let imageBase:ImageConfig|undefined
      let documentRights:Access
      function access(){
        const current=currentRights.current
        const image=imageConfig.current
        if(base!==current||imageBase!==image){
          base=current
          imageBase=image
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
            }:undefined)
          documentRights={...accessPolicy,async stageText(file,text,checkAuthorization){
            const existing=textEdits.current.get(id)?.find(edit=>edit.file===file)
            const revision=existing?.revision??await outputRevision(file)
            checkAuthorization()
            const edits=textEdits.current.get(id)??[]
            textEdits.current.set(id,[...edits.filter(edit=>edit!==existing),{id:existing?.id??crypto.randomUUID(),file,text,revision}])
            refreshTextEdits(value=>value+1)
          }}
          if(selection)documentRights.allowed=documentRights.allowed.filter(name=>name==='read_document'||name==='write_document')
        }
        return documentRights
      }
      const history=messages.slice(0,position).filter(message=>message.text||message.pastedImages?.length)
        .map(message=>({role:message.user?'user' as const:'assistant' as const,pastedImages:message.pastedImages,
          content:message.documentIteration?'请用文档工具处理以下要求。参考文件用 read_text 按路径读取，优先使用工作区相对路径。只有明确指定另一份文件作为底稿时才切换工作稿。工作区内先确认目标，再用 open_document 切换。已有工作稿时先读取再编辑。修改多份文件时逐份打开、读取并生成建议，全部处理后再回复。各文件的建议独立保留，无需等待用户审阅才切换。需要引用切换前的工作稿时，使用 read_document 并设置 previous 为 true。\n'+message.text:message.text}))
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
      const reply=await requestReply(runProvider,history,controller.signal,(stage,text)=>{
        change(message=>changeExecution({...message,text:text??message.text},current=>({...current,stage})))
      },access,(...args)=>ask(id,...args),tool=>{
        activeTool=tool
        change(message=>changeExecution(message,current=>recordTool(current,tool)))
      },wordApproval&&storage&&!restoreFailed?{
        cursor:recovery?.checkpoint.cursor,
        async approve(cursor,args,current) {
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
            const signal=controller.signal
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
          const allowed=waitingApproval?.decision??await wordApproval.decide(id,checkpoint.id,
            await ask(id,'write_document',args,current,controller.signal))
          if(allowed){
            controller.signal.throwIfAborted()
            if(current!==access()||identity!==checkpoint.workspace)throw Error('权限或工作区已更改，请重新请求')
            if(await wordBasis(current)!==checkpoint.basis)throw Error('工作稿或磁盘原稿已更改，请重新读取')
          }
          return allowed
        },
        settled:settleWordApproval,
      }:undefined)
      controller.signal.throwIfAborted()
      if(selection&&!revised){
        finish('failed','未生成选区修改建议',reply)
        return
      }
      finish('completed','回复完成',reply)
    } catch (error) {
      if(controller.signal.aborted)finish('interrupted','已停止生成')
      else if(error instanceof DOMException&&error.name==='TimeoutError')finish('failed','供应商响应超时，请稍后重试。')
      else if(error instanceof TypeError)finish('failed','连接失败，请检查 API 地址或网络。')
      else if(error instanceof SyntaxError)finish('failed','供应商返回了无法读取的回复。')
      else finish('failed',error instanceof Error?error.message:'请求失败')
    } finally {
      settleWordApproval()
      pendingWordSaves.current.delete(id)
      requests.current.delete(id)
    }
  }
  function closeButton(i:number){return <button aria-label={'关闭'+panes[i]+'栏'} onClick={()=>show(i,false)}><X/></button>}
  const sidebar=<aside>
    <div className="sidehead"><span>工作空间</span>{closeButton(0)}</div>
    <button className="new" onClick={()=>{const next=newTask();documents.current.set(next.id,undefined);setTasks([...tasks,next]);setIndex(tasks.length);show(1,true)}}><Plus/>新建任务</button>
    <div className="label">任务</div>
    <div className="tasklist">{tasks.map((item,i)=><div key={item.id} className={index===i?'selected':''}>
      <button className="taskName" title={item.name} aria-current={index===i?'true':undefined}
        onClick={()=>{setIndex(i);show(1,true)}}><MessageSquare/><span>{item.name}</span></button>
      <button className="taskAction" aria-label="重命名任务" title="重命名任务"
        onClick={()=>setTaskAction({action:'rename',id:item.id})}><Pencil/></button>
      <button className="taskAction" aria-label="删除任务" title="删除任务"
        onClick={()=>setTaskAction({action:'delete',id:item.id})}><Trash2/></button>
    </div>)}</div>
    <div className="label lined projectFilesHeading">
      <span>项目文件</span>
      {workspace&&<button type="button" aria-label="刷新文件树" title="刷新文件树"
        onClick={()=>{setFolder(true);refreshWorkspace(workspace.revision,null)}}><RefreshCw/></button>}
    </div>
    <button className="folder" aria-expanded={folder} onClick={()=>setFolder(!folder)}>
      {folder?<ChevronDown/>:<ChevronRight/>}{folder?<FolderOpen/>:<Folder/>}{workspace?.directory.name||'研究资料'}
    </button>
    {folder && (workspace
      ? <WorkspaceTree key={workspace.revision} directory={workspace.directory} onOpen={previewWorkspaceFile} version={workspaceTreeVersion}/>
      : <div className="tree">{files.map((f,i)=>f&&<button key={i} onClick={()=>open(i)}><FileText/>{f.name}</button>)}</div>)}
    {workspace?.directory.importItems&&<div className="workspaceImport">
      <select aria-label="导入类型" value={workspaceImportKind} disabled={importingWorkspace||choosingWorkspace}
        onChange={event=>setWorkspaceImportKind(event.target.value as WorkspaceImportKind)}>
        <option value="draft">文档底稿</option><option value="template">模板</option>
        <option value="reference">参考资料</option><option value="library">本地开源库</option>
      </select>
      <button type="button" disabled={importingWorkspace||choosingWorkspace}
        onClick={()=>void importWorkspaceItems()}>{importingWorkspace?'正在导入…':'导入到工作空间'}</button>
      {workspaceImportNotice&&<small role="status">{workspaceImportNotice}</small>}
    </div>}
    <button className="local" disabled={choosingWorkspace||importingWorkspace} onClick={()=>void chooseWorkspace()}><Monitor/>更改工作空间</button>
    {workspaceError&&<small role="alert">{workspaceError}</small>}
    <input hidden ref={el=>{directory.current=el;el?.setAttribute('webkitdirectory','')}} type="file" onChange={e=>{
      const entries=Array.from(e.target.files||[])
      if(entries.length)activateWorkspace(uploadedDirectory(entries))
      e.target.value=''
    }}/>
  </aside>
  const toolApproval=approval&&<section className="approvalCard" aria-label="工具调用确认">
    <strong>是否允许{labels[approval.name]}？</strong><pre>{approval.detail}</pre>
    <button onClick={()=>approval.finish(true)} type="button">允许这一次</button>
    <button onClick={()=>approval.finish(false)} type="button">拒绝</button>
  </section>
  const permissions=<select aria-label="权限模式" value={rights.mode} onChange={e=>{
    approvals.forEach(a=>a.finish(false))
    applyRights(policy(e.target.value as Mode,rights.workspace,e.target.value==='只读'?undefined:rights.output))
  }}>{modes.map(mode=><option key={mode}>{mode}</option>)}</select>
  const lastReplyIndex=task.messages.reduce((last,message,index)=>message.user?last:index,-1)
  const pendingDocuments=[task.document,...(task.document?.other??[])].flatMap(work=>work?.proposal
    ? [{proposal:work.proposal,path:work.source?.path,position:work.proposal.replyIndex??lastReplyIndex}]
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
    setIterationOpen(true)
  }
  async function decideDocument(entry:typeof activeReview,apply:boolean,reviewed?:File){
    const id=task.id
    const draft=documents.current.get(id)
    if(!entry||!draft)return
    const {proposal,path,position}=entry
    const work=[draft,...(draft.other??[])].find(candidate=>candidate.proposal===proposal)
    if(!work)return
    setDocumentError('')
    let checked=work
    if(apply&&work.source){
      try{
        const directory=currentRights.current.workspace
        checked=await latestDocumentWork(work,directory)
        if(directory!==currentRights.current.workspace)throw Error('工作区已切换，请重新审阅')
        if(checked.file!==work.file)throw Error('磁盘文件已修改。请放弃这份旧建议，再基于最新文档生成建议。')
      }catch(error){
        setDocumentError(error instanceof Error?error.message:'无法检查磁盘文档')
        return
      }
    }
    if(documents.current.get(id)!==draft)return
    const reviewedDocument={file:reviewed??proposal.after,applied:apply,path,source:checked.source}
    const resolved={...checked,file:apply?reviewedDocument.file:work.file,proposal:undefined}
    const document=work===draft
      ? {...draft,...resolved}
      : {...draft,other:draft.other?.map(candidate=>candidate===work?resolved:candidate)
        .filter(candidate=>candidate.file||candidate.proposal)}
    documents.current.set(id,document)
    setTasks(current=>current.map(item=>item.id===id?{...item,document,
      messages:position===-1
        ? [...item.messages,{text:'',user:false,reviewedDocument}]
        : item.messages.map((message,index)=>index===position?{...message,reviewedDocument:undefined,
          reviewedDocuments:[...(message.reviewedDocuments??(message.reviewedDocument?[message.reviewedDocument]:[])),reviewedDocument]}:message)}:item))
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
    refreshTextEdits(value=>value+1)
  }
  const fileChanges=[
    ...pendingDocuments.map((entry,index)=>({
      key:'document-'+(entry.proposal.id??index),name:entry.path??entry.proposal.after.name,
      open:()=>openDocumentReview(entry.proposal),decide:(apply:boolean)=>decideDocument(entry,apply),
    })),
    ...(textEdits.current.get(task.id)??[]).map(edit=>({
      key:edit.id,name:edit.file.name,open:undefined,decide:(apply:boolean)=>decideText(edit,apply),
    })),
  ]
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
      <small><span id={detailId+'-status'}>{status}</span> · <span className="documentReviewEntryAction">{label}</span></small>
    </span>
    <ChevronRight/>
  </button>
  }
  function pendingEntries(position:number){
    return pendingDocuments.filter(entry=>entry.position===position).map(({proposal,path})=>
      documentEntry(proposal.after,'document-pending-'+(proposal.id??'legacy'),path,proposal))
  }
  const chat=<section className="chat">
    <div className="panehead"><MessageSquare/><strong>对话</strong>{closeButton(1)}</div>
    <div className="messages">
      <h1>{task.name}</h1>
      {task.messages.map((message,position)=><div key={task.id+':'+position} className={message.user?'user':'reply'}>
        <ReplyActivity message={message}/>
        {message.user?(message.text&&<p>{message.text}</p>):<ReplyMarkdown text={message.text} onOpen={openWeb}/>}
        {message.pastedImages&&<ChatImages files={message.pastedImages}/>}
        {message.attachments?.map(id=>{
          const file=files[id]
          return file&&<button key={id} className="attachment" onClick={()=>open(id)}>
            <span className="fileicon"><FileText/></span><span><b>{file.name}</b><small>PDF 文档{id<2?' · 2 页':''}</small></span><ArrowUpRight/>
          </button>
        })}
        {pendingEntries(position)}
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
        {!message.user&&<div className="replyActions">
          {message.failed&&<button disabled={pending} onClick={()=>retry(position)}>重试</button>}
          {message.text&&!message.working&&<CopyReply text={message.text}/>}
        </div>}
      </div>)}
      {pendingEntries(-1)}
      <div ref={end}/>
    </div>
    {fileChanges.length>0&&<section className="composerChanges" aria-label="待审文件改动">
      <header>待审文件改动 · {fileChanges.length}</header>
      <ul>{fileChanges.map(({key,name,open,decide})=><li key={key}>
        {open?<button type="button" className="composerChangeName" title={name} onClick={open}><FileText/><span>{name}</span></button>
          : <span className="composerChangeName" title={name}><FileText/><span>{name}</span></span>}
        <button type="button" className="keepChange" disabled={pending||savingTextEdit} onClick={()=>void decide(true)}>保留</button>
        <button type="button" disabled={pending||savingTextEdit} onClick={()=>void decide(false)}>撤销</button>
      </li>)}</ul>
    </section>}
    <div className="composer">
      {!iterationOpen&&toolApproval}
      {provider&&<ModelControls profile={provider} change={updated=>{
        const next={...config,profiles:config.profiles.map(p=>p.id===updated.id?updated:p)}
        setConfig(next)
        setProviderSaveError('')
        void saveProviderConfig(next).catch(error=>setProviderSaveError(error.message))
      }}/>}
      <ChatImages files={task.draftImages??[]} remove={removeDraftImage}/>
      {pasteError?.task===task.id&&<small role="alert">{pasteError.text}</small>}
      <textarea ref={chatInput} aria-label="消息" placeholder="写下问题或任务…" value={task.draft} onChange={e=>update({draft:e.target.value})} onPaste={pasteImages}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
      <div>
        {!iterationOpen&&permissions}
        <div className="fileActions">
          <button className="composerIcon" popoverTarget="file-actions" aria-label="文件" title="文件操作"><Paperclip/></button>
          <div id="file-actions" popover="auto">
            <button onClick={()=>{document.getElementById('file-actions')?.hidePopover();input.current?.click()}}>添加 PDF 到对话</button>
            <button onClick={()=>{document.getElementById('file-actions')?.hidePopover();documentInput.current?.click()}}>导入文档或模板</button>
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
        {permissionError&&<small role="alert">{permissionError}</small>}
        {documentError&&<small role="alert">{documentError}</small>}
        {task.document?.file&&<button className="composerIcon" onClick={openDocument} aria-label="查看工作稿" title="查看工作稿"><BookOpen/></button>}
        {provider?<small>{provider.name}</small>:<span className="demoMode"><small>示例模式</small><button onClick={()=>setSettings(true)}>配置模型</button></span>}
        {pending
          ? <button className="send" aria-label="停止生成" title="停止生成" onClick={()=>requests.current.get(task.id)?.abort()}>■</button>
          : <button aria-label="发送" className="send" disabled={!task.draft.trim()&&!task.draftImages?.length} onClick={send}><ArrowUp/></button>}
      </div>
    </div>
  </section>
  const activeFile=files[active]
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
  const preview=<section className="preview">
    <div className="panehead"><PanelRight/><strong>预览</strong>
      <form onSubmit={event=>{
        event.preventDefault()
        const field=event.currentTarget.elements.namedItem('address') as HTMLInputElement
        if (/^https?:\/\//i.test(field.value)) openWeb(field.value)
      }}><input aria-label="网页地址" name="address" type="url" placeholder="粘贴网址，按回车打开"/></form>
      {closeButton(2)}
    </div>
    <PreviewTabs tabs={tabs.flatMap(id=>{
      const file=files[id]
      if (!file) return []
      const label=file.web?file.url:file.workspacePath?.replace(/^\d+\//,'')??file.name
      const draft=file.documentTask?documents.current.get(file.documentTask):undefined
      const name=draft?.file?.name??draft?.proposal?.after.name??file.name
      return [{id,name,label:file.documentTask?name:label,web:file.web}]
    })} active={active} onSelect={setActive} onClose={close}/>
    <div className="previewPanel" id="preview-panel" role={activeFile?'tabpanel':undefined}
      aria-labelledby={activeFile?`preview-tab-${active}`:undefined}>
    {documentTask
      ? documentSource
          ? <FilePreview key={active} source={documentSource} showReadError onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom}}/>
          : <div className="empty">当前任务没有工作稿。</div>
      : activeFile?.web
      ? <WebReader key={active} url={activeFile.url}/>
      : activeFile?.source&&!/\.pdf$/i.test(activeFile.name)
        ? <FilePreview key={active} source={activeFile.source} onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom}}/>
        : activeFile
          ? <Reader key={active} url={activeFile.url} source={activeFile.source} wordExportName={activeFile.name} position={readingPositions.current[active]} onPosition={position=>{readingPositions.current[active]=position}}/>
          : <div className="empty"><BookOpen/>从左侧文件栏选择文件，或打开对话中的附件。</div>}
    </div>
  </section>
  return <>
    <header className="bar">
      <Mark/><b>EIagent</b>
      <button onClick={()=>setIterationOpen(true)}><FileText/>文档迭代</button>
      {imageBridge&&<button onClick={()=>void openImageSettings()}>图片扩展</button>}
      <button className="iconTool" aria-label="设置" title="设置" onClick={()=>setSettings(true)}><Settings/></button>
      <button className="iconTool" aria-label="布局" title="布局" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Columns3/></button>
      {menu&&<div className="menu">
        <fieldset className="themeChoices"><legend>外观</legend>
          {Object.entries({light:'浅色',warm:'暖色'}).map(([value,label])=>
            <label key={value}><input type="radio" name="theme" checked={theme===value} onChange={()=>setTheme(value)}/>{label}</label>)}
        </fieldset>
        {panes.map((name,i)=><label key={name}><input aria-label={'显示'+name+'栏'} type="checkbox" checked={visible[i]} onChange={e=>show(i,e.target.checked)}/>{name}栏</label>)}
        <button onClick={()=>{reset();setMenu(false)}}>恢复默认布局</button>
      </div>}
    </header>
    {imageError&&<p className="storageError" role="alert">{imageError}</p>}
    {imageBridge&&imageSettings&&<ImageExtension bridge={imageBridge} config={imageSettings} close={()=>setImageSettings(undefined)} save={config=>{
      imageConfig.current=config
      setImageSettings(undefined)
    }}/>}
    {storageError&&<p className="storageError" role="alert">{storageError}</p>}
    {providerSaveError&&<p className="storageError" role="alert">{providerSaveError}</p>}
    {settings&&<Providers config={config} save={async next=>{
      await saveProviderConfig(next)
      setConfig(next)
      setProviderSaveError('')
    }} close={()=>setSettings(false)}/>}
    {taskAction&&actionTask&&<TaskDialog action={taskAction.action} name={actionTask.name} onConfirm={confirmTaskAction} onClose={()=>setTaskAction(undefined)}/>}
    {iterationOpen&&<DocumentIteration key={task.id} draftSource={iterationSource} reviewedFile={reviewedEntry?.file} reviewedSource={reviewedSource}
      review={activeReview?.proposal} reviewOptions={pendingDocuments} selectReview={setSelectedProposal}
      pending={pending} error={documentError} returnToChat={returnToChat}
      close={()=>{setIterationOpen(false);setReviewedEntry(undefined);setSelectedProposal(undefined);setDocumentError('')}} importFile={()=>documentInput.current?.click()}
      openLink={openWeb}
      revise={reviseDocument} decide={(apply,reviewed)=>decideDocument(activeReview,apply,reviewed)}/>}
    <main>
      <PanelGroup key={revision} direction="horizontal" onLayout={remember}>
        {[sidebar,chat,preview].map((content,i)=>visible[i]&&<Fragment key={i}>
          {visible.slice(0,i).some(Boolean)&&<PanelResizeHandle className="handle"/>}
          <Panel id={panes[i]} order={i} defaultSize={sizes[visible.slice(0,i).filter(Boolean).length]} minSize={i===0?12:19}>{content}</Panel>
        </Fragment>)}
      </PanelGroup>
      {visible.every(value=>!value)&&<button className="restore" onClick={()=>setVisible(defaultVisibility)}><Layers3/>恢复三栏布局</button>}
    </main>
    <input ref={input} hidden type="file" accept="application/pdf,.pdf" onChange={e=>{
      const file=e.target.files?.[0]
      if (!file) return
      const id=files.length
      setFiles([...files,attachedPdf({id:crypto.randomUUID(),file})])
      update({messages:[...task.messages,{user:true,text:'已添加附件',attachments:[id]}]})
      open(id)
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
          <p role="alert">无法打开本地存储。请关闭其他 EIagent 窗口，然后重试。</p>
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
