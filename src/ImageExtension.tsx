import {useEffect, useState} from 'react'
import type {DesktopImageBridge, ImageConfig, ImageServer, LocalImageConfig} from './imageTools'

type Props = {
  bridge:DesktopImageBridge
  workspace?:string
  selectedSkill?:{name:string,text:string}
  save:(config:ImageConfig)=>void
}

export function ImageExtensionSettings(props:Props) {
  const {bridge}=props
  const [config,setConfig]=useState<ImageConfig>()
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let active=true
    void bridge.load().then(config=>{if(active)setConfig(config)}).catch(()=>{if(active)setFailed(true)})
    return ()=>{active=false}
  },[bridge])
  return <section className="settingsGeneral imageExtension" aria-labelledby="image-extension-title">
    <h3 id="image-extension-title">图片扩展</h3>
    {config?<ImageExtension {...props} config={config}/>:<p role={failed?'alert':'status'}>
      {failed?'无法读取图片扩展设置。':'正在读取图片扩展设置…'}</p>}
  </section>
}

function ImageExtension({bridge, config, workspace, save, selectedSkill}:Props & {config:ImageConfig}) {
  const [skill,setSkill]=useState(selectedSkill?.text??config.skill)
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
  const [notice,setNotice]=useState(selectedSkill?`已填入「${selectedSkill.name}」，保存后生效。`:'')
  const [catalog,setCatalog]=useState<LocalImageConfig>()
  const [localId,setLocalId]=useState<number>()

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
    setLocalId(undefined)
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
  return <>
      <fieldset disabled={busy}>
        <div className="imageSettingsGroup">
          <div className="imageSettingsRow"><h4>本机配置</h4>
            <button type="button" onClick={()=>void run(async()=>{
              const discovered=await bridge.localConfig(workspace)
              if(localId!==undefined)resetTools()
              setCatalog(discovered)
              if(discovered.warnings.length)setNotice(discovered.warnings.join(' '))
              else if(!discovered.skills.length&&!discovered.servers.length)setNotice('未找到本机 Skill 或受支持的 MCP。')
            })}>读取本机配置</button>
          </div>
          <p className="settingsHint">从 Codex 和 Claude Code 选择已配置的 Skill 或 MCP。</p>
          {catalog&&<div className="imageSettingsColumns">
            <label>本机 Skill<select value="" disabled={!catalog.skills.length} onChange={event=>{
              const id=Number(event.target.value)
              void run(async()=>{setSkill(await bridge.localSkill(id));setNotice('已读取 Skill，可在下方编辑。')})
            }}>
              <option value="" disabled>{catalog.skills.length?'选择 Skill':'未找到 Skill'}</option>
              {catalog.skills.map(entry=><option key={entry.id} value={entry.id}>{entry.source} · {entry.name}</option>)}
            </select></label>
            <label>本机 MCP<select value={localId??''} disabled={!catalog.servers.length} onChange={event=>{
              const selected=catalog.servers.find(entry=>String(entry.id)===event.target.value)
              if(!selected)return
              resetTools()
              setLocalId(selected.id)
              setToken('')
              setTransport(selected.server.transport)
              setUrl(selected.server.transport==='http'?selected.server.url:'')
              if(selected.server.transport==='stdio'){
                setCommand(selected.server.command)
                setArgs(JSON.stringify(selected.server.args))
              }
              setNotice('已填入连接配置，请读取工具列表。')
            }}>
              <option value="" disabled>{catalog.servers.length?'选择 MCP':'未找到可导入的 MCP'}</option>
              {catalog.servers.map(entry=><option key={entry.id} value={entry.id}>{entry.source} · {entry.name}</option>)}
            </select></label>
          </div>}
        </div>
        <div className="imageSettingsGroup">
        <h4>连接与工具</h4>
        <label>MCP 连接方式<select value={transport} onChange={event=>{
          setTransport(event.target.value==='stdio'?'stdio':'http')
          resetTools()
        }}><option value="http">Streamable HTTP</option><option value="stdio">本地程序（stdio）</option></select></label>
        {transport==='http'?<div className="imageSettingsColumns imageHttpFields">
          <label>MCP 地址<input value={url} placeholder="https://example.com/mcp" onChange={event=>{setUrl(event.target.value);resetTools()}}/></label>
          <label>MCP 令牌<input type="password" autoComplete="off" value={token}
            placeholder={canReuseToken?'沿用已保存令牌':'可选，Bearer 令牌'} onChange={event=>setToken(event.target.value)}/></label>
        </div>:<>
          <label>MCP 程序绝对路径<input value={command} onChange={event=>{setCommand(event.target.value);resetTools()}}/></label>
          <label>程序参数（JSON 数组）<input value={args} onChange={event=>{setArgs(event.target.value);resetTools()}}/></label>
          <small>读取工具列表和生成图片时会启动此程序。</small>
        </>}
        <div className="imageToolRow">
        <button type="button" onClick={()=>void run(async()=>{
          const endpoint=server()
          if(!endpoint)throw Error('请先填写 MCP 连接配置。')
          const available=await bridge.listTools(endpoint,token,localId)
          setTools(available)
          if(!available.includes(tool)){setTool('');setEnabled(false)}
          setNotice(available.length?'已读取 MCP 工具。':'此服务没有可选工具。')
        })}>读取 MCP 工具</button>
        <label>图片工具<select value={tool} onChange={event=>{setTool(event.target.value);if(!event.target.value)setEnabled(false)}}>
          <option value="">请选择</option>{tools.map(name=><option key={name}>{name}</option>)}</select></label>
        </div>
        </div>
        <details className="imageSettingsGroup" open={Boolean(selectedSkill)}>
        <summary>Skill 与参数</summary>
        <button type="button" onClick={()=>void run(async()=>{
          const imported=await bridge.importSkill()
          if(imported!==null)setSkill(imported)
        })}>导入 SKILL.md</button>
        <label>Skill 内容<textarea value={skill} maxLength={16384} rows={3} onChange={event=>setSkill(event.target.value)}/></label>
        <small>这段说明会随图片工具提供给聊天模型。</small>
        <label>提示词参数名<input value={promptField} onChange={event=>setPromptField(event.target.value)}/></label>
        {transport==='stdio'&&<label>本地输出目录参数名<input value={outputField} placeholder="仅返回文件路径时配置"
          onChange={event=>setOutputField(event.target.value)}/></label>}
        <label>固定参数（JSON 对象）<input value={extra} onChange={event=>setExtra(event.target.value)}/></label>
        </details>
      </fieldset>
      <footer className="imageSettingsFooter">
        <div className="imageSettingsStatus">
          {error&&<p role="alert">{error}</p>}
          {notice&&<small role="status">{notice}</small>}
        </div>
        <label className="imageExtensionToggle">
          <input type="checkbox" checked={enabled} disabled={!tool||busy} onChange={event=>setEnabled(event.target.checked)}/>启用图片工具
        </label>
        <button type="button" className="new" disabled={busy} onClick={()=>void run(async()=>{
          save(await bridge.save({skill,server:server(),tool,enabled,promptField,outputField,extra,localId},token))
        })}>保存图片扩展</button>
      </footer>
  </>

}
