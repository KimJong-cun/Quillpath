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
    await replace(dest,parts.at(-1),bytes,check)
    pending.set(key,artifact)
    await replace(path.dirname(dir),'outputs.json',JSON.stringify([...pending.entries()]
      .filter(([k])=>k.startsWith(dir.toLowerCase()+path.sep)).map(([,v])=>v)),check)
    return artifact
  }
  async function merge(root,entry,check=()=>{}){
    const key=path.join(root,entry.copy).toLowerCase()
    const item=pending.get(key)
    if(!item||item.hash!==entry.hash||item.reviewOnly||item.path!==entry.path)throw Error('副本已失效，请重新检查')
    const parts=partsOf(item.path)
    const target=path.join(root,...parts).toLowerCase()
    if(busy.has(target))throw Error('合并冲突，目标正在写入')
    busy.add(target)
    try{
      await checkNewOutputPaths(root,[item.path],['代码','交付文档'])
      const copyParts=item.copy.split('/')
      if(await revision(root,copyParts)!==item.hash)throw Error('副本冲突，内容已更改')
      const bytes=await readFile(path.join(root,item.copy))
      if(digest(bytes)!==item.hash)throw Error('副本冲突')
      const directory=await ensureWorkspaceDirectory(root,parts.slice(0,-1))
      await replace(directory,parts.at(-1),bytes,async()=>{
        if(await revision(root,parts)!==item.baseline||pending.get(key)!==item)throw Error('版本冲突，已保留子任务副本')
        check()
      },item.baseline===null)
      pending.delete(key)
      return item.path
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
  return {stage,merge,inspect,directory}
}
