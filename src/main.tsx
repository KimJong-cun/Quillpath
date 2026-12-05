import {labels,modes,policy,type Mode,type Access,type ToolName,type OutputFile} from './toolAccess'
import {WebReader} from './WebReader'
import {ReplyMarkdown} from './ReplyMarkdown'
import {ModelControls,persistConfig,Providers,readConfig,requestReply} from './Providers'
import React,{Fragment,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Panel,PanelGroup,PanelResizeHandle} from 'react-resizable-panels'
import {Activity,ArrowUp,ArrowUpRight,BookOpen,ChevronDown,ChevronRight,Columns3,FileText,Folder,FolderOpen,Layers3,MessageSquare,Monitor,PanelRight,Paperclip,Plus,SquarePen,X} from 'lucide-react'
import {Reader,type ReadingPosition} from './Reader'
import {WorkspaceTree} from './WorkspaceTree'
import {FilePreview} from './FilePreview'
import {uploadedDirectory,type WorkspaceDirectory,type WorkspaceFile} from './workspaceFiles'
import './style.css'

type Item={name:string,url:string,web?:boolean,source?:WorkspaceFile,workspacePath?:string}
const reports:Item[]=[{name:'睡眠干预效果报告.pdf',url:'/reports/sleep.pdf'},{name:'研究设计与方法.pdf',url:'/reports/methods.pdf'}]
const panes=['文件','对话','预览']
type Message={text:string,user:boolean,attachments?:number[],stages?:string[],notice?:string,working?:boolean}
type Task={name:string,draft:string,messages:Message[]}
const first:Task={name:'多中心睡眠干预研究',draft:'',messages:[
  {user:true,text:'请整理三个研究中心的睡眠干预结果，并生成一份可以预览的分析报告。'},
  {user:false,text:'已整理三个研究中心的示例数据。报告对比了基线、第 4 周和第 8 周的睡眠效率变化，并附上研究设计与测量方法。',attachments:[0,1]}]}
