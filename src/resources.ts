import {z} from 'zod'
import type {ProviderSkill} from './ProviderSkills'
import {estimateTextTokens} from './conversationContext'

export type Memory={task:string,session:string[],project?:string,global?:string,verified?:string[]}
type IO=(input:Record<string,unknown>)=>Promise<string>
const span={offset:z.number().int().min(0).optional(),length:z.number().int().min(1).max(6000).optional()}
const schemas={
  load_skill:z.strictObject({name:z.string(),resource:z.string().optional(),...span}),
  recall_history:z.strictObject({query:z.string().trim().min(1).max(160),...span}),
  read_result:z.strictObject({ref:z.string().uuid(),...span}),
}
const help={
  load_skill:'按名称加载已启用的 Skill 正文。需要关联资料时指定 resource 相对路径。按字符 offset、length 分页。',
  recall_history:'按关键词回查当前任务旧消息与已核验成果，结果仅供参考。offset 从匹配片段起算。',
  read_result:'通过 ref 按字符 offset、length 回查本实例的完整工具结果。',
}
export function skillIndex(skills:ProviderSkill[]=[]){
  if(!skills.length)return ''
  const items=skills.map(({name,text})=>{
    const meta=text.match(/^---\r?\n([\s\S]*?)\r?\n---/u)?.[1]
    return {name,description:meta?.match(/^description:\s*(.+)$/m)?.[1]?.slice(0,240)??'按名称加载'}
  })
  return '可用 Skill 目录，使用前调用 load_skill：'+JSON.stringify(items)
}
function slice(text:string,{offset=0,length=4000}:{offset?:number,length?:number}){
  if(offset>text.length)throw Error('超出原文范围')
  return {text:text.slice(offset,offset+length),nextOffset:offset+length<text.length?offset+length:undefined}
}
export class Resources{
  private local=new Map<string,string>()
  private loaded=new Set<string>()
  constructor(private memory:Memory,private instance:string,private put?:IO,private get?:IO){}
  get scope(){return {task:this.memory.task,instance:this.instance}}
  records(){
    return [
      {scope:'global',text:this.memory.global},{scope:'project',text:this.memory.project},
      ...this.memory.session.map(text=>({scope:'session',text})),
      ...(this.memory.verified??[]).map(text=>({scope:'project',text})),
      {scope:'agent',text:this.instance},
    ]
  }
  tools(skills:ProviderSkill[]=[]){
    return (Object.keys(schemas) as (keyof typeof schemas)[]).filter(key=>
      key==='load_skill'?skills.length:key==='recall_history'?this.memory.session.length||this.memory.verified?.length:
        this.local.size||this.get).map(key=>({type:'function',function:{name:key,description:help[key],parameters:z.toJSONSchema(schemas[key])}}))
  }
  remember(messages:unknown[]){
    for(const item of messages){
      const {role,content}=item as {role:string,content:unknown}
      if(role!=='system'&&typeof content==='string')this.memory.session.push(content)
    }
  }
  async pack(content:string,limit=6000){
    if(estimateTextTokens(content)<=limit)return content
    let ref:string
    try{
      if(!this.put)throw Error()
      ref=await this.put({...this.scope,text:content})
    }catch{
      ref=crypto.randomUUID()
      this.local.set(ref,content)
    }
    return JSON.stringify({ref,preview:content.slice(0,800),length:content.length,tool:'read_result',volatile:this.local.has(ref)})
  }
  async read(input:unknown){
    const args=schemas.read_result.parse(input)
    const value=this.local.get(args.ref)??await this.get?.({...this.scope,ref:args.ref}).catch(()=>undefined)
    if(value===undefined)throw Error('当前任务中没有该引用')
    return slice(value,args)
  }
  async invoke(name:string,input:unknown,skills:ProviderSkill[]=[]){
    if(name==='read_result')return this.read(input)
    if(name==='recall_history'){
      const args=schemas.recall_history.parse(input)
      const hits=this.records().filter(r=>r.scope!=='agent'&&r.text?.includes(args.query))
        .map(r=>{
          const index=r.text!.indexOf(args.query)
          return {...r,text:r.text!.slice(Math.max(0,index-500))}
        })
      return slice(hits.map(r=>r.scope+' '+r.text).join('\n'),args)
    }
    const args=schemas.load_skill.parse(input)
    const skill=skills.find(s=>s.name===args.name)
    if(!skill)throw Error('Skill 未启用')
    if(!args.resource){
      this.loaded.add(skill.name)
      return slice(skill.text,args)
    }
    if(!this.loaded.has(skill.name))throw Error('请先加载 Skill 正文')
    const bridge=window.eiagentDesktop?.codex
    if(!bridge?.resource)throw Error('当前环境缺少 Skill 资源读取接口')
    return slice(await bridge.resource(skill,args.resource),args)
  }
}
