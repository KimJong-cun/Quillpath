import {useEffect,useRef,useState} from 'react'
import {ChevronRight,FileText,RefreshCw,Search} from 'lucide-react'

export type ProviderSkill = {name:string,text:string}
type CatalogSkill = {id:number,name:string}
type SkillBridge = Pick<NonNullable<Window['eiagentDesktop']>['codex'],'skills'|'skill'>

export function ProviderSkills({bridge,provider,enabled,onChange,onUseForImages}:{
  bridge:SkillBridge
  provider:string
  enabled:ProviderSkill[]
  onChange:(skills:ProviderSkill[])=>void
  onUseForImages?:(skill:ProviderSkill)=>Promise<void>
}){
  const [catalog,setCatalog]=useState<CatalogSkill[]>([])
  const [query,setQuery]=useState('')
  const [scanning,setScanning]=useState(true)
  const [scanError,setScanError]=useState('')
  const [imageError,setImageError]=useState('')
  const [applyingImage,setApplyingImage]=useState(false)
  const [preview,setPreview]=useState<{name:string,text?:string,error?:string}>()
  const previewRequest=useRef(0)
  async function scan(){
    ++previewRequest.current
    setPreview(undefined)
    setScanning(true)
    setScanError('')
    try{setCatalog(await bridge.skills())}
    catch{setCatalog([]);setScanError('无法扫描本机 Skill。请检查本机目录后重试。')}
    finally{setScanning(false)}
  }
  useEffect(()=>{void scan()},[bridge])

  const saved=new Map(enabled.map(skill=>[skill.name,skill.text]))
  const local=new Map(catalog.map(skill=>[skill.name,skill.id]))
  const names=[...new Set([...local.keys(),...saved.keys()])].sort((a,b)=>a.localeCompare(b))
  const matching=names.filter(name=>name.toLowerCase().includes(query.trim().toLowerCase()))
  const selected=preview?.name
  const active=selected!==undefined&&saved.has(selected)
  const visiblePreview=preview?.name.toLowerCase().includes(query.trim().toLowerCase())

  async function open(name:string){
    setImageError('')
    const request=++previewRequest.current
    const text=saved.get(name)
    setPreview({name,text})
    if(text!==undefined)return
    const id=local.get(name)
    if(id===undefined)return
    try{
      const contents=(await bridge.skill(id)).trim()
      if(request===previewRequest.current){
        setPreview(contents?{name,text:contents}:{name,error:'这个 SKILL.md 没有可用内容。'})
      }
    }catch{
      if(request===previewRequest.current)setPreview({name,error:'无法读取 SKILL.md。请重新扫描后再试。'})
    }
  }

  async function useForImages(skill:ProviderSkill){
    setApplyingImage(true)
    setImageError('')
    try{await onUseForImages?.(skill)}
    catch(error){setImageError(error instanceof Error?error.message:'无法将此 Skill 用于图片扩展。')}
    finally{setApplyingImage(false)}
  }

  return <section className="providerSkills" aria-labelledby="provider-skills-title">
    <h3 id="provider-skills-title">Skills</h3>
    <p className="settingsHint">当前配置为「{provider.trim()||'新供应商'}」。保存后，只发送已启用 Skill 的名称与简介。模型按需读取正文及关联文本，读取脚本不会执行它。</p>
    <div className="skillToolbar">
      <div className="skillSearch"><Search aria-hidden="true"/><input type="search" aria-label="搜索 Skill" placeholder="搜索本机 Skill" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault()}}/></div>
      <button type="button" disabled={scanning} onClick={()=>void scan()}><RefreshCw aria-hidden="true"/>重新扫描</button>
    </div>
    <div className="skillBrowser">
      <div className="skillCatalog">
        {scanning&&<p role="status">正在扫描本机 Skill…</p>}
        {scanError&&<p role="alert">{scanError}</p>}
        {matching.length>0&&<ul aria-label="本机 Skill">
          {matching.map(name=><li key={name}>
            <button type="button" disabled={scanning} aria-pressed={selected===name} onClick={()=>void open(name)}>
              <FileText aria-hidden="true"/><span>{name}</span>
              {saved.has(name)&&<small>已启用</small>}<ChevronRight aria-hidden="true"/>
            </button>
          </li>)}
        </ul>}
        {!scanning&&!scanError&&!matching.length&&<p role="status">{names.length?'没有匹配的 Skill。':'没有找到 Skill。安装本机 Codex Skill 后可重新扫描。'}</p>}
      </div>
      <div className="skillDetail">
        {preview&&visiblePreview?<>
          <header>
            <div><h4>{preview.name}</h4><small>{local.has(preview.name)?'SKILL.md':'本机文件已移除'}</small></div>
            <label className="skillToggle">
              <input type="checkbox" checked={active} disabled={!preview.text} aria-label={'在此供应商中启用 '+preview.name} onChange={event=>{
                if(event.target.checked&&preview.text)onChange([...enabled,{name:preview.name,text:preview.text}])
                else onChange(enabled.filter(skill=>skill.name!==preview.name))
              }}/><span>启用</span>
            </label>
          </header>
          {onUseForImages&&preview.text&&<button type="button" disabled={applyingImage}
            onClick={()=>void useForImages({name:preview.name,text:preview.text!})}>用于图片扩展</button>}
          {imageError&&<p role="alert">{imageError}</p>}
          {preview.error?<p role="alert">{preview.error}</p>
            :preview.text?<pre tabIndex={0} aria-label="SKILL.md 预览">{preview.text}</pre>
            :<p role="status">正在读取 SKILL.md…</p>}
        </>:<p className="settingsHint">选择一个 Skill 查看内容。</p>}
      </div>
    </div>
  </section>
}
