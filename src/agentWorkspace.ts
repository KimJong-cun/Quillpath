import type {Job,Artifact} from './subagent'
import {isWriteTool,type Access,type ToolName} from './toolAccess'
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
  const declared=new Map<string,string[]>()
  let programFailure:string|undefined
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
  type Dataset={rows?:unknown[],synthetic?:boolean,quality?:unknown,image?:ArrayBuffer,url?:string,sha256?:string}
  let dataset:Dataset|undefined
  async function runCode(name:ToolName,args:Record<string,unknown>,abort:AbortSignal,authorize:()=>void){
    if(!desktopId||!bridge?.agent)throw Error('请先选择桌面工作区')
    if(name==='public_data'){
      dataset=undefined
      authorize()
      const result=await bridge.agent(desktopId,'public_data',args) as Dataset
      abort.throwIfAborted();check();authorize()
      if(result.image instanceof ArrayBuffer){
        dataset=result
        const {image,...metadata}=result
        return metadata
      }
      if(!Array.isArray(result.rows))return result
      dataset=result
      const preview=result.rows.slice(0,5)
      return {...result,rows:JSON.stringify(preview).length>12000?[]:preview,notice:'最多预览前五行，超长行省略。save_dataset 保存本次返回的全部行。'}
    }
    if(name==='save_dataset'){
      if(!dataset)throw Error('请先用 public_data 获取数据行，目录和搜索结果不能作为实测数据')
      if(typeof args.name!=='string'||!/^[\p{L}\p{N}_-]{1,80}$/u.test(args.name))throw Error('请使用 1 至 80 个文字、数字、下划线或短横线命名')
      if(dataset.image){
        const path='实验数据/原始数据/'+args.name+'.jpg'
        const output=await stage(path,dataset.image,false,authorize)
        return {path:output.copy,target:path,status:'原表图片待保留，未核对数值',url:dataset.url,sha256:dataset.sha256}
      }
      const path='实验数据/'+(dataset.synthetic?'模拟数据/':'原始数据/')+args.name+'.json'
      const output=await stage(path,new TextEncoder().encode(JSON.stringify(dataset,null,2)).buffer,false,authorize)
      return {path:output.copy,target:path,status:'待用户保留',quality:dataset.quality}
    }
    if(name==='write_file'){
      const path=workspaceRelativePath(args.path)
      if(typeof args.text!=='string')throw Error('需要完整文本')
      if(/\.(docx|pdf)$/i.test(path))throw Error('请使用文档工具处理二进制文件')
      const dataNote=state.role==='experiment'&&/^实验数据\/[^/]+\/README\.md$/.test(path)
      const manuscript=/\.md$/i.test(path)&&!dataNote
      if(manuscript&&path.startsWith('交付文档/'))throw Error('交付稿请用 write_document 进入正式审阅')
      const intermediate=manuscript||path.startsWith('临时/')
      const output=await stage(path,new TextEncoder().encode(args.text).buffer,intermediate,authorize)
      return {path:output.copy,target:path,status:intermediate?'中间稿，未交付':output.baseline===null?'任务成功后自动保存':'待用户保留'}
    }
    if(name!=='run_program'&&!processes.has(String(args.id)))throw Error('程序不属于本子任务')
    authorize()
    let outputs:string[]=[]
    if(name==='run_program'){
      const copies=args.input_copies??[]
      if(!Array.isArray(copies)||copies.length>12)throw Error('最多导入12个上游副本')
      for(const copy of copies){
        check();authorize();abort.throwIfAborted()
        if(!root().allowed.includes('read_text'))throw Error('未授权读取副本')
        await bridge.agent(desktopId,'importCopy',{agent,copy})
      }
      check();authorize();abort.throwIfAborted()
      for(const field of ['output_files','new_documents']){
        const paths=args[field]??[]
        if(!Array.isArray(paths)||paths.length>50)throw Error('程序产物需为相对路径数组')
        outputs.push(...paths.map(p=>workspaceRelativePath(p)))
      }
    }
    const result=await bridge.code(desktopId,name,args,agent) as {id:string,running:boolean,exitCode?:number|null}
    if(name==='run_program')declared.set(result.id,outputs)
    if(result.running){
      processes.add(result.id)
      if(abort.aborted||signal.aborted)await cleanup()
    }else{
      processes.delete(result.id)
      const paths=declared.get(result.id)??[]
      declared.delete(result.id)
      if(name!=='stop_program'&&result.exitCode!==undefined)programFailure=result.exitCode===0?undefined:
        `程序执行失败（退出码 ${result.exitCode??'未知'}）。根据程序输出修复并重新运行原任务，不要用无关命令代替验证。`
      if(result.exitCode===0&&name!=='stop_program'&&paths.length){
        programFailure='请检查程序输出，修复后重新运行并声明所有产物。'
        for(const path of new Set(paths)){
          check();authorize();abort.throwIfAborted()
          const out=await bridge.agent(desktopId,'capture',{agent,path}) as Artifact
          check();authorize();abort.throwIfAborted()
          state.outputs=[...state.outputs.filter(o=>o.copy!==out.copy),out]
          job.notify()
        }
        programFailure=undefined
      }
    }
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
    const notice=source?'已生成待审阅建议 · 保留后更新 '+path:'已生成交付稿 · 任务成功后自动保存，同名文件不覆盖：'+path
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
    if(state.role==='reviewer'||job.skill==='design')child.allowed=current.allowed.filter(name=>!isWriteTool(name))
    if(state.role==='experiment'&&desktopId&&bridge?.agent&&current.allowed?.some(name=>name==='browser_search'||name==='provider_search')){
      child.allowed=[...current.allowed,'public_data']
      if(current.allowed.includes('write_file'))child.allowed.push('save_dataset')
    }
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
  return {access,submit,cleanup,complete:(verifyProgram=false)=>processes.size?'子任务程序仍在运行，请先用 process_status 确认完成或停止程序':verifyProgram?programFailure:undefined}
}
