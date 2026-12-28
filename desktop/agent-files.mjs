import {createHash,randomUUID} from 'node:crypto'
import {link,lstat,readFile,rename,rm,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {ensureWorkspaceDirectory,validWorkspaceName,checkNewOutputPaths} from './workspace-paths.mjs'

const digest=data=>createHash('sha256').update(data).digest('hex')
const maxBytes=32*1024*1024
function partsOf(name){
  const parts=typeof name==='string'?name.split('/'):[]
  if(!parts.length||!parts.every(validWorkspaceName)||/^\.(eiagent|agent|git)$/i.test(parts[0]))
    throw Error('请使用有效的工作区相对路径')
  return parts
}

async function revision(root,parts){
  let current=root
  try{
    for(const part of parts){
      current=path.join(current,part)
      const entry=await lstat(current)
      if(entry.isSymbolicLink())throw Error('不能使用链接路径')
      if(current===path.join(root,...parts)&&(!entry.isFile()||entry.size>maxBytes))
        throw Error('仅支持不超过 32 MiB 的普通文件')
    }
    return digest(await readFile(current))
  }catch(error){
    if(error.code==='ENOENT')return null
    throw error
  }
}

async function replace(directory,name,bytes,verify,exclusive=false){
  const temp=path.join(directory,randomUUID()+'.tmp')
  const target=path.join(directory,name)
  try{
    await writeFile(temp,bytes,{flag:'wx',flush:true})
    await verify()
    if(exclusive)await link(temp,target)
    else await rename(temp,target)
  }finally{await rm(temp,{force:true})}
}

export function agentFiles(){
  const pending=new Map()
  const busy=new Set()
  // Only successful writes issue a session receipt. Never accept a renderer-supplied undo path.
  const history=new Map()
  async function prepare(root,name,before,bytes,ticket,check){
    if(ticket===undefined)return ()=>{}
    if(typeof ticket!=='string'||!/^[a-f0-9-]{36}$/i.test(ticket)||history.has(ticket))throw Error('无效版本编号')
    const parts=partsOf(name)
    const dir=await ensureWorkspaceDirectory(root,['.eiagent','history',ticket])
    if(await revision(root,parts)!==before)throw Error('版本冲突，请重新比较或另存为')
    if(before!==null){
      const original=await readFile(path.join(root,...parts))
      if(digest(original)!==before)throw Error('版本冲突，请重新比较')
      await writeFile(path.join(dir,'before'),original,{flag:'wx'})
    }
    await writeFile(path.join(dir,'after'),bytes,{flag:'wx'})
    const record={name,before,after:digest(bytes)}
    await writeFile(path.join(dir,'version.json'),JSON.stringify(record),{flag:'wx'})
    check()
    return ()=>history.set(ticket,{...record,root,undone:false})
  }
  async function toggle(root,{ticket,undo},check=()=>{}){
    const record=history.get(ticket)
    if(!record||record.root!==root||typeof undo!=='boolean'||record.undone===undo)throw Error('版本已失效')
    const parts=partsOf(record.name),target=path.join(root,...parts),key=target.toLowerCase()
    if(busy.has(key))throw Error('文件正在保存')
    busy.add(key)
    try{
      const expected=undo?record.after:record.before,next=undo?record.before:record.after
      const verify=async()=>{
        if(await revision(root,parts)!==expected)throw Error('版本冲突，文件已被修改，未覆盖')
        check()
      }
      const backup=['.eiagent','history',ticket,undo&&next!==null?'before':'after']
      if(await revision(root,backup)!==(next??expected))throw Error('历史快照已变化')
      if(next===null){
        await verify()
        await rename(target,path.join(root,'.eiagent','history',ticket,randomUUID()+'.removed'))
      }else{
        const data=await readFile(path.join(root,...backup))
        if(digest(data)!==next)throw Error('历史快照已变化')
        const dir=await ensureWorkspaceDirectory(root,parts.slice(0,-1))
        await replace(dir,parts.at(-1),data,verify,expected===null)
      }
      record.undone=undo
    }finally{busy.delete(key)}
  }
  async function directory(root,{run,id,task}){
    if(![run,id].every(v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v)))throw Error('无效子任务')
    const folder=await ensureWorkspaceDirectory(root,['.eiagent','agents',run,id])
    await writeFile(path.join(folder,'task.json'),JSON.stringify({run,id,task}),{flag:'wx'})
      .catch(e=>{if(e.code!=='EEXIST')throw e})
    return ensureWorkspaceDirectory(folder,['workspace'])
  }
  async function stage(root,agent,name,bytes,check=()=>{},reviewOnly=false){
    const parts=partsOf(name)
    if(bytes.byteLength>maxBytes)throw Error('副本超过 32 MiB')
    const dir=await directory(root,agent)
    const copy=path.relative(root,path.join(dir,...parts)).split(path.sep).join('/')
    const key=path.join(root,copy).toLowerCase()
    const prior=pending.get(key)
    const baseline=prior?prior.baseline:await revision(root,parts)
    const dest=await ensureWorkspaceDirectory(dir,parts.slice(0,-1))
    const artifact={path:name,copy,baseline,hash:digest(bytes),reviewOnly}
    // 程序会复用 workspace；保留操作只提交送审时的字节。
    if(!reviewOnly){
      const snapshot=await ensureWorkspaceDirectory(path.dirname(dir),['review',...parts.slice(0,-1)])
      await replace(snapshot,parts.at(-1),bytes,check)
    }
    await replace(dest,parts.at(-1),bytes,check)
    pending.set(key,artifact)
    await replace(path.dirname(dir),'outputs.json',JSON.stringify([...pending.entries()]
      .filter(([k])=>k.startsWith(dir.toLowerCase()+path.sep)).map(([,v])=>v)),check)
    return artifact
  }
  async function compare(root,entry){
    const item=pending.get(path.join(root,entry.copy).toLowerCase())
    if(!item||item.hash!==entry.hash||item.reviewOnly)throw Error('副本已失效')
    const parts=partsOf(item.path)
    const snapshot=[...item.copy.split('/').slice(0,4),'review',...parts]
    async function preview(pathParts,hash){
      if(hash===null)return '文件不存在'
      const bytes=await readFile(path.join(root,...pathParts))
      if(digest(bytes)!==hash)throw Error('文件已变化，请重新比较')
      if(bytes.includes(0))return '二进制文件 · '+bytes.length+' 字节 · '+hash.slice(0,12)
      return bytes.subarray(0,8192).toString('utf8')+(bytes.length>8192?'…（仅显示前 8 KiB）':'')
    }
    const current=await revision(root,parts)
    if(await revision(root,snapshot)!==item.hash)throw Error('送审快照已变化')
    return (current===item.baseline?'':'磁盘版本已变化，请另存为副本或重新生成。\n')+'当前文件\n'+await preview(parts,current)+'\n\n送审版本\n'+await preview(snapshot,item.hash)
  }
  async function merge(root,entry,check=()=>{}){
    const key=path.join(root,entry.copy).toLowerCase()
    const item=pending.get(key)
    if(!item||item.hash!==entry.hash||item.reviewOnly||item.path!==entry.path)throw Error('副本已失效，请重新检查')
    const name=entry.saveAs===true?item.path.replace(/(\.[^./]+)?$/,(_,ext)=>'（副本-'+randomUUID().slice(0,8)+'）'+(ext??'')):item.path
    const before=entry.saveAs===true?null:item.baseline
    const parts=partsOf(name)
    const target=path.join(root,...parts).toLowerCase()
    if(busy.has(target))throw Error('合并冲突，目标正在写入')
    busy.add(target)
    try{
      await checkNewOutputPaths(root,[name],['代码','交付文档','实验数据'])
      const snapshot=[...item.copy.split('/').slice(0,4),'review',...partsOf(item.path)]
      if(await revision(root,snapshot)!==item.hash)throw Error('送审快照已更改或丢失，请撤销后重新生成')
      const bytes=await readFile(path.join(root,...snapshot))
      if(digest(bytes)!==item.hash)throw Error('副本冲突')
      const commit=await prepare(root,name,before,bytes,entry.ticket,check)
      const directory=await ensureWorkspaceDirectory(root,parts.slice(0,-1))
      await replace(directory,parts.at(-1),bytes,async()=>{
        if(await revision(root,parts)!==before||pending.get(key)!==item)throw Error('版本冲突，已保留子任务副本')
        check()
      },before===null)
      commit()
      pending.delete(key)
      return name
    }finally{busy.delete(target)}
  }
  async function inspect(root,copy){
    const parts=typeof copy==='string'?copy.split('/'):[]
    if(parts.length<6||parts[0]!=='.eiagent'||parts[1]!=='agents'||parts[4]!=='workspace'||
      !parts.every(validWorkspaceName)||!parts.slice(2,4).every(id=>/^[a-f0-9-]{36}$/i.test(id)))
      throw Error('请选择子任务生成的副本')
    const name=parts.slice(5).join('/')
    const source=partsOf(name)
    const manifest=[...parts.slice(0,4),'outputs.json']
    if(!await revision(root,manifest))throw Error('缺少副本清单')
    const items=JSON.parse(await readFile(path.join(root,...manifest),'utf8'))
    const entry=items.find(item=>item.copy===copy&&item.path===name)
    if(!entry||entry.hash!==await revision(root,parts)||entry.baseline!==await revision(root,source))
      throw Error('版本冲突，原稿或副本已更改，请重新核对')
    return entry
  }
  // Programs run inside the child directory, not in the user's project root.
  async function capture(root,agent,name,check=()=>{}){
    const parts=partsOf(name),dir=await directory(root,agent)
    const hash=await revision(dir,parts)
    if(!hash)throw Error('程序未生成声明的文件：'+name)
    const data=await readFile(path.join(dir,...parts))
    if(!data.length||digest(data)!==hash)throw Error('程序输出为空或仍在写入：'+name)
    check()
    return stage(root,agent,name,data,check,name.startsWith('临时/')||/\.(docx|md)$/i.test(name)||(/\.pdf$/i.test(name)&&!name.startsWith('交付文档/')))
  }
  async function importCopy(root,agent,copy,check=()=>{}){
    const item=await inspect(root,copy)
    if(!/\.(csv|tsv|json|xlsx|png|jpe?g|webp|docx|md|txt)$/i.test(copy)||/占位数据|模拟数据/.test(item.path))throw Error('仅允许已核验的正式数据、图表与文稿副本')
    const bytes=await readFile(path.join(root,copy))
    if(digest(bytes)!==item.hash)throw Error('上游数据已变化')
    const dir=await directory(root,agent),name=path.basename(copy)
    const prior=await revision(dir,['inputs',name])
    if(prior&&prior!==item.hash)throw Error('同名输入内容不同，请单独处理：'+name)
    if(!prior)await replace(await ensureWorkspaceDirectory(dir,['inputs']),name,bytes,check,true)
    check()
    return {path:'inputs/'+name,hash:item.hash}
  }
  return {stage,merge,compare,prepare,toggle,inspect,directory,capture,importCopy}
}
