import {useEffect,useId,useRef,useState} from 'react'
import {readReplyStream,type Progress} from './replyStream'
import {definitions,executeTool,isDocumentTool,isWriteTool,labels,type Access,type ToolName} from './toolAccess'

type Options={effort?:string,history?:number}
type Profile={id:string,name:string,base:string,model:string,notes?:string,prompt?:string,models?:string[],contextWindows?:Record<string,number>,options?:Record<string,Options>,encryptedKey?:string}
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
  const url=new URL(value.trim())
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
  const {name,base,model,notes,prompt}=profile
  return {name,base,model,notes,prompt}
}

function parseBackup(text:string) {
  const backup=JSON.parse(text)
  if (backup?.version!==1||!Array.isArray(backup.profiles)) throw Error('无法识别供应商备份格式。')
  return backup.profiles.map((entry:Partial<Profile>,index:number) => {
    if (!entry||typeof entry.name!=='string'||!entry.name.trim()||typeof entry.base!=='string'
      ||typeof entry.model!=='string'||!entry.model.trim()
      ||(entry.notes!==undefined&&typeof entry.notes!=='string')
      ||(entry.prompt!==undefined&&typeof entry.prompt!=='string')) {
      throw Error(`第 ${index+1} 项供应商配置不完整。`)
    }
    return {name:entry.name.trim(),base:baseAddress(entry.base),model:entry.model.trim(),
      notes:entry.notes,prompt:entry.prompt}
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
  const modelId=useId()
  const contextWindow=modelContextWindow(profile)
  const options=profile.options?.[profile.model]||{}
  function update(patch:Options){
    change({...profile,options:{...profile.options,[profile.model]:{...options,...patch}}})
  }
  return <div className="modelControls">
    <div className="modelChoice">
      <div className="modelCaption">
        <label htmlFor={modelId}>模型</label>
        {contextWindow&&<output aria-label="模型上下文窗口" title="模型上下文窗口">{contextWindow}</output>}
      </div>
      <select id={modelId} aria-label="聊天模型" value={profile.model} onChange={e=>change({...profile,model:e.target.value})}>
        {[...new Set([profile.model,...profile.models||[]])].map(id=><option key={id}>{id}</option>)}
      </select>
    </div>
    <label>思考等级<select aria-label="思考等级" value={options.effort||''} onChange={e=>update({effort:e.target.value})}>
      <option value="">模型默认</option>{['none','minimal','low','medium','high','xhigh','max'].map(v=><option key={v}>{v}</option>)}</select></label>
    <label>历史上下文（字符）<input type="number" min="0" step="1" placeholder="不限" value={options.history??''}
      onChange={e=>{const n=e.target.valueAsNumber;if(!e.target.value)update({history:undefined});else if(Number.isSafeInteger(n)&&n>=0)update({history:n})}}/></label>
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

export async function requestReply(profile:Profile,messages:ConversationMessage[],signal:AbortSignal,progress:Progress,access:()=>Access,ask:(name:ToolName,args:Record<string,unknown>,current:Access,signal:AbortSignal)=>Promise<boolean>){
  const key=await providerKey(profile)
  if(!key)throw new Error('请在设置中重新输入此供应商的 API 密钥。')
  const options=profile.options?.[profile.model]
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
  const history:unknown[]=profile.prompt?.trim()?[{role:'system',content:profile.prompt.trim()}]:[]
  for(const message of messages){
    signal.throwIfAborted()
    history.push(await completionMessage(message))
  }
  for(let round=0;round<8;round++){
  const tools=definitions(access())
  const res=await completion(profile.base,key,{
    stream:!tools.length,tools:tools.length?tools:undefined,model:profile.model,reasoning_effort:options?.effort||undefined,messages:history,
  },AbortSignal.any([signal,AbortSignal.timeout(90000)]))
  if(!res.ok)throw new Error('供应商返回 HTTP '+res.status+'，请检查地址、密钥和模型。')
  if(res.headers.get('content-type')?.includes('text/event-stream'))return readReplyStream(res,progress)
  const message=(await res.json()).choices?.[0]?.message
  if(message?.tool_calls?.length){
    if(message.tool_calls.length>16)throw Error('单次工具调用过多')
    history.push(message)
    for(const call of message.tool_calls){
      signal.throwIfAborted()
      const name=call.function.name as ToolName
      let content:string
      try{
        const current=access()
        if(!current.allowed.includes(name))throw Error('工具未授权')
        const args=JSON.parse(call.function.arguments)
        const draft=current.document?.read()
        if(current.mode==='询问我'||(current.mode==='AI 自行决定'&&isWriteTool(name))){
          progress('等待确认 · '+labels[name])
          if(!await ask(name,args,current,signal))throw Error('用户拒绝此次调用')
          signal.throwIfAborted()
          if(current!==access())throw Error('权限或工作区已更改，请重新请求')
          if(isDocumentTool(name)&&draft!==current.document?.read())throw Error('工作稿已更改，请重新请求')
        }
        progress(labels[name])
        content=await executeTool(name,args,current,()=>{
          signal.throwIfAborted()
          if(current!==access())throw Error('工具权限已撤回')
        },signal)
        if((name==='list_files'||name==='read_text')&&access().workspace!==current.workspace)throw Error('工作区已更改，请重新请求')
        if(!isWriteTool(name)&&!access().allowed.includes(name))throw Error('工具权限已撤回')
      }catch(e){content=e instanceof Error?e.message:'工具调用失败'}
      history.push({role:'tool',tool_call_id:call.id,content})
    }
    continue
  }
  const text=message?.content
  if(typeof text!=='string'||!text.trim())throw new Error('供应商返回了无法读取的回复。')
  return text
  }
  throw Error('本轮工具调用已达上限')
}
const blank=():Profile=>({id:'',name:'',base:'',model:''})
export function Providers({config,save,close}:{config:Config,save:(c:Config)=>Promise<void>,close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const backupInput=useRef<HTMLInputElement>(null)
  const [p,setP]=useState(config.profiles.find(x=>x.id===config.active)||blank())
  const [key,setKey]=useState(''),[error,setError]=useState('')
  const [loadingKey,setLoadingKey]=useState(Boolean(p.id)),[saving,setSaving]=useState(false)
  const [loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[saveNotice,setSaveNotice]=useState('')
  async function testConversation() {
    setLoading(true);setError('');setNotice('')
    try {
      if (!key.trim()||!p.model.trim()) throw Error('请填写模型 ID 和 API 密钥。')
      const response=await completion(baseAddress(p.base),key.trim(),{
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
      if(!key.trim())throw Error('请先填写 API 密钥')
      const res=await fetch(baseAddress(p.base)+'/models',{headers:{Authorization:'Bearer '+key.trim()},redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)})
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
    setP(selected);setError('');setNotice('');setSaveNotice('')
  }
  async function commit(buildConfig:()=>Promise<Config>, keepOpen=false){
    setSaving(true);setError('');setSaveNotice('')
    try{
      const next=await buildConfig()
      await save(next)
      if (keepOpen) {
        const saved=next.profiles.find(profile=>profile.id===next.active)
        if (saved) setP(saved)
        setSaveNotice('供应商已保存并启用')
      } else close()
    }catch(e){setError(e instanceof Error?e.message:'保存失败')}
    finally{setSaving(false)}
  }
  function submit(){
    return commit(async ()=>{
      const item={...p,id:p.id||crypto.randomUUID(),name:p.name.trim(),model:p.model.trim(),base:baseAddress(p.base)}
      if(!item.name||!item.model||!key.trim())throw Error('请完整填写供应商、模型与密钥。')
      if(window.eiagentDesktop){
        try{item.encryptedKey=await window.eiagentDesktop.protectProviderKey(key.trim())}
        catch{throw Error('无法通过系统加密保存 API 密钥。')}
      }else sessionStorage.setItem(secret(item.id),key.trim())
      return {active:item.id,profiles:[...config.profiles.filter(x=>x.id!==item.id),item]}
    }, !p.id && Boolean(window.eiagentDesktop))
  }
  return <dialog className="providers" ref={dialog} onCancel={e=>{if(saving)e.preventDefault();else close()}} aria-label="供应商设置"><form onSubmit={e=>{e.preventDefault();if(!saving)void submit()}}>
    <div className="settingsHead"><h2>供应商设置</h2><button type="button" onClick={close} disabled={saving} aria-label="关闭设置">×</button></div>
    <fieldset disabled={loading||loadingKey||saving}><div className="providerGrid"><nav aria-label="已保存的供应商">
      <button type="button" onClick={()=>choose('')}>＋ 添加供应商</button>
      {config.profiles.map(x=><button type="button" key={x.id} aria-pressed={p.id===x.id} onClick={()=>choose(x.id)}>
        <strong>{x.name}</strong>{x.id===config.active&&<small>当前启用</small>}<span>{x.notes||x.model}</span>
      </button>)}
    </nav><section>
    {!p.id&&<div className="presets"><small>从预设填写</small>{[
      {name:'OpenAI',base:'https://api.openai.com/v1'},
      {name:'本机 Ollama',base:'http://localhost:11434/v1'}
    ].map(preset=><button type="button" key={preset.name} onClick={()=>{setP({...p,...preset,model:'',models:[],contextWindows:undefined,options:{}});setNotice('');setKey(preset.name==='本机 Ollama'?'ollama':'')}}>{preset.name}</button>)}</div>}
    <label>供应商名称<input required value={p.name} onChange={e=>setP({...p,name:e.target.value})}/></label>
    <label>API 基础地址<input required type="url" placeholder="https://api.openai.com/v1" value={p.base} onChange={e=>{setP({...p,base:e.target.value,models:[],contextWindows:undefined});setKey('');setNotice('')}}/></label>
    {!!p.models?.length&&<label>已加载的模型<select value={p.models.includes(p.model)?p.model:''} onChange={e=>setP({...p,model:e.target.value})}>
      {!p.models.includes(p.model)&&<option value="" disabled>请选择模型</option>}
      {p.models.map(id=><option key={id} value={id}>{id}</option>)}
    </select></label>}
    <label>模型 ID<input required placeholder="可手动输入模型名称" value={p.model} onChange={e=>setP({...p,model:e.target.value})}/></label>
    <label>模型上下文窗口<output aria-label="模型上下文窗口">{modelContextWindow(p)??'未知'}</output></label>
    <label>API 密钥<input required type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)}/></label>
    <button type="button" onClick={loadModels}>获取模型</button>
    <button type="button" onClick={testConversation}>测试对话</button>
    <small role="status">{loading?'正在请求…':notice}</small>
    <label>配置备注<input value={p.notes||''} placeholder="例如：论文写作专用" onChange={e=>setP({...p,notes:e.target.value})}/></label>
    <label>系统提示词<textarea rows={3} value={p.prompt||''} placeholder="设置使用此配置时的回答语言、风格或任务要求" onChange={e=>setP({...p,prompt:e.target.value})}/></label>
    <small>使用 OpenAI 兼容的 Chat Completions 接口。{window.eiagentDesktop?'API 密钥由系统加密保存在本机。':'密钥仅保存在当前标签页会话中。'}</small></section></div>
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
        <button type="button" onClick={exportBackup} disabled={!config.profiles.length} title="导出地址、模型、备注和系统提示词">导出配置</button>
      </>}
      <button type="button" onClick={()=>commit(async ()=>({...config,active:''}))}>使用示例模式</button>
      <button className="new">{saving?'正在保存…':'保存并启用'}</button>
    </footer></fieldset>
  </form></dialog>
}


