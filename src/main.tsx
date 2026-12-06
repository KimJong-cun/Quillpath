import {labels,modes,policy,type Mode,type Access,type ToolName,type OutputFile} from './toolAccess'
import {WebReader} from './WebReader'
import {ReplyMarkdown} from './ReplyMarkdown'
import {ModelControls,persistConfig,Providers,readConfig,requestReply,type Config} from './Providers'
import React,{Fragment,useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Panel,PanelGroup,PanelResizeHandle} from 'react-resizable-panels'
import {Activity,ArrowUp,ArrowUpRight,BookOpen,ChevronDown,ChevronRight,Columns3,Copy,FileText,Folder,FolderOpen,Layers3,MessageSquare,Monitor,PanelRight,Paperclip,Pencil,Plus,SquarePen,Trash2,X} from 'lucide-react'
import {Reader,type ReadingPosition} from './Reader'
import {WorkspaceTree} from './WorkspaceTree'
import {FilePreview} from './FilePreview'
import {PreviewTabs} from './PreviewTabs'
import type {Zoom} from './PreviewZoom'
import {desktopDirectory,uploadedDirectory,type WorkspaceDirectory,type WorkspaceFile} from './workspaceFiles'
import {openConversationStorage,type Conversations,type ConversationStorage,type Message,type SavedPdf,type Task} from './desktopStorage'
import {defaultVisibility,useWorkspaceLayout} from './workspaceLayout'
import {TaskDialog} from './TaskDialog'
import {DocumentIteration} from './DocumentIteration'
import {activateDocument,describeDocument,type DocumentAccess,type DocumentDraft,type DocumentProposal} from './documents'
import './style.css'

