import type {Job,Artifact} from './subagent'
import type {Access,ToolName} from './toolAccess'
import {workspaceRelativePath} from './workspaceFiles'
import {latestDocumentWork,type DocumentAccess,type DocumentDraft} from './documents'

// A child owns its active document. A completed suggestion enters the root review list
// without moving the parent's current document or invalidating an unrelated selection.
export function agentWorkspace(job:Job,root:()=>Access,stopTimeoutMs=10000){
  const {state,signal}=job
  const agent={id:state.id,run:state.run,task:state.task}
  const initial=root()
  const workspace=initial.workspace
  const desktopId=workspace?.desktopId
  const bridge=typeof window==='undefined'?undefined:window.eiagentDesktop?.workspace
  const cache=new WeakMap<Access,Access>()
  let draft=initial.document?.read()
  const original=draft
  const processes=new Set<string>()
  const document:DocumentAccess={
    selection:initial.document?.selection,
    read:()=>draft,
    commit(expected,next){
      if(expected!==draft)throw Error('子任务工作稿已变更')
      draft=next
    },
  }
  function check(){
    signal.throwIfAborted()
    if(root().workspace!==workspace)throw Error('工作空间已切换')
  }
  async function stage(path:string,data:ArrayBuffer,reviewOnly:boolean,authorize:()=>void){
    if(!desktopId||!bridge?.agent)throw Error('当前环境不支持子任务文件副本')
    authorize()
    const output=await bridge.agent(desktopId,'stage',{agent,path,data,reviewOnly}) as Artifact
    state.outputs=[...state.outputs.filter(item=>item.copy!==output.copy),output]
    job.notify()
    authorize()
    return output
  }
  async function runCode(name:ToolName,args:Record<string,unknown>,abort:AbortSignal,authorize:()=>void){
    if(!desktopId||!bridge?.agent)throw Error('请先选择桌面工作区')
    if(name==='write_file'){
      const path=workspaceRelativePath(args.path)
      if(typeof args.text!=='string')throw Error('需要完整文本')
      if(/\.(docx|pdf)$/i.test(path))throw Error('请使用文档工具处理二进制文件')
      const dataNote=state.role==='data'&&/^实验数据\/[^/]+\/README\.md$/.test(path)
      const manuscript=/\.md$/i.test(path)&&!dataNote
      if(manuscript&&path.startsWith('交付文档/'))throw Error('交付稿请用 write_document 进入正式审阅')
      const output=await stage(path,new TextEncoder().encode(args.text).buffer,manuscript,authorize)
      return {path:output.copy,target:path,status:manuscript?'中间稿，未交付':'待用户保留'}
    }
    if(name!=='run_program'&&!processes.has(String(args.id)))throw Error('程序不属于本子任务')
    authorize()
    const result=await bridge.code(desktopId,name,args,agent) as {id:string,running:boolean}
    if(result.running){
      processes.add(result.id)
      if(abort.aborted||signal.aborted)await cleanup()
    }else processes.delete(result.id)
    authorize()
    return {...result,cwd:'.eiagent/agents/'+state.run+'/'+state.id+'/workspace'}
  }
  // Cancellation and the slot finalizer must observe the same stop result.
  const stopping=new Map<string,Promise<void>>()
  async function stop(id:string){
    if(!bridge||!desktopId)throw Error('桌面工作区不可用')
    let timer:ReturnType<typeof setTimeout>|undefined
    try{
      const result=await Promise.race([
        bridge.code(desktopId,'stop_program',{id},agent),
        new Promise<never>((_,reject)=>{
          timer=setTimeout(()=>reject(Error('停止程序超时：'+id)),stopTimeoutMs)
        }),
      ]) as {id:string,running:boolean}
      if(result?.id!==id||result.running!==false)throw Error('未确认程序退出：'+id)
      processes.delete(id)
    }finally{clearTimeout(timer)}
  }
  async function cleanup(){
    for(const id of processes)if(!stopping.has(id))stopping.set(id,stop(id))
    const results=await Promise.allSettled(stopping.values())
    for(const result of results)if(result.status==='rejected')throw result.reason
  }
  job.cleanup=cleanup
  // Start promptly even during model I/O. The slot finalizer reports any failure.
  signal.addEventListener('abort',()=>{void cleanup().catch(()=>{})},{once:true})
  async function submit(authorize:()=>void){
    const work=draft
    const proposal=work?.proposal
    if(!proposal||!work)throw Error('没有可提交的文档建议')
    const path=work.source?.path??proposal.destination?.path??proposal.after.name
    if(desktopId)await stage(path,await proposal.after.arrayBuffer(),true,authorize)
    if(!path.startsWith('交付文档/')){
      if(!desktopId)throw Error('子任务中间稿需要桌面工作区')
      draft={...work,file:proposal.after,proposal:undefined}
      return '已保存中间稿副本，未进入交付审阅：'+state.outputs.at(-1)?.copy
    }
    const parent=root().document
    if(!parent)throw Error('文档工具不可用')
    if((await latestDocumentWork(work,workspace)).file!==work.file)throw Error('版本冲突，已保留副本')
    authorize()
    const current=parent.read()
    const matches=(item:DocumentDraft)=>work.source
      ?item.source?.path.toLowerCase()===work.source.path.toLowerCase()&&item.source.workspace===work.source.workspace
      :Boolean(work.file&&item.file===work.file)||item.proposal?.destination?.path===path
    const {file,source}=work
    const target={file,source:source?{...source,delivery:true as const}:source,proposal}
    const notice='已生成待审阅建议 · 保留后保存到 '+path
    if(!current){parent.commit(current,target);return notice}
    const prior=[current,...current.other??[]].find(matches)
    if(prior?.proposal||prior&&prior.file!==file&&prior!==original)
      throw Error('同一稿件已有修改，已保留子任务副本')
    if(prior===current)parent.commit(current,{...current,...target})
    else parent.commit(current,{...current,other:[...(current.other??[]).filter(w=>w!==prior),target]})
    return notice
  }
  function access():Access{
    check()
    const current=root()
    const cached=cache.get(current)
    if(cached)return cached
    const child:Access={...current,document:current.document?document:undefined,runCode}
    const {office,stageText}=current
    if(office)child.office={run:(name,args,abort)=>office.run(name,args,abort,state.id)}
    if(stageText)child.stageText=async(file,text,authorize)=>{
      if(/\.md$/i.test(file.name)){
        await stage(file.name,new TextEncoder().encode(text).buffer,true,authorize)
        return
      }
      return stageText(file,text,authorize,state.id)
    }
    cache.set(current,child)
    return child
  }
  return {access,submit,cleanup,complete:()=>processes.size?'子任务程序仍在运行，请先用 process_status 确认完成或停止程序':undefined}
}
