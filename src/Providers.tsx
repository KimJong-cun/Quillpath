import {useEffect,useRef,useState} from 'react'
import {Box,Plus,Server,X} from 'lucide-react'
import {ProviderSkills,type ProviderSkill} from './ProviderSkills'
import {toolFailureReason,type ToolExecution} from './execution'
import {readReplyStream,type Progress} from './replyStream'
import {definitions,executeTool,isDocumentTool,isWriteTool,labels,type Access,type ToolName} from './toolAccess'

type Options={effort?:string,history?:number}
type Profile={id:string,name:string,base:string,model:string,notes?:string,prompt?:string,skills?:ProviderSkill[],models?:string[],contextWindows?:Record<string,number>,options?:Record<string,Options>,encryptedKey?:string}
export type Config={profiles:Profile[],active:string}
const empty:Config={profiles:[],active:''}
const store='eiagent.providers.v1'
const secret=(id:string)=>store+'.key.'+id
async function providerKey(profile:Profile){
  if(profile.encryptedKey&&window.eiagentDesktop){
    try{return await window.eiagentDesktop.readProviderKey(profile.encryptedKey)}
    catch{throw Error('无法解密此供应商的 API 密钥。请在设置中重新输入。')}
  }
  return sessionStorage.getItem(secret(profile.id))||''
}
function baseAddress(value:string){
  let url:URL
  try{url=new URL(value.trim())}
  catch{throw Error('请填写有效的 API 基础地址。')}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(!(url.protocol==='https:'||(local&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash)throw Error('请填写 HTTPS 基础地址，本机服务也支持 HTTP。')
  return url.href.replace(/\/+$/,'')
}
function completion(base:string,key:string,body:object,signal:AbortSignal){
  return fetch(base+'/chat/completions',{
    method:'POST',redirect:'error',credentials:'omit',signal,
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify(body),
  })
}

function backupProfile(profile:Profile) {
  const {name,base,model,notes,prompt,skills}=profile
  return {name,base,model,notes,prompt,skills}
}

function validSkills(skills:unknown):skills is ProviderSkill[]{
  if(!Array.isArray(skills))return false
  const names=new Set<string>()
  for(const skill of skills){
    if(typeof skill?.name!=='string'||!skill.name.trim()||typeof skill.text!=='string'||!skill.text.trim()||names.has(skill.name))return false
    names.add(skill.name)
  }
  return true
}

function parseBackup(text:string) {
  const backup=JSON.parse(text)
  if (backup?.version!==1||!Array.isArray(backup.profiles)) throw Error('无法识别供应商备份格式。')
  return backup.profiles.map((entry:Partial<Profile>,index:number) => {
    if (!entry||typeof entry.name!=='string'||!entry.name.trim()||typeof entry.base!=='string'
      ||typeof entry.model!=='string'||!entry.model.trim()
      ||(entry.notes!==undefined&&typeof entry.notes!=='string')
      ||(entry.prompt!==undefined&&typeof entry.prompt!=='string')
      ||(entry.skills!==undefined&&!validSkills(entry.skills))) {
      throw Error(`第 ${index+1} 项供应商配置不完整。`)
    }
    return {name:entry.name.trim(),base:baseAddress(entry.base),model:entry.model.trim(),
      notes:entry.notes,prompt:entry.prompt,skills:entry.skills}
  }) as Omit<Profile,'id'>[]
}
function isContextWindow(value:unknown):value is number{
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>0
}

function modelContextWindow(profile:Profile){
  const tokens=profile.contextWindows?.[profile.model]
  return isContextWindow(tokens)?tokens.toLocaleString('zh-CN')+' tokens':undefined
}

export function ModelControls({profile,change}:{profile:Profile,change:(p:Profile)=>void}){
  const contextWindow=modelContextWindow(profile)
  const options=profile.options?.[profile.model]||{}
  function update(patch:Options){
    change({...profile,options:{...profile.options,[profile.model]:{...options,...patch}}})
  }
  return <div className="modelControls">
    <div className="modelChoice">
      <select aria-label="聊天模型" title="聊天模型" value={profile.model} onChange={e=>change({...profile,model:e.target.value})}>
        {!profile.model&&<option value="" disabled>选择模型</option>}
        {[...new Set([profile.model,...profile.models||[]])].filter(Boolean).map(id=><option key={id}>{id}</option>)}
      </select>
      {contextWindow&&<output aria-label="模型上下文窗口" title="模型上下文窗口">{contextWindow}</output>}
    </div>
    <select title="思考等级（留空使用模型默认值）" aria-label="思考等级" value={options.effort||''} onChange={e=>update({effort:e.target.value})}>
      <option value="">思考等级</option>{['none','minimal','low','medium','high','xhigh','max'].map(v=><option key={v}>{v}</option>)}</select>
    <input aria-label="历史上下文（字符）" title="历史上下文（字符），留空表示不限" type="number" min="0" step="1" placeholder="历史上下文（字符）" value={options.history??''}
      onChange={e=>{const n=e.target.valueAsNumber;if(!e.target.value)update({history:undefined});else if(Number.isSafeInteger(n)&&n>=0)update({history:n})}}/>
  </div>
}
export function persistConfig(config:Config){localStorage.setItem(store,JSON.stringify(config))}
export function readConfig():Config{
  try{
    const data=JSON.parse(localStorage.getItem(store)||'null')
    if(Array.isArray(data?.profiles)&&data.profiles.every((p:Profile)=>p&&['id','name','base','model'].every(k=>typeof p[k as keyof Profile]==='string')))return data
  }catch{}
  return empty
}
type ConversationMessage={role:'user'|'assistant',content:string,pastedImages?:File[]}
type ToolCall={id:string,function:{name:string,arguments:string}}
export type ToolCursor={history:unknown[],round:number,calls:ToolCall[],index:number,
  observedSource?:NonNullable<Access['document']>['observedSource']}
type WordApproval={cursor?:ToolCursor,
  approve:(cursor:ToolCursor,args:Record<string,unknown>,current:Access)=>Promise<boolean|undefined>,
  settled:()=>void}

function imageDataUrl(file:File):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result as string)
    reader.onerror=()=>reject(Error('无法读取消息中的图片。'))
    reader.readAsDataURL(file)
  })
}

