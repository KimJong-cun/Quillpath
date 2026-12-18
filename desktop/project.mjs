import {lstat,mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {initializeWorkspace} from './init-workspace.mjs'

async function info(path){
  return lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
}
async function folder(root,...parts){
  for(const part of parts){
    root=join(root,part)
    await mkdir(root).catch(e=>{if(e.code!=='EEXIST')throw e})
    if(!(await lstat(root)).isDirectory())throw Error('配置目录无效')
  }
  return root
}
async function load(root,...parts){
  for(const part of parts.slice(0,-1)){
    root=join(root,part)
    const entry=await info(root)
    if(!entry)return null
    if(!entry.isDirectory())throw Error('不允许链接目录')
  }
  const path=join(root,parts.at(-1)),file=await info(path)
  if(!file)return null
  if(!file.isFile()||file.size>4000000)throw Error('项目配置无效或过大')
  return JSON.parse(await readFile(path,'utf8'))
}
async function save(dir,name,data){
  const temp=join(dir,randomUUID()+'.tmp'),text=JSON.stringify(data,null,2)
  if(Buffer.byteLength(text)>4000000)throw Error('项目记录过大')
  try{
    await writeFile(temp,text,{flag:'wx',flush:true})
    await rename(temp,join(dir,name+'.json'))
  }finally{await rm(temp,{force:true})}
}
function fields({name,mode}){
  if(!['general','ei','journal'].includes(mode)||typeof name!=='string'||!name.trim()||name.length>255)throw Error('请检查工作空间名称与类型')
  return {name:name.trim(),mode}
}
export async function profile(root){
  const data=await load(root,'.eiagent','workspace.json')
  if(!data)return null
  if(data.version!==1||!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(data.id))throw Error('工作空间身份无效')
  return {version:1,id:data.id,...fields(data)}
}
export async function configure(root,input,copy=false){
  const previous=await profile(root)
  const config={version:1,id:copy?randomUUID():previous?.id??randomUUID(),...fields(input)}
  await initializeWorkspace(root)
  const home=await folder(root,'.eiagent')
  for(const name of ['memory','sessions','agents','checkpoints'])await folder(home,name)
  if(config.mode!=='general'){
    for(const name of ['研究规划','参考资料','代码','实验数据','实验结果','论文图表','文档底稿','审稿记录','交付文档','模板'])await folder(root,name)
    const research=await folder(home,'research')
    for(const [name,value] of Object.entries({graph:null,decisions:[],evidence:[]})){
      if(!await info(join(research,name+'.json')))await save(research,name,value)
    }
    await save(research,'research',{workspace:config.id,mode:config.mode})
  }
  await save(home,'workspace',config)
  return config
}
export const readGraph=root=>load(root,'.eiagent','research','graph.json')
export async function saveGraph(root,graph){
  const dir=await folder(root,'.eiagent','research')
  if(graph.status==='confirmed'){
    const prior=await load(dir,'decisions.json')??[]
    await save(dir,'decisions',[...prior,{time:Date.now(),mode:graph.mode,nodes:graph.nodes.map(({id,title,action})=>({id,title,action}))}])
  }
  if(graph.status!=='draft'){
    const checkpoints=await folder(root,'.eiagent','checkpoints')
    await save(checkpoints,'research',{status:graph.status,active:graph.active,completed:graph.nodes.filter(n=>n.output!==undefined).map(n=>n.id)})
  }
  await save(dir,'evidence',graph.nodes.filter(n=>n.output||n.links?.length))
  await save(dir,'graph',graph)
}