function Mark(){return <span className="mark"><Activity size={21}/></span>}
function App(){
  const [tasks,setTasks]=useState<Task[]>([first]),[index,setIndex]=useState(0)
  const task=tasks[index]
  const [visible,setVisible]=useState([true,true,true]),[menu,setMenu]=useState(false),[folder,setFolder]=useState(true)
  const [tabs,setTabs]=useState([0]),[active,setActive]=useState(0)
  const readingPositions=useRef<Record<number,ReadingPosition>>({})
  const fileZooms=useRef<Record<number,number>>({})
  const [files,setFiles]=useState(reports)
  const [workspace,setWorkspace]=useState<{directory:WorkspaceDirectory,revision:number}>()
  const [workspaceError,setWorkspaceError]=useState('')
  const [rights,setRights]=useState<Access>(()=>policy("询问我"))
  const currentRights=useRef(rights)
  function applyRights(next:Access){currentRights.current=next;setRights(next)}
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
  type Approval={task:number,name:ToolName,detail:string,finish:(ok:boolean)=>void}
  const [approvals,setApprovals]=useState<Approval[]>([])
  const approval=approvals.find(a=>a.task===index)
  function ask(name:ToolName,args:Record<string,unknown>,access:Access,signal:AbortSignal){
    if(signal.aborted)return Promise.resolve(false)
    return new Promise<boolean>(resolve=>{
      const detail=name==='write_text'?'将覆盖 '+access.output?.name+'\n'+String(args.text??''):name==='read_text'?'读取并发送给供应商：'+String(args.path):name==='list_files'?'发送当前工作空间的文件列表给供应商':name==='calculate'?JSON.stringify(args):'获取本机当前日期和时间'
      const cancel=()=>finish(false)
      function finish(ok:boolean){
        signal.removeEventListener('abort',cancel)
        setApprovals(list=>list.filter(a=>a.finish!==finish))
        resolve(ok)
      }
      signal.addEventListener('abort',cancel,{once:true})
      setApprovals(list=>[...list,{task:index,name,detail,finish}])
    })
  }
  const directory=useRef<HTMLInputElement>(null)
  function useWorkspace(selected:WorkspaceDirectory){
    applyRights(policy(currentRights.current.mode,selected))
    setWorkspace(previous=>({directory:selected,revision:(previous?.revision??0)+1}))
    setFolder(true)
  }
  async function chooseWorkspace(){
    setWorkspaceError('')
    const picker=window as Window & {showDirectoryPicker?: (options:{mode:'read'})=>Promise<WorkspaceDirectory>}
    if(!picker.showDirectoryPicker){directory.current?.click();return}
    try {
      useWorkspace(await picker.showDirectoryPicker({mode:'read'}))
    } catch(error) {
      if(error instanceof DOMException&&error.name==='AbortError')return
      if(error instanceof DOMException&&error.name==='SecurityError'){directory.current?.click();return}
      setWorkspaceError('无法打开工作空间')
    }
  }
  function previewWorkspaceFile(file:WorkspaceFile,path:string){
    const workspacePath=`${workspace?.revision}/${path}`
    const existing=files.findIndex(item=>item.workspacePath===workspacePath)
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
    const existing=files.findIndex(item=>item.web&&item.url===url.href)
    if(existing>=0){open(existing);return}
    setFiles([...files,{name:url.hostname,url:url.href,web:true}])
    open(files.length)
  }
  function close(id:number){const left=tabs.filter(k=>k!==id);setTabs(left);if(active===id)setActive(left.at(-1)??-1)}
  function update(patch:Partial<Task>){setTasks(t=>t.map((item,k)=>k===index?{...item,...patch}:item))}
  const [config,setConfig]=useState(readConfig),[settings,setSettings]=useState(false)
  const requests=useRef(new Map<number,AbortController>())
  const pending=requests.current.has(index)
  const provider=config.profiles.find(p=>p.id===config.active)
  async function send(){
    const text=task.draft.trim()
    if(!text||pending)return
    if(provider){
      const messages=[...task.messages,{text,user:true}]
      const controller=new AbortController()
      requests.current.set(index,controller)
      const position=messages.length
      update({draft:'',name:task.messages.length?task.name:text.slice(0,20),messages:[...messages,{text:'',user:false,working:true,stages:['等待模型响应']}]})
      function change(transform:(m:Message)=>Message){
        setTasks(current=>current.map((t,k)=>k===index?{...t,messages:t.messages.map((m,i)=>i===position?transform(m):m)}:t))
      }
      try{
        const reply=await requestReply(provider,messages.filter(m=>m.text).map(m=>({role:m.user?'user':'assistant',content:m.text})),controller.signal,(stage,text)=>{
          change(m=>({...m,text:text??m.text,stages:m.stages?.at(-1)===stage?m.stages:[...(m.stages||[]),stage]}))
        },()=>currentRights.current,ask)
        change(m=>({...m,text:reply,working:false,notice:'回复完成'}))
      }catch(e){
        const notice=controller.signal.aborted?'已停止生成':e instanceof TypeError?'连接失败，请检查 API 地址或网络。':e instanceof Error?e.message:'请求失败'
        change(m=>({...m,working:false,notice}))
      }finally{requests.current.delete(index)}
      return
    }
    update({draft:'',name:task.messages.length?task.name:text.slice(0,20),messages:[...task.messages,{text,user:true},{text:'这里是工作台的示例回复。你可以打开下面的报告，在右侧查看页面并继续提问。',user:false,attachments:[0,1]}]})
  }
  function closeButton(i:number){return <button aria-label={'关闭'+panes[i]+'栏'} onClick={()=>show(i,false)}><X/></button>}
  const sidebar=<aside>
    <div className="sidehead"><span>工作空间</span>{closeButton(0)}</div>
    <button className="new" onClick={()=>{setTasks([...tasks,{name:'新任务',messages:[],draft:''}]);setIndex(tasks.length);show(1,true)}}><SquarePen/>新建任务<Plus/></button>
    <div className="label">任务</div>
    <div className="tasklist">{tasks.map((t,i)=><button key={i} className={index===i?'selected':''} onClick={()=>{setIndex(i);show(1,true)}}><MessageSquare/>{t.name}</button>)}</div>
    <div className="label lined">项目文件</div>
    <button className="folder" aria-expanded={folder} onClick={()=>setFolder(!folder)}>
      {folder?<ChevronDown/>:<ChevronRight/>}{folder?<FolderOpen/>:<Folder/>}{workspace?.directory.name||'研究资料'}
    </button>
    {folder && (workspace
      ? <WorkspaceTree key={workspace.revision} directory={workspace.directory} onOpen={previewWorkspaceFile}/>
      : <div className="tree">{files.map((f,i)=><button key={i} onClick={()=>open(i)}><FileText/>{f.name}</button>)}</div>)}
    <button className="local" onClick={()=>void chooseWorkspace()}><Monitor/>更改工作空间</button>
    {workspaceError&&<small role="alert">{workspaceError}</small>}
    <input hidden ref={el=>{directory.current=el;el?.setAttribute('webkitdirectory','')}} type="file" onChange={e=>{
      const entries=Array.from(e.target.files||[])
      if(entries.length)useWorkspace(uploadedDirectory(entries))
      e.target.value=''
    }}/>
  </aside>
  const chat=<section className="chat"><div className="panehead"><MessageSquare/><strong>任务对话</strong>{closeButton(1)}</div><div className="messages"><h1>{task.name}</h1>{task.messages.map((m,i)=><div key={i} className={m.user?'user':'reply'}>{!m.user&&<div className="author"><Mark/>EIagent</div>}<>{m.stages&&<details className="replyActivity" data-working={m.working}><summary><span role="status">{m.notice||m.stages.at(-1)}</span></summary><ol>{m.stages.map((stage,n)=><li key={n}>{stage}</li>)}</ol></details>}</>{m.user?<p>{m.text}</p>:<ReplyMarkdown text={m.text} onOpen={openWeb}/>}{m.attachments?.map(id=><button key={id} className="attachment" onClick={()=>open(id)}><span className="fileicon"><FileText/></span><span><b>{files[id].name}</b><small>PDF 文档{id<2?' · 2 页':''}</small></span><ArrowUpRight/></button>)}</div>)}<div ref={end}/></div><div className="composer">{approval&&<section className="approvalCard" aria-label="工具调用确认"><strong>是否允许{labels[approval.name]}？</strong><pre>{approval.detail}</pre><button onClick={()=>approval.finish(true)}>允许这一次</button><button onClick={()=>approval.finish(false)}>拒绝</button></section>}{provider&&<ModelControls profile={provider} change={updated=>{const next={...config,profiles:config.profiles.map(p=>p.id===updated.id?updated:p)};persistConfig(next);setConfig(next)}}/>}<textarea aria-label="消息" placeholder="输入消息，继续研究…" value={task.draft} onChange={e=>update({draft:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/><div><select aria-label="权限模式" value={rights.mode} onChange={e=>{approvals.forEach(a=>a.finish(false));applyRights(policy(e.target.value as Mode,rights.workspace,e.target.value==="只读"?undefined:rights.output))}}>{modes.map(mode=><option key={mode}>{mode}</option>)}</select><div className="fileActions"><button popoverTarget="file-actions" title="文件操作"><Paperclip/>文件</button><div id="file-actions" popover="auto">
<button onClick={()=>{document.getElementById('file-actions')?.hidePopover();input.current?.click()}}>添加 PDF 到对话</button>
{rights.mode!=='只读'&&<><button onClick={()=>{document.getElementById('file-actions')?.hidePopover();void selectOutput()}}>{rights.output?'更改 AI 写入文件':'指定 AI 写入文件'}</button>
{rights.output&&<button onClick={()=>{applyRights(policy(rights.mode,rights.workspace));document.getElementById('file-actions')?.hidePopover()}}>取消写入授权 · {rights.output.name}</button>}</>}
</div></div>{permissionError&&<small role="alert">{permissionError}</small>}<small>{provider?.name||'示例对话'}</small>{pending?<button className="send" aria-label="停止生成" title="停止生成" onClick={()=>requests.current.get(index)?.abort()}>■</button>:<button aria-label="发送" className="send" disabled={!task.draft.trim()} onClick={send}><ArrowUp/></button>}</div></div></section>
  const activeFile=files[active]
  const preview=<section className="preview"><div className="panehead"><PanelRight/><strong>文件预览</strong><form onSubmit={e=>{e.preventDefault();const field=e.currentTarget.elements.namedItem("address") as HTMLInputElement;if(/^https?:\/\//i.test(field.value))openWeb(field.value)}}><input aria-label="网页地址" name="address" type="url" placeholder="输入网址，回车打开"/></form>{closeButton(2)}</div><div className="tabs">{tabs.map(id=><div key={id} className={'tab '+(id===active?'active':'')}><button onClick={()=>setActive(id)}><FileText/>{files[id].name}</button><button aria-label={'关闭 '+files[id].name} onClick={()=>close(id)}><X/></button></div>)}</div>{activeFile?.web?<WebReader key={active} url={activeFile.url}/>:activeFile?.source&&!/\.pdf$/i.test(activeFile.name)?<FilePreview key={active} source={activeFile.source} onOpen={openWeb} initialZoom={fileZooms.current[active]} onZoom={zoom=>{fileZooms.current[active]=zoom}}/>:activeFile?<Reader key={active} url={activeFile.url} source={activeFile.source} position={readingPositions.current[active]} onPosition={position=>{readingPositions.current[active]=position}}/>:<div className="empty"><BookOpen/>从对话或文件栏打开 PDF</div>}</section>
  return <><header className="bar"><Mark/><b>EIagent</b><i/><span>研究工作台</span><button onClick={()=>setSettings(true)}>设置</button><button aria-label="布局" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Columns3/>布局<ChevronDown/></button>{menu&&<div className="menu">{panes.map((n,i)=><label key={n}><input aria-label={'显示'+n+'栏'} type="checkbox" checked={visible[i]} onChange={e=>show(i,e.target.checked)}/>{n}栏</label>)}</div>}</header>{settings&&<Providers config={config} save={setConfig} close={()=>setSettings(false)}/>}<main><PanelGroup direction="horizontal">{[sidebar,chat,preview].map((content,i)=>visible[i]&&<Fragment key={i}>{visible.slice(0,i).some(Boolean)&&<PanelResizeHandle className="handle"/>}<Panel id={panes[i]} order={i} defaultSize={[19,42,39][i]} minSize={i===0?12:19}>{content}</Panel></Fragment>)}</PanelGroup>{visible.every(v=>!v)&&<button className="restore" onClick={()=>setVisible([true,true,true])}><Layers3/>恢复三栏布局</button>}</main><input ref={input} hidden type="file" accept="application/pdf,.pdf" onChange={e=>{const f=e.target.files?.[0];if(!f)return;const id=files.length;setFiles([...files,{name:f.name,url:URL.createObjectURL(f)}]);update({messages:[...task.messages,{user:true,text:'已添加附件',attachments:[id]}]});open(id);e.target.value=''}}/></>
}
createRoot(document.getElementById('root')!).render(<App/>)