async function completionMessage({role,content,pastedImages}:ConversationMessage){
  if(role!=='user'||!pastedImages?.length)return {role,content}
  const images=await Promise.all(pastedImages.map(async file=>({
    type:'image_url',image_url:{url:await imageDataUrl(file)},
  })))
  return {role,content:[...(content?[{type:'text',text:content}]:[]),...images]}
}

export async function requestReply(profile:Profile,messages:ConversationMessage[],signal:AbortSignal,progress:Progress,
  access:()=>Access,ask:(name:ToolName,args:Record<string,unknown>,current:Access,signal:AbortSignal)=>Promise<boolean>,
  onTool:(tool:ToolExecution)=>void,wordApproval?:WordApproval){
  const key=await providerKey(profile)
  if(!key)throw new Error('请在设置中重新输入此供应商的 API 密钥。')
  const options=profile.options?.[profile.model]
  const resume=wordApproval?.cursor
  if(options?.history!==undefined){
    let remaining=options.history
    let start=messages.length-1
    while(start>0){
      let turn=start-1
      while(turn>0&&messages[turn].role!=='user')turn--
      const size=messages.slice(turn,start).reduce((sum,m)=>sum+Array.from(m.content).length,0)
      if(size>remaining)break
      remaining-=size
      start=turn
    }
    messages=messages.slice(start)
  }
  const instructions=[profile.prompt,...(profile.skills??[]).map(skill=>skill.text)]
    .map(text=>text?.trim()).filter(Boolean)
  const history:unknown[]=resume?.history??(instructions.length?[{role:'system',content:[...new Set(instructions)].join('\n\n')}]:[])
  for(const message of resume?[]:messages){
    signal.throwIfAborted()
    history.push(await completionMessage(message))
  }
  for(let round=resume?.round??0;round<8;round++){
    const restored=resume?.round===round?resume:undefined
    let calls:ToolCall[]
    if(restored){
      calls=restored.calls
      const document=access().document
      if(document)document.observedSource=restored.observedSource
    }else{
      signal.throwIfAborted()
      progress('等待模型响应')
      const tools=definitions(access())
      const res=await completion(profile.base,key,{
        stream:!tools.length,tools:tools.length?tools:undefined,model:profile.model,reasoning_effort:options?.effort||undefined,messages:history,
      },AbortSignal.any([signal,AbortSignal.timeout(90000)]))
      if(!res.ok)throw new Error('供应商返回 HTTP '+res.status+'，请检查地址、密钥和模型。')
      if(res.headers.get('content-type')?.includes('text/event-stream'))return readReplyStream(res,progress)
      const message=(await res.json()).choices?.[0]?.message
      if(!message?.tool_calls?.length){
        const text=message?.content
        if(typeof text!=='string'||!text.trim())throw new Error('供应商返回了无法读取的回复。')
        return text
      }
      calls=message.tool_calls
      if(calls.length>16)throw Error('单次工具调用过多')
      history.push(message)
    }
    for(let index=restored?.index??0;index<calls.length;index++){
      signal.throwIfAborted()
      const call=calls[index]
      const name=call.function.name as ToolName
      const knownName=Object.hasOwn(labels,name)?name:undefined
      const startedAt=Date.now()
      function record(status:ToolExecution['status'],reason?:string){
        onTool({id:`${round}:${index}`,name:knownName,status,startedAt,reason,
          finishedAt:status==='waiting'||status==='running'?undefined:Date.now()})
      }
      let content:string
      try{
        const current=access()
        if(!current.allowed.includes(name))throw Error('工具未授权')
        const args=JSON.parse(call.function.arguments)
        if(!args||typeof args!=='object'||Array.isArray(args))throw Error('工具参数必须是 JSON 对象')
        const draft=current.document?.read()
        if(restored?.index===index||current.mode==='询问我'||(current.mode==='AI 自行决定'&&isWriteTool(name))){
          record('waiting')
          progress('等待确认 · '+labels[name])
          const durable=name==='write_document'?await wordApproval?.approve({history,calls,index,round,
            observedSource:current.document?.observedSource},args,current):undefined
          const approved=durable??await ask(name,args,current,signal)
          signal.throwIfAborted()
          if(current!==access())throw Error('权限或工作区已更改，请重新请求')
          if(!approved){
            content='用户拒绝此次调用'
            record('rejected',content)
            history.push({role:'tool',tool_call_id:call.id,content})
            continue
          }
          if(isDocumentTool(name)&&draft!==current.document?.read())throw Error('工作稿已更改，请重新请求')
        }
        record('running')
        progress('执行中 · '+labels[name])
        content=await executeTool(name,args,current,()=>{
          signal.throwIfAborted()
          if(current!==access())throw Error('工具权限已撤回')
        },signal)
        if((name==='list_files'||name==='read_text')&&access().workspace!==current.workspace)throw Error('工作区已更改，请重新请求')
        if(!isWriteTool(name)&&!access().allowed.includes(name))throw Error('工具权限已撤回')
        record('succeeded')
      }catch(e){
        if(signal.aborted){
          record('interrupted','已停止生成')
          throw e
        }
        record('failed',toolFailureReason(e))
        content=e instanceof Error?e.message:'工具调用失败'
      }
      finally{if(name==='write_document')wordApproval?.settled()}
      history.push({role:'tool',tool_call_id:call.id,content})
    }
  }
  throw Error('本轮工具调用已达上限')
}
const blank=():Profile=>({id:'',name:'',base:'',model:''})
export function Providers({config,save,close}:{config:Config,save:(c:Config)=>Promise<void>,close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const backupInput=useRef<HTMLInputElement>(null)
  const [p,setP]=useState(config.profiles.find(x=>x.id===config.active)||blank())
  const [key,setKey]=useState(''),[error,setError]=useState('')
  const [importedKey,setImportedKey]=useState<string>()
  const [page,setPage]=useState<'provider'|'skills'>('provider')
  const codex=window.eiagentDesktop?.codex
  const [loadingKey,setLoadingKey]=useState(Boolean(p.id)),[saving,setSaving]=useState(false)
  const [loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[saveNotice,setSaveNotice]=useState('')
  async function codexAction(action:()=>Promise<void>){
    setLoading(true);setError('');setNotice('')
    try{await action()}
    catch(cause){setError(cause instanceof Error?cause.message:'读取本机 Codex 配置失败。')}
    finally{setLoading(false)}
  }
  async function formKey(){
    return key.trim()||(importedKey?providerKey({...p,encryptedKey:importedKey}):'')
  }
  async function testConversation() {
    setLoading(true);setError('');setNotice('')
    try {
      const credential=await formKey()
      if (!credential||!p.model.trim()) throw Error('请填写模型 ID 和 API 密钥。')
      const response=await completion(baseAddress(p.base),credential,{
        model:p.model.trim(),stream:false,messages:[{role:'user',content:'请只回复 OK。'}],
      },AbortSignal.timeout(20000))
      if (!response.ok) {
        const details:Record<number,string>={400:'请检查模型是否支持对话接口。',401:'请检查 API 密钥。',403:'请检查密钥权限。',404:'请检查 API 基础地址和模型 ID。',429:'请检查调用额度或稍后再试。'}
        throw Error('测试失败，HTTP '+response.status+'。'+(details[response.status]??''))
      }
      const reply=response.headers.get('content-type')?.includes('text/event-stream')
        ? await readReplyStream(response,()=>{})
        : (await response.json()).choices?.[0]?.message?.content
      if (typeof reply!=='string'||!reply.trim()) throw Error('供应商未返回可读的对话回复。')
      setNotice('测试成功，模型已返回回复。')
    } catch (cause) {
      setError(cause instanceof DOMException&&cause.name==='TimeoutError'?'测试超时，请检查网络或稍后再试。'
        : cause instanceof TypeError?'无法连接，请检查 API 基础地址和网络。'
        : cause instanceof SyntaxError?'供应商返回了无法读取的对话回复。'
        : cause instanceof Error?cause.message:'测试失败。')
    } finally {setLoading(false)}
  }
  function exportBackup() {
    const blob=new Blob([JSON.stringify({version:1,profiles:config.profiles.map(backupProfile)},null,2)],{type:'application/json'})
    const url=URL.createObjectURL(blob)
    const link=document.createElement('a')
    link.href=url
    link.download='eiagent-providers.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  async function importBackup(file:File) {
    setSaving(true);setError('');setNotice('');setSaveNotice('')
    try {
      if (file.size>1024*1024) throw Error('备份文件不能超过 1 MiB。')
      const incoming=parseBackup(await file.text())
      const profiles=[...config.profiles]
      let added=0
      for (const profile of incoming) {
        if (profiles.some(item=>item.name===profile.name&&item.base===profile.base&&item.model===profile.model)) continue
        profiles.push({...profile,id:crypto.randomUUID()})
        added++
      }
      if (added) await save({...config,profiles})
      setSaveNotice(`已导入 ${added} 项，跳过 ${incoming.length-added} 项重复配置。`)
    } catch (cause) {
      setError(cause instanceof SyntaxError?'备份文件不是有效的 JSON。':cause instanceof Error?cause.message:'导入失败。')
    } finally {setSaving(false)}
  }
  async function loadModels(){
    setLoading(true);setError('');setNotice('')
    try{
      const credential=await formKey()
      if(!credential)throw Error('请先填写 API 密钥')
      const res=await fetch(baseAddress(p.base)+'/models',{headers:{Authorization:'Bearer '+credential},redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)})
      if(!res.ok)throw Error('模型列表请求失败，HTTP '+res.status)
      const {data}=await res.json()
      if(!Array.isArray(data))throw Error('供应商返回的模型列表格式无法识别')
      const models=new Set<string>()
      const contextWindows=new Map<string,number>()
      for(const model of data){
        const id=model?.id
        if(typeof id!=='string'||!id.trim())continue
        models.add(id)
        if(isContextWindow(model.context_length))contextWindows.set(id,model.context_length)
      }
      const ids=[...models].sort()
      if(!ids.length)throw Error('模型列表为空，可以手动填写模型 ID')
      setP({...p,models:ids,contextWindows:Object.fromEntries(contextWindows),model:p.model||ids[0]})
      setNotice('已加载 '+ids.length+' 个模型')
    }catch(e){setError(e instanceof TypeError?'无法获取模型，请检查地址、网络和跨域设置。':e instanceof Error?e.message:'加载失败')}
    finally{setLoading(false)}
  }
  useEffect(()=>{dialog.current?.showModal()},[])
  useEffect(()=>{
    if(!p.id)return
    let active=true
    void providerKey(p).then(
      value=>{if(active)setKey(value)},
      e=>{if(active)setError(e.message)},
    ).finally(()=>{if(active)setLoadingKey(false)})
    return ()=>{active=false}
  },[p.id,p.encryptedKey])
  function choose(id:string){
    const selected=config.profiles.find(x=>x.id===id)||blank()
    if(selected.id!==p.id||!selected.id){setKey('');setLoadingKey(Boolean(selected.id))}
    setP(selected);setImportedKey(undefined);setError('');setNotice('');setSaveNotice('')
  }
  async function commit(buildConfig:()=>Promise<Config>, keepOpen=false){
    setSaving(true);setError('');setSaveNotice('')
    try{
      const next=await buildConfig()
      await save(next)
      if (keepOpen) {
        const saved=next.profiles.find(profile=>profile.id===next.active)
        if (saved) setP(saved)
        setImportedKey(undefined)
        setSaveNotice('供应商已保存并启用')
      } else close()
    }catch(e){setError(e instanceof Error?e.message:'保存失败')}
    finally{setSaving(false)}
  }
  function submit(){
    return commit(async ()=>{
      if(!p.name.trim()||!p.base.trim()||!p.model.trim()||(!key.trim()&&!importedKey))throw Error('请在「模型供应商」中填写名称、API 地址、模型与密钥。')
      const item={...p,id:p.id||crypto.randomUUID(),name:p.name.trim(),model:p.model.trim(),base:baseAddress(p.base)}
      if(window.eiagentDesktop){
        try{item.encryptedKey=importedKey??await window.eiagentDesktop.protectProviderKey(key.trim())}
        catch{throw Error('无法通过系统加密保存 API 密钥。')}
      }else sessionStorage.setItem(secret(item.id),key.trim())
      return {active:item.id,profiles:[...config.profiles.filter(x=>x.id!==item.id),item]}
    }, !p.id && Boolean(window.eiagentDesktop))
  }
  return <dialog className="providers providerSettings" ref={dialog} onCancel={e=>{if(saving)e.preventDefault();else close()}} aria-label="供应商设置"><form noValidate={page==='skills'} onSubmit={e=>{e.preventDefault();if(!loading&&!loadingKey&&!saving)void submit()}}>
    <div className="settingsHead"><h2>设置</h2><button type="button" onClick={close} disabled={saving} aria-label="关闭设置"><X/></button></div>
    <fieldset disabled={loading||loadingKey||saving}><div className="providerGrid">
      <div className="settingsSidebar">
        <nav className="settingsSections" aria-label="设置栏目">
          <button type="button" aria-current={page==='provider'?'page':undefined} onClick={()=>setPage('provider')}><Server/>模型供应商</button>
          {codex&&<button type="button" aria-current={page==='skills'?'page':undefined} onClick={()=>setPage('skills')}><Box/>Skills</button>}
        </nav>
        <nav className="providerProfiles" aria-label="已保存的供应商">
          <button type="button" onClick={()=>{choose('');setPage('provider')}}><Plus/>添加供应商</button>
          {config.profiles.map(x=><button type="button" key={x.id} aria-pressed={p.id===x.id} onClick={()=>{if(p.id!==x.id)choose(x.id)}}>
            <strong>{x.name}</strong>
            <span>{[x.id===config.active?'当前启用':'',x.notes||x.model].filter(Boolean).join(' · ')}</span>
          </button>)}
        </nav>
      </div>
      <section className="providerForm" hidden={page!=='provider'} aria-labelledby="provider-form-title">
        <h3 id="provider-form-title">模型供应商</h3>
        {!p.id&&<div className="presets"><small>从预设填写</small>{[
          {name:'OpenAI',base:'https://api.openai.com/v1'},
          {name:'本机 Ollama',base:'http://localhost:11434/v1'}
        ].map(preset=><button type="button" key={preset.name} onClick={()=>{setP({...p,...preset,model:'',models:[],contextWindows:undefined,options:{}});setNotice('');setImportedKey(undefined);setKey(preset.name==='本机 Ollama'?'ollama':'')}}>{preset.name}</button>)}</div>}
        {codex&&<button type="button" onClick={()=>void codexAction(async ()=>{
          const {name,base,model,encryptedKey,responses}=await codex.provider()
          setP({...blank(),name,base,model})
          setKey('');setImportedKey(encryptedKey);setSaveNotice('')
          setNotice((encryptedKey?'已识别本机 API 密钥。':'未找到可复用的 API 密钥，请手动填写。')+
            (responses?' 请用「测试对话」确认供应商也支持 EIagent 的 Chat Completions 接口。':''))
        })}>导入本机 Codex 供应商</button>}
        <label>供应商名称<input required value={p.name} onChange={e=>setP({...p,name:e.target.value})}/></label>
        <label>API 基础地址<input required type="url" placeholder="https://api.openai.com/v1" value={p.base} onChange={e=>{setP({...p,base:e.target.value,models:[],contextWindows:undefined});setKey('');setImportedKey(undefined);setNotice('')}}/></label>
        {!!p.models?.length&&<label>已加载的模型<select value={p.models.includes(p.model)?p.model:''} onChange={e=>setP({...p,model:e.target.value})}>
          {!p.models.includes(p.model)&&<option value="" disabled>请选择模型</option>}
          {p.models.map(id=><option key={id} value={id}>{id}</option>)}
        </select></label>}
        <label>模型 ID<input required placeholder="可手动输入模型名称" value={p.model} onChange={e=>setP({...p,model:e.target.value})}/></label>
        <label>模型上下文窗口<output aria-label="模型上下文窗口">{modelContextWindow(p)??'未知'}</output></label>
        <label>API 密钥<input required={!importedKey} type="password" autoComplete="off" placeholder={importedKey?'已识别本机 API 密钥':undefined} value={key} onChange={e=>{setKey(e.target.value);setImportedKey(undefined)}}/></label>
        <button type="button" onClick={loadModels}>获取模型</button>
        <button type="button" onClick={testConversation}>测试对话</button>
        <small role="status">{loading?'正在请求…':notice}</small>
        <label>配置备注<input value={p.notes||''} placeholder="例如：论文写作专用" onChange={e=>setP({...p,notes:e.target.value})}/></label>
        <label>系统提示词<textarea rows={3} value={p.prompt||''} placeholder="设置使用此配置时的回答语言、风格或任务要求" onChange={e=>setP({...p,prompt:e.target.value})}/></label>
        <small>使用 OpenAI 兼容的 Chat Completions 接口。{window.eiagentDesktop?'API 密钥由系统加密保存在本机。':'密钥仅保存在当前标签页会话中。'}</small>
      </section>
      {codex&&page==='skills'&&<ProviderSkills bridge={codex} key={p.id} provider={p.name} enabled={p.skills??[]} onChange={skills=>{setP(profile=>({...profile,skills}));setSaveNotice('')}}/>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {saveNotice&&<div className="providerSaved" role="status">{saveNotice}</div>}
    <footer>
      {window.eiagentDesktop&&<>
        <input ref={backupInput} type="file" accept=".json,application/json" hidden onChange={event=>{
          const file=event.currentTarget.files?.[0]
          event.currentTarget.value=''
          if (file) void importBackup(file)
        }}/>
        <button type="button" onClick={()=>backupInput.current?.click()}>导入配置</button>
        <button type="button" onClick={exportBackup} disabled={!config.profiles.length}>导出配置</button>
      </>}
      <button type="button" onClick={()=>commit(async ()=>({...config,active:''}))}>使用示例模式</button>
      <button className="new">{saving?'正在保存…':'保存并启用'}</button>
    </footer></fieldset>
  </form></dialog>
}


