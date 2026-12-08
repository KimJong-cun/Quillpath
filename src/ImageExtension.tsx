import {useEffect, useRef, useState} from 'react'
import type {DesktopImageBridge, ImageConfig, ImageServer} from './imageTools'

export function ImageExtension({bridge, config, save, close}:{
  bridge:DesktopImageBridge
  config:ImageConfig
  save:(config:ImageConfig)=>void
  close:()=>void
}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [skill,setSkill]=useState(config.skill)
  const [transport,setTransport]=useState(config.server?.transport??'http')
  const [url,setUrl]=useState(config.server?.transport==='http'?config.server.url:'')
  const [command,setCommand]=useState(config.server?.transport==='stdio'?config.server.command:'')
  const [args,setArgs]=useState(JSON.stringify(config.server?.transport==='stdio'?config.server.args:[]))
  const [token,setToken]=useState('')
  const [tools,setTools]=useState(config.tool?[config.tool]:[])
  const [tool,setTool]=useState(config.tool??'')
  const [enabled,setEnabled]=useState(config.enabled)
  const [promptField,setPromptField]=useState(config.promptField??'prompt')
  const [outputField,setOutputField]=useState(config.outputField??'')
  const [extra,setExtra]=useState(config.extra??'{}')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(config.loadError?'图片扩展配置无法读取，请重新保存。':'')
  const [notice,setNotice]=useState('')
  useEffect(()=>{dialog.current?.showModal()},[])

  function server():ImageServer | undefined {
    if(transport==='http')return url.trim()?{transport,url}:undefined
    if(!command.trim())return
    let parsed:unknown
    try { parsed=JSON.parse(args) } catch { throw Error('程序参数须为 JSON 字符串数组。') }
    if(!Array.isArray(parsed)||parsed.some(arg=>typeof arg!=='string'))throw Error('程序参数须为 JSON 字符串数组。')
    return {transport,command,args:parsed}
  }
  function resetTools(){
    setTool('')
    setTools([])
    setEnabled(false)
    setNotice('')
  }
  async function run(action:()=>Promise<void>){
    setBusy(true)
    setError('')
    setNotice('')
    try { await action() }
    catch(error){setError(error instanceof Error?error.message:'图片扩展操作失败。')}
    finally {setBusy(false)}
  }
  const canReuseToken=config.hasToken&&config.server?.transport==='http'&&config.server.url===url.trim()
  return <dialog className="providers imageExtension" aria-labelledby="image-extension-title" ref={dialog}
    onCancel={event=>{event.preventDefault();if(!busy)close()}}>
    <div className="settingsHead"><h2 id="image-extension-title">图片扩展</h2>
      <button type="button" disabled={busy} onClick={close}>关闭</button></div>
    <form onSubmit={event=>{
      event.preventDefault()
      void run(async()=>save(await bridge.save({skill,server:server(),tool,enabled,promptField,outputField,extra},token)))
    }}>
      <fieldset disabled={busy}>
        <button type="button" onClick={()=>void run(async()=>{
          const imported=await bridge.importSkill()
          if(imported!==null)setSkill(imported)
        })}>导入 SKILL.md</button>
        <label>Skill 内容<textarea value={skill} maxLength={16384} rows={4} onChange={event=>setSkill(event.target.value)}/></label>
        <label>MCP 连接方式<select value={transport} onChange={event=>{
          setTransport(event.target.value==='stdio'?'stdio':'http')
          resetTools()
        }}><option value="http">Streamable HTTP</option><option value="stdio">本地程序（stdio）</option></select></label>
        {transport==='http'?<>
          <label>MCP 地址<input value={url} placeholder="https://example.com/mcp" onChange={event=>{setUrl(event.target.value);resetTools()}}/></label>
          <label>MCP 令牌<input type="password" autoComplete="off" value={token}
            placeholder={canReuseToken?'沿用已保存令牌':'可选，Bearer 令牌'} onChange={event=>setToken(event.target.value)}/></label>
        </>:<>
          <label>MCP 程序绝对路径<input value={command} onChange={event=>{setCommand(event.target.value);resetTools()}}/></label>
          <label>程序参数（JSON 数组）<input value={args} onChange={event=>{setArgs(event.target.value);resetTools()}}/></label>
          <small>读取工具列表和生成图片时会启动此程序。</small>
        </>}
        <button type="button" onClick={()=>void run(async()=>{
          const endpoint=server()
          if(!endpoint)throw Error('请先填写 MCP 连接配置。')
          const available=await bridge.listTools(endpoint,token)
          setTools(available)
          if(!available.includes(tool)){setTool('');setEnabled(false)}
          setNotice(available.length?'已读取 MCP 工具。':'此服务没有可选工具。')
        })}>读取 MCP 工具</button>
        <label>图片工具<select value={tool} onChange={event=>{setTool(event.target.value);if(!event.target.value)setEnabled(false)}}>
          <option value="">请选择</option>{tools.map(name=><option key={name}>{name}</option>)}</select></label>
        <label>提示词参数名<input value={promptField} onChange={event=>setPromptField(event.target.value)}/></label>
        {transport==='stdio'&&<label>本地输出目录参数名<input value={outputField} placeholder="仅返回文件路径时配置"
          onChange={event=>setOutputField(event.target.value)}/></label>}
        <label>固定参数（JSON 对象）<input value={extra} onChange={event=>setExtra(event.target.value)}/></label>
        <label className="imageExtensionToggle">
          <input type="checkbox" checked={enabled} disabled={!tool} onChange={event=>setEnabled(event.target.checked)}/>启用图片工具
        </label>
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      {notice&&<small role="status">{notice}</small>}
      <footer><button type="submit" disabled={busy}>保存图片扩展</button></footer>
    </form>
  </dialog>
}
