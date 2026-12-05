import {useEffect,useRef,useState} from 'react'
import {readReplyStream,type Progress} from './replyStream'
import {definitions,executeTool,labels,type Access,type ToolName} from './toolAccess'

type Options={effort?:string,history?:number}
type Profile={id:string,name:string,base:string,model:string,notes?:string,prompt?:string,models?:string[],options?:Record<string,Options>}
type Config={profiles:Profile[],active:string}
const empty:Config={profiles:[],active:''}
const store='eiagent.providers.v1'
const secret=(id:string)=>store+'.key.'+id
function baseAddress(value:string){
  const url=new URL(value.trim())
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(!(url.protocol==='https:'||(local&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash)throw Error('请填写 HTTPS 基础地址，本机服务也支持 HTTP。')
  return url.href.replace(/\/+$/,'')
}
export function ModelControls({profile,change}:{profile:Profile,change:(p:Profile)=>void}){
  const options=profile.options?.[profile.model]||{}
  function update(patch:Options){
    change({...profile,options:{...profile.options,[profile.model]:{...options,...patch}}})
  }
  return <div className="modelControls">
    <label>模型<select aria-label="聊天模型" value={profile.model} onChange={e=>change({...profile,model:e.target.value})}>
      {[...new Set([profile.model,...profile.models||[]])].map(id=><option key={id}>{id}</option>)}</select></label>
    <label>思考等级<select value={options.effort||''} onChange={e=>update({effort:e.target.value})}>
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
export async function requestReply(profile:Profile,messages:{role:string,content:string}[],signal:AbortSignal,progress:Progress,access:()=>Access,ask:(name:ToolName,args:Record<string,unknown>,current:Access,signal:AbortSignal)=>Promise<boolean>){
  const key=sessionStorage.getItem(secret(profile.id))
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
  const history:unknown[]=profile.prompt?.trim()?[{role:'system',content:profile.prompt.trim()},...messages]:[...messages]
  for(let round=0;round<8;round++){
  const tools=definitions(access())
  const res=await fetch(profile.base+'/chat/completions',{
    method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(90000)]),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({stream:!tools.length,tools:tools.length?tools:undefined,model:profile.model,reasoning_effort:options?.effort||undefined,messages:history})
  })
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
        if(current.mode==='询问我'||(current.mode==='AI 自行决定'&&name==='write_text')){
          progress('等待确认 · '+labels[name])
          if(!await ask(name,args,current,signal))throw Error('用户拒绝此次调用')
          signal.throwIfAborted()
          if(current!==access())throw Error('权限或工作区已更改，请重新请求')
        }
        progress(labels[name])
        content=await executeTool(name,args,current,()=>{
          signal.throwIfAborted()
          if(current!==access())throw Error('工具权限已撤回')
        })
        if((name==='list_files'||name==='read_text')&&access().workspace!==current.workspace)throw Error('工作区已更改，请重新请求')
        if(name!=='write_text'&&!access().allowed.includes(name))throw Error('工具权限已撤回')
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
export function Providers({config,save,close}:{config:Config,save:(c:Config)=>void,close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [p,setP]=useState(config.profiles.find(x=>x.id===config.active)||blank())
  const [key,setKey]=useState(sessionStorage.getItem(secret(p.id))||''),[error,setError]=useState('')
  const [loading,setLoading]=useState(false),[notice,setNotice]=useState('')
  async function loadModels(){
    setLoading(true);setError('');setNotice('')
    try{
      if(!key.trim())throw Error('请先填写 API 密钥')
      const res=await fetch(baseAddress(p.base)+'/models',{headers:{Authorization:'Bearer '+key.trim()},redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)})
      if(!res.ok)throw Error('模型列表请求失败，HTTP '+res.status)
      const {data}=await res.json()
      if(!Array.isArray(data))throw Error('供应商返回的模型列表格式无法识别')
      const ids=[...new Set<string>(data.map(m=>m?.id).filter(id=>typeof id==='string'&&id.trim()))].sort()
      if(!ids.length)throw Error('模型列表为空，可以手动填写模型 ID')
      setP({...p,models:ids,model:p.model||ids[0]});setNotice('已加载 '+ids.length+' 个模型')
    }catch(e){setError(e instanceof TypeError?'无法获取模型，请检查地址、网络和跨域设置。':e instanceof Error?e.message:'加载失败')}
    finally{setLoading(false)}
  }
  useEffect(()=>{dialog.current?.showModal()},[])
  function choose(id:string){
    const selected=config.profiles.find(x=>x.id===id)||blank()
    setP(selected);setKey(sessionStorage.getItem(secret(id))||'');setError('');setNotice('')
  }
  function commit(next:Config){persistConfig(next);save(next);close()}
  function submit(){
    try{
      const item={...p,id:p.id||crypto.randomUUID(),name:p.name.trim(),model:p.model.trim(),base:baseAddress(p.base)}
      if(!item.name||!item.model||!key.trim())throw Error('请完整填写供应商、模型与密钥。')
      sessionStorage.setItem(secret(item.id),key.trim())
      commit({active:item.id,profiles:[...config.profiles.filter(x=>x.id!==item.id),item]})
    }catch(e){setError(e instanceof Error?e.message:'保存失败')}
  }
  return <dialog className="providers" ref={dialog} onCancel={close} aria-label="供应商设置"><form onSubmit={e=>{e.preventDefault();submit()}}>
    <div className="settingsHead"><h2>供应商设置</h2><button type="button" onClick={close} aria-label="关闭设置">×</button></div>
    <fieldset disabled={loading}><div className="providerGrid"><nav aria-label="已保存的供应商">
      <button type="button" onClick={()=>choose('')}>＋ 添加供应商</button>
      {config.profiles.map(x=><button type="button" key={x.id} aria-pressed={p.id===x.id} onClick={()=>choose(x.id)}>
        <strong>{x.name}</strong>{x.id===config.active&&<small>当前启用</small>}<span>{x.notes||x.model}</span>
      </button>)}
    </nav><section>
    {!p.id&&<div className="presets"><small>从预设填写</small>{[
      {name:'OpenAI',base:'https://api.openai.com/v1'},
      {name:'本机 Ollama',base:'http://localhost:11434/v1'}
    ].map(preset=><button type="button" key={preset.name} onClick={()=>{setP({...p,...preset,model:'',models:[],options:{}});setNotice('');setKey(preset.name==='本机 Ollama'?'ollama':'')}}>{preset.name}</button>)}</div>}
    <label>供应商名称<input required value={p.name} onChange={e=>setP({...p,name:e.target.value})}/></label>
    <label>API 基础地址<input required type="url" placeholder="https://api.openai.com/v1" value={p.base} onChange={e=>{setP({...p,base:e.target.value,models:[]});setKey('');setNotice('')}}/></label>
    {!!p.models?.length&&<label>已加载的模型<select value={p.models.includes(p.model)?p.model:''} onChange={e=>setP({...p,model:e.target.value})}>
      {!p.models.includes(p.model)&&<option value="" disabled>请选择模型</option>}
      {p.models.map(id=><option key={id} value={id}>{id}</option>)}
    </select></label>}
    <label>模型 ID<input required placeholder="可手动输入模型名称" value={p.model} onChange={e=>setP({...p,model:e.target.value})}/></label>
    <label>API 密钥<input required type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)}/></label>
    <button type="button" onClick={loadModels}>{loading?'正在获取…':'获取模型'}</button><small role="status">{notice}</small>
    <label>配置备注<input value={p.notes||''} placeholder="例如：论文写作专用" onChange={e=>setP({...p,notes:e.target.value})}/></label>
    <label>系统提示词<textarea rows={3} value={p.prompt||''} placeholder="设置使用此配置时的回答语言、风格或任务要求" onChange={e=>setP({...p,prompt:e.target.value})}/></label>
    <small>使用 OpenAI 兼容的 Chat Completions 接口。密钥仅保存在当前标签页会话中。</small></section></div>
    {error&&<p role="alert">{error}</p>}
    <footer><button type="button" onClick={()=>commit({...config,active:''})}>使用示例模式</button><button className="new">保存并启用</button></footer></fieldset>
  </form></dialog>
}