type Item={name:string,url:string,web?:boolean,source?:WorkspaceFile,workspacePath?:string,attachment?:SavedPdf,documentTask?:string}
type WorkspaceTask = Task & {id: string}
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
function App({storage,restored,initialConfig,restoreFailed=false}:{
  storage?:ConversationStorage,restored?:Conversations,initialConfig?:Config,restoreFailed?:boolean
}){
  const [tasks,setTasks]=useState<WorkspaceTask[]>(() => (restored?.tasks ?? [first]).map(task => ({
    ...task, id: task.id ?? crypto.randomUUID(),
  })))
  const [index,setIndex]=useState(restored?.index??0)
  const task=tasks[index]
  const documents=useRef(new Map(tasks.map(item=>[item.id,item.document])))
  const documentInput=useRef<HTMLInputElement>(null)
  const [documentError,setDocumentError]=useState('')
  const [iterationOpen,setIterationOpen]=useState(false)
  const [reviewedFile,setReviewedFile]=useState<File>()
  const [selectedProposal,setSelectedProposal]=useState<DocumentProposal>()
  const {visible,setVisible,sizes,remember,reset,revision}=useWorkspaceLayout()
  const [menu,setMenu]=useState(false),[folder,setFolder]=useState(true)
  const [taskAction,setTaskAction]=useState<{action:'rename'|'delete',id:string}>()
  const actionTask=tasks.find(item=>item.id===taskAction?.id)
  const [tabs,setTabs]=useState([0]),[active,setActive]=useState(0)
  const readingPositions=useRef<Record<number,ReadingPosition>>({})
  const fileZooms=useRef<Record<number,Zoom>>({})
  const [files,setFiles]=useState<(Item|undefined)[]>(()=>[...reports,...(restored?.attachments.map(attachedPdf)??[])])
  const [storageError,setStorageError]=useState(restoreFailed?'无法读取本地对话记录，本次对话暂不保存。':'')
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
    void storage.save({tasks:savedTasks,index,attachments}).then(
      ()=>{if(active)setStorageError('')},
      ()=>{if(active)setStorageError('本地对话保存失败。')},
    )
    return ()=>{active=false}
  },[storage,restoreFailed,tasks,index,files])
  const [workspace,setWorkspace]=useState<{directory:WorkspaceDirectory,revision:number}>()
  const [workspaceError,setWorkspaceError]=useState('')
  const [choosingWorkspace,setChoosingWorkspace]=useState(false)
  const workspaceSelected=useRef(false)
  const [rights,setRights]=useState<Access>(()=>policy("询问我"))
  const currentRights=useRef(rights)
  const applyRights=useCallback((next:Access)=>{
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
        :name==='write_text'?'将覆盖 '+access.output?.name+'\n'+String(args.text??''):name==='read_text'?'读取并发送给供应商：'+String(args.path):name==='list_files'?'发送工作空间文件列表给供应商 · '+String(args.directory??'根目录'):name==='calculate'?JSON.stringify(args):'获取本机当前日期和时间'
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
  },[applyRights])
  useEffect(()=>{
    const bridge=window.eiagentDesktop?.workspace
    if(!bridge)return
    let mounted=true
    void bridge.restore().then(saved=>{
      if(mounted&&!workspaceSelected.current&&saved)activateWorkspace(desktopDirectory(bridge,saved))
    }).catch(()=>{
      if(mounted&&!workspaceSelected.current)setWorkspaceError('上次的工作空间无法打开，请重新选择。')
    })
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
  function previewWorkspaceFile(file:WorkspaceFile,path:string){
    const workspacePath=`${workspace?.revision}/${path}`
    const existing=files.findIndex(item=>item?.workspacePath===workspacePath)
    if(existing>=0){open(existing);return}
    const id=files.length
    setFiles([...files,{name:file.name,source:file,workspacePath,url:''}])
    open(id)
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
  const pending=requests.current.has(task.id)
  const provider=config.profiles.find(p=>p.id===config.active)
  function send(){
    submit(task.draft.trim(),false)
  }
  function submit(text:string,documentIteration:boolean){
    if(!text||pending)return
    const messages:Message[]=[...task.messages,{text,user:true,documentIteration:documentIteration||undefined}]
    const patch={draft:documentIteration?task.draft:'',name:task.messages.length||task.named?task.name:Array.from(text).slice(0,20).join('')}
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
  async function generate(messages:Message[], position:number, patch:Partial<Task>={}) {
    if (!provider || requests.current.has(task.id)) return
    const id=task.id
    const controller=new AbortController()
    const waiting:Message={text:'',user:false,working:true,stages:['等待模型响应'],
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
    try {
      const document:DocumentAccess={
        read:()=>documents.current.get(id),
        commit:(expected,next)=>{
          if(!documents.current.has(id)||documents.current.get(id)!==expected)throw Error('工作稿已更改，请重试')
          saveDocument(id,next.proposal?.id&&next.proposal.replyIndex===undefined
            ? {...next,proposal:{...next.proposal,replyIndex:position}}
            : next)
        },
      }
      let base:Access|undefined
      let documentRights:Access
      function access(){
        const current=currentRights.current
        if(base!==current){
          base=current
          documentRights=policy(current.mode,current.workspace,current.output,document)
        }
        return documentRights
      }
      const history=messages.slice(0,position).filter(message=>message.text)
        .map(message=>({role:message.user?'user':'assistant',
          content:message.documentIteration?'请用文档工具处理以下要求。参考文件用 read_text 按路径读取，优先使用工作区相对路径。只有明确指定另一份文件作为底稿时才切换工作稿。工作区内先确认目标，再用 open_document 切换。已有工作稿时先读取再编辑。修改多份文件时逐份打开、读取并生成建议，全部处理后再回复。各文件的建议独立保留，无需等待用户审阅才切换。需要引用切换前的工作稿时，使用 read_document 并设置 previous 为 true。\n'+message.text:message.text}))
      const reply=await requestReply(provider,history,controller.signal,(stage,text)=>{
        change(message=>({...message,text:text??message.text,
          stages:message.stages?.at(-1)===stage?message.stages:[...(message.stages||[]),stage]}))
      },access,(...args)=>ask(id,...args))
      change(message=>({...message,text:reply,working:false,notice:'回复完成'}))
    } catch (error) {
      const notice=controller.signal.aborted?'已停止生成':error instanceof TypeError
        ? '连接失败，请检查 API 地址或网络。':error instanceof Error?error.message:'请求失败'
      change(message=>({...message,working:false,failed:true,notice}))
    } finally {
      requests.current.delete(id)
    }
  }
  function closeButton(i:number){return <button aria-label={'关闭'+panes[i]+'栏'} onClick={()=>show(i,false)}><X/></button>}
  const sidebar=<aside>
    <div className="sidehead"><span>工作空间</span>{closeButton(0)}</div>
    <button className="new" onClick={()=>{const next=newTask();documents.current.set(next.id,undefined);setTasks([...tasks,next]);setIndex(tasks.length);show(1,true)}}><SquarePen/>新建任务<Plus/></button>
    <div className="label">任务</div>
    <div className="tasklist">{tasks.map((item,i)=><div key={item.id} className={index===i?'selected':''}>
      <button className="taskName" title={item.name} aria-current={index===i?'true':undefined}
        onClick={()=>{setIndex(i);show(1,true)}}><MessageSquare/><span>{item.name}</span></button>
      <button className="taskAction" aria-label="重命名任务" title="重命名任务"
        onClick={()=>setTaskAction({action:'rename',id:item.id})}><Pencil/></button>
      <button className="taskAction" aria-label="删除任务" title="删除任务"
        onClick={()=>setTaskAction({action:'delete',id:item.id})}><Trash2/></button>
    </div>)}</div>
    <div className="label lined">项目文件</div>
    <button className="folder" aria-expanded={folder} onClick={()=>setFolder(!folder)}>
      {folder?<ChevronDown/>:<ChevronRight/>}{folder?<FolderOpen/>:<Folder/>}{workspace?.directory.name||'研究资料'}
    </button>
    {folder && (workspace
      ? <WorkspaceTree key={workspace.revision} directory={workspace.directory} onOpen={previewWorkspaceFile}/>
      : <div className="tree">{files.map((f,i)=>f&&<button key={i} onClick={()=>open(i)}><FileText/>{f.name}</button>)}</div>)}
    <button className="local" disabled={choosingWorkspace} onClick={()=>void chooseWorkspace()}><Monitor/>更改工作空间</button>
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
  function documentEntry(file:File,detailId:string,applied?:boolean,path?:string,proposal?:DocumentProposal){
    const label=applied===undefined?'审阅文档建议':applied?'查看已应用文档':'查看已放弃的建议稿'
    const status=applied===undefined?'待审阅':applied?'已应用':'已放弃'
    return <button key={detailId} type="button" className="attachment documentReviewEntry"
    aria-label={label} aria-describedby={detailId+'-name '+detailId+'-status'} aria-haspopup="dialog"
    onClick={()=>{setSelectedProposal(proposal);setReviewedFile(applied===undefined?undefined:file);setIterationOpen(true)}}>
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
      documentEntry(proposal.after,'document-pending-'+(proposal.id??'legacy'),undefined,path,proposal))
  }
  const chat=<section className="chat">
    <div className="panehead"><MessageSquare/><strong>任务对话</strong>{closeButton(1)}</div>
    <div className="messages">
      <h1>{task.name}</h1>
      {task.messages.map((message,position)=><div key={task.id+':'+position} className={message.user?'user':'reply'}>
        {!message.user&&<div className="author"><Mark/>EIagent</div>}
        {message.stages&&<details className="replyActivity" data-working={message.working}>
          <summary><span role="status">{message.notice||message.stages.at(-1)}</span></summary>
          <ol>{message.stages.map((stage,i)=><li key={i}>{stage}</li>)}</ol>
        </details>}
        {message.user?<p>{message.text}</p>:<ReplyMarkdown text={message.text} onOpen={openWeb}/>}
        {message.attachments?.map(id=>{
          const file=files[id]
          return file&&<button key={id} className="attachment" onClick={()=>open(id)}>
            <span className="fileicon"><FileText/></span><span><b>{file.name}</b><small>PDF 文档{id<2?' · 2 页':''}</small></span><ArrowUpRight/>
          </button>
        })}
        {pendingEntries(position)}
        {(message.reviewedDocuments??(message.reviewedDocument?[message.reviewedDocument]:[])).map(({file,applied,path},index)=>
          documentEntry(file,'document-reviewed-'+position+'-'+index,applied,path))}
        {!message.user&&<div className="replyActions">
          {message.failed&&<button disabled={pending} onClick={()=>retry(position)}>重试</button>}
          {message.text&&!message.working&&<CopyReply text={message.text}/>}
        </div>}
      </div>)}
      {pendingEntries(-1)}
      <div ref={end}/>
    </div>
    <div className="composer">
      {!iterationOpen&&toolApproval}
      {provider&&<ModelControls profile={provider} change={updated=>{
        const next={...config,profiles:config.profiles.map(p=>p.id===updated.id?updated:p)}
        setConfig(next)
        setProviderSaveError('')
        void saveProviderConfig(next).catch(error=>setProviderSaveError(error.message))
      }}/>}
      <textarea aria-label="消息" placeholder="输入消息，继续研究…" value={task.draft} onChange={e=>update({draft:e.target.value})}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
      <div>
        {!iterationOpen&&permissions}
        <div className="fileActions">
          <button popoverTarget="file-actions" title="文件操作"><Paperclip/>文件</button>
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
        {task.document?.file&&<button onClick={openDocument}>查看工作稿</button>}
        {provider?<small>{provider.name}</small>:<span className="demoMode"><small>示例模式</small><button onClick={()=>setSettings(true)}>配置模型</button></span>}
        {pending
          ? <button className="send" aria-label="停止生成" title="停止生成" onClick={()=>requests.current.get(task.id)?.abort()}>■</button>
          : <button aria-label="发送" className="send" disabled={!task.draft.trim()} onClick={send}><ArrowUp/></button>}
      </div>
    </div>
  </section>
  const activeFile=files[active]
  const documentTask=tasks.find(item=>item.id===activeFile?.documentTask)
  const draft=documentTask?.document
  const previewDocument=draft?.file
  const documentSource=React.useMemo<WorkspaceFile|undefined>(()=>previewDocument
    ? {name:previewDocument.name,kind:'file',getFile:async()=>previewDocument}
    : undefined,[previewDocument])
  const preview=<section className="preview">
    <div className="panehead"><PanelRight/><strong>文件预览</strong>
      <form onSubmit={event=>{
        event.preventDefault()
        const field=event.currentTarget.elements.namedItem('address') as HTMLInputElement
        if (/^https?:\/\//i.test(field.value)) openWeb(field.value)
      }}><input aria-label="网页地址" name="address" type="url" placeholder="输入网址，回车打开"/></form>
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
          ? <FilePreview key={active} source={documentSource} onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom}}/>
          : <div className="empty">当前任务没有工作稿。</div>
      : activeFile?.web
      ? <WebReader key={active} url={activeFile.url}/>
      : activeFile?.source&&!/\.pdf$/i.test(activeFile.name)
        ? <FilePreview key={active} source={activeFile.source} onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom}}/>
        : activeFile
          ? <Reader key={active} url={activeFile.url} source={activeFile.source} position={readingPositions.current[active]} onPosition={position=>{readingPositions.current[active]=position}}/>
          : <div className="empty"><BookOpen/>从左侧文件栏选择文件，或打开对话中的附件。</div>}
    </div>
  </section>
  return <>
    <header className="bar">
      <Mark/><b>EIagent</b><i/><span>研究工作台</span>
      <button onClick={()=>setIterationOpen(true)}><FileText/>文档迭代</button>
      <button onClick={()=>setSettings(true)}>设置</button>
      <button aria-label="布局" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Columns3/>布局<ChevronDown/></button>
      {menu&&<div className="menu">
        {panes.map((name,i)=><label key={name}><input aria-label={'显示'+name+'栏'} type="checkbox" checked={visible[i]} onChange={e=>show(i,e.target.checked)}/>{name}栏</label>)}
        <button onClick={()=>{reset();setMenu(false)}}>恢复默认布局</button>
      </div>}
    </header>
    {storageError&&<p className="storageError" role="alert">{storageError}</p>}
    {providerSaveError&&<p className="storageError" role="alert">{providerSaveError}</p>}
    {settings&&<Providers config={config} save={async next=>{
      await saveProviderConfig(next)
      setConfig(next)
      setProviderSaveError('')
    }} close={()=>setSettings(false)}/>}
    {taskAction&&actionTask&&<TaskDialog action={taskAction.action} name={actionTask.name} onConfirm={confirmTaskAction} onClose={()=>setTaskAction(undefined)}/>}
    {iterationOpen&&<DocumentIteration key={task.id} draft={task.document} reviewedFile={reviewedFile}
      review={activeReview?.proposal} reviewOptions={pendingDocuments} selectReview={setSelectedProposal}
      reply={task.messages.at(-2)?.documentIteration?task.messages.at(-1):undefined}
      pending={pending} canSubmit={Boolean(provider)} approval={toolApproval} permissions={permissions} error={documentError}
      close={()=>{setIterationOpen(false);setReviewedFile(undefined);setSelectedProposal(undefined)}} importFile={()=>documentInput.current?.click()}
      submit={text=>submit(text,true)} stop={()=>requests.current.get(task.id)?.abort()}
      configure={()=>setSettings(true)} openLink={openWeb}
      decide={(apply,reviewed)=>{
        const draft=documents.current.get(task.id)
        if(!activeReview||!draft)return
        const {proposal,path,position}=activeReview
        const work=[draft,...(draft.other??[])].find(candidate=>candidate.proposal===proposal)
        if(!work)return
        const reviewedDocument={file:reviewed??proposal.after,applied:apply,path}
        const resolved={...work,file:apply?reviewedDocument.file:work.file,proposal:undefined}
        const document=work===draft
          ? {...draft,...resolved}
          : {...draft,other:draft.other?.map(candidate=>candidate===work?resolved:candidate)
            .filter(candidate=>candidate.file||candidate.proposal)}
        documents.current.set(task.id,document)
        setTasks(current=>current.map(item=>item.id===task.id?{...item,document,
          messages:position===-1
            ? [...item.messages,{text:'',user:false,reviewedDocument}]
            : item.messages.map((message,index)=>index===position?{...message,reviewedDocument:undefined,
              reviewedDocuments:[...(message.reviewedDocuments??(message.reviewedDocument?[message.reviewedDocument]:[])),reviewedDocument]}:message)}:item))
      }}/>}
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
      root.render(<App storage={storage} initialConfig={initialConfig} restoreFailed={conversations.status==='rejected'}
        restored={conversations.status==='fulfilled'?conversations.value:undefined}/>)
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
