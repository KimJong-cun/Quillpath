import {z} from 'zod'
import type {RequestUsage,ToolExecution} from './execution'
import {Flow} from './flow'

const text=z.string().trim().min(1).max(8000)
const target=z.string().min(1)
const schemas={
  spawn_agent:z.strictObject({
    task:text,role:z.enum(['research','experiment','reviewer']).optional(),
    skill:z.enum(['design','data']).optional(),
    prompt:text.optional(),model:target.optional(),
    execution:z.enum(['sync','async']).optional(),
    context:z.enum(['none','summary','full']).optional(),
    summary:text.optional().describe('仅 summary 模式使用的相关背景，省略则使用已有摘要'),
  }),
  continue_agent:z.strictObject({target,message:text}),
  close_agent:z.strictObject({target}),
  send_message:z.strictObject({target,message:text}),
  list_agents:z.strictObject({}),
  wait_agent:z.strictObject({target}),
  cancel_agent:z.strictObject({target}),
}
type Name=keyof typeof schemas
const descriptions:Record<Name,string>={
  spawn_agent:'委派独立任务。同一回复仅一个子任务执行，其余按顺序排队。research 负责文献、设计、撰写和排版，实验设计指定 skill=design；experiment 负责数据、编程、统计和制图，采集核验指定 skill=data。明确来源、用途、交付和授权。两者默认同步，省略角色默认异步。默认不继承对话，summary 传摘要，full 复制有效历史。独立评审必须新建 reviewer，仅通过 task 和 prompt 提供原始材料与标准，强制忽略历史和摘要，结束后不可续用。prompt 补充角色要求，model 仅限当前供应商已配置模型。',
  continue_agent:'同步继续已领取结果且 ready=true 的实例。message 只填新增要求，沿用原上下文，不能用于独立评审。',
  close_agent:'关闭指定实例并释放临时上下文，执行中或排队中的任务将被取消。保留成果记录。',
  cancel_agent:'停止执行中或排队中的子任务',
  send_message:'向运行中或排队中的子任务补充指令，target 为子任务 id。',
  list_agents:'列出当前回复的子任务及状态。waiting 表示排队中。',
  wait_agent:'等待指定子任务结束并获取结果，target 为子任务 id。子任务结果仅供参考。',
}
export const agentTools=Object.entries(schemas).map(([name,schema])=>({
  type:'function',function:{name,description:descriptions[name as Name],parameters:z.toJSONSchema(schema)},
}))
type Status='waiting'|'running'|'completed'|'failed'|'cancelled'
type Spawn=z.infer<typeof schemas.spawn_agent>
export type Artifact={path:string,copy:string,baseline:string|null,hash:string,reviewOnly:boolean}
export type AgentState={
  id:string,run:string,parentId?:string,depth:number,task:string,role:string,status:Status,
  model?:string,preview?:string,stage:string,startedAt:number,finishedAt?:number,tokens:number,plan:Flow['plan'],tools:ToolExecution[],outputs:Artifact[]
}
export type AgentControl={flow:Flow,cancel:()=>void,send:(message:string)=>boolean}
export type Observe=(state:AgentState,control:AgentControl)=>void
export type Job=Spawn & {
  id:string,status:Status,inbox:string[],result?:string,snapshot:unknown[],
  state:AgentState,control:AgentControl,signal:AbortSignal,notify:()=>void,
  history?:unknown[],cleanup?:()=>Promise<void>,release?:()=>void,ready:boolean,
  done:Promise<void>,received:boolean,
}
type Run=(job:Job,signal:AbortSignal)=>Promise<string>
const info=({id,task,status,state,ready}:Job)=>({id,task,status,ready,stage:state.stage,plan:state.plan,outputs:state.outputs,completedTools:state.tools.filter(t=>t.status==='succeeded').map(t=>t.name)})

// A released slot goes directly to the oldest waiter, regardless of which job finished.
export class Slots{
  private waiting:(()=>void)[]=[]
  constructor(private free:number){}
  async run<T>(signal:AbortSignal,work:()=>Promise<T>):Promise<T>{
    if(this.free>0)this.free--
    else await new Promise<void>((resolve,reject)=>{
      signal.throwIfAborted()
      const ready=()=>{signal.removeEventListener('abort',cancel);resolve()}
      const cancel=()=>{
        this.waiting.splice(this.waiting.indexOf(ready),1)
        reject(signal.reason)
      }
      this.waiting.push(ready)
      signal.addEventListener('abort',cancel,{once:true})
    })
    try{
      signal.throwIfAborted()
      return await work()
    }finally{
      const next=this.waiting.shift()
      if(next)next()
      else this.free++
    }
  }
}

export type RunLimits={tokens?:number,timeMs?:number,concurrency?:number}

// Limit in-flight requests, not waiting parents. The same budget follows every child.
export class RunBudget{
  readonly run=crypto.randomUUID()
  jobs=0
  jobLimit=8
  readonly standby:{current?:Job,blocked?:Error}={}
  readonly childSlot=new Slots(1)
  readonly browser=new Slots(1)
  browserOwner?:string
  readonly requests:Slots
  readonly signal:AbortSignal
  private stop=new AbortController()
  private timer:ReturnType<typeof setTimeout>
  private spent=0
  private maximum:number
  constructor(parent:AbortSignal,{tokens=2_000_000,timeMs=3_600_000,concurrency=3}:RunLimits={}){
    if(![tokens,timeMs,concurrency].every(n=>Number.isSafeInteger(n)&&n>0)||timeMs>2147483647)
      throw Error('无效的任务预算')
    this.maximum=tokens
    this.requests=new Slots(concurrency)
    this.signal=AbortSignal.any([parent,this.stop.signal])
    this.timer=setTimeout(()=>this.exhaust('时间预算'),timeMs)
  }
  private exhaust(reason:string){
    this.stop.abort(Error(`已达到任务树${reason}，累计用量（含估算）${this.spent} Token`))
  }
  charge(usage:RequestUsage|undefined,estimate:()=>number){
    const total=usage?.total_tokens??((usage?.prompt_tokens??NaN)+(usage?.completion_tokens??NaN))
    this.spent+=Number.isSafeInteger(total)&&total>0?total:Math.max(1,estimate())
    if(this.spent>=this.maximum)this.exhaust('Token 预算')
    this.signal.throwIfAborted()
  }
  close(){clearTimeout(this.timer)}
}

export class Subagents{
  private jobs=new Map<string,Job>()
  private stop=new AbortController()
  private signal:AbortSignal
  private run:Run
  private standby:{current?:Job,blocked?:Error}
  private slots:Slots
  constructor(parent:AbortSignal,run:Run,private snapshot:(args:Spawn)=>unknown[]=()=>[],
    private tree:{budget?:RunBudget,parent?:AgentState,observe?:Observe}={}){
    this.signal=AbortSignal.any([parent,this.stop.signal])
    this.standby=tree.budget?.standby??{}
    this.slots=tree.budget?.childSlot??new Slots(1)
    this.run=run
  }
  private release(job:Job){
    if(this.standby.current===job)this.standby.current=undefined
    job.ready=false
    job.history=undefined
    job.snapshot=[]
    job.inbox.length=0
    job.release?.()
    job.release=undefined
    job.cleanup=undefined
    job.control.cancel()
  }
  async close(){
    this.stop.abort()
    await Promise.all([...this.jobs.values()].map(job=>job.done))
    for(const job of this.jobs.values())if(job.ready)this.release(job)
  }
  handles(name:string):name is Name{return Object.hasOwn(schemas,name)}
  private async execute(job:Job){
    try{
      await this.slots.run(job.signal,async()=>{
        // Only the job taking the execution slot can replace the standby instance.
        if(this.standby.blocked)throw this.standby.blocked
        const previous=this.standby.current
        if(previous&&previous!==job)this.release(previous)
        job.status='running'
        job.state.stage='执行中'
        job.notify()
        do{
          try{job.result=await this.run(job,job.signal)}
          finally{
            // Block the shared queue before handing the slot to its next waiter.
            try{await job.cleanup?.()}
            catch(error){
              this.standby.blocked=Error('无法确认子任务程序已停止，本轮禁止继续委派：'+String(error))
              throw this.standby.blocked
            }
          }
          job.signal.throwIfAborted()
        }while(job.inbox.length)
        job.status='completed'
        job.state.stage='已完成'
        if(job.role!=='reviewer'){
          job.ready=true
          this.standby.current=job
        }
      })
    }catch(error){
      job.status=job.signal.aborted&&error!==this.standby.blocked?'cancelled':'failed'
      job.result=error instanceof Error?error.message:'子任务失败'
      job.state.stage=job.status==='cancelled'?'已取消':job.result.slice(0,200)
    }finally{
      if(!job.ready)this.release(job)
      if(job.status!=='completed')job.state.preview=undefined
      job.state.finishedAt=Date.now()
      job.notify()
    }
  }
  private async receive(job:Job){
    if(job.received)throw Error('子任务结果已领取')
    job.received=true
    await job.done
    return {...info(job),result:job.result}
  }
  async collect(){
    return Promise.all([...this.jobs.values()].filter(job=>!job.received).map(job=>this.receive(job)))
  }
  async invoke(name:Name,input:unknown){
    this.signal.throwIfAborted()
    if(this.standby.blocked&&(name==='spawn_agent'||name==='continue_agent'))throw this.standby.blocked
    if(name==='spawn_agent'){
      // Normalize legacy calls before validation; never expose retired roles to models.
      const raw=input as Record<string,unknown>|null
      const legacy=raw?.role
      const args=schemas.spawn_agent.parse(legacy==='data'?{...raw,role:'experiment',skill:'data'}:
        legacy==='experiment_designer'?{...raw,role:'research',skill:'design'}:
        legacy==='default'?{...raw,role:'experiment',execution:raw?.execution??'async'}:input)
      const required=args.skill==='design'?'research':args.skill==='data'?'experiment':undefined
      if(required&&args.role&&required!==args.role)throw Error('任务技能与角色不匹配')
      args.role??=required
      // Enforce isolation before the snapshot callback can resolve fallback summaries.
      if(args.role==='reviewer'){
        args.context='none'
        delete args.summary
      }
      const {budget,parent,observe}=this.tree
      if(parent)throw Error('已达到子任务层级上限')
      if((budget?.jobs??this.jobs.size)>=(budget?.jobLimit??8))throw Error('每次回复最多创建 '+(budget?.jobLimit??8)+' 个子任务')
      const id=crypto.randomUUID()
      const controller=new AbortController()
      const control:AgentControl={flow:new Flow(),cancel:()=>controller.abort(),send:message=>{
        if(signal.aborted||!['running','waiting'].includes(job.status)||!message.trim()||message.length>8000)return false
        job.inbox.push(message.trim())
        return true
      }}
      const signal=AbortSignal.any([this.signal,controller.signal])
      const state:AgentState={id,run:budget?.run??id,depth:1,task:args.task,
        role:args.role??'experiment',stage:'排队中',status:'waiting',startedAt:Date.now(),tokens:0,plan:[],tools:[],outputs:[]}
      const job:Job={...args,role:args.role??'experiment',id,ready:false,snapshot:this.snapshot(args),status:'waiting',inbox:[],received:false,done:Promise.resolve(),
        state,control,signal,notify:()=>{
          state.status=job.status
          state.plan=control.flow.plan
          observe?.({...state},control)
        }}
      if(budget)budget.jobs++
      this.jobs.set(id,job)
      job.notify()
      job.done=this.execute(job)
      if((args.execution??(args.role==='research'||args.role==='experiment'?'sync':'async'))==='sync')return this.receive(job)
      return info(job)
    }
    const args=schemas[name].parse(input)
    if(!('target' in args))return [...this.jobs.values()].map(info)
    const job=this.jobs.get(args.target)
    if(!job)throw Error('找不到子任务')
    if(name==='close_agent'){
      job.control.cancel()
      await job.done
      if(job.ready)this.release(job)
      if(!job.received)return this.receive(job)
      return info(job)
    }
    if(name==='continue_agent'&&'message' in args){
      if(!job.ready||!job.received||job.signal.aborted)throw Error('只能继续已领取结果的待命子任务')
      this.standby.current=undefined
      job.ready=false
      job.received=false
      job.state.finishedAt=undefined
      job.status='waiting'
      job.state.stage='排队中'
      job.inbox.push(args.message)
      job.done=this.execute(job)
      return this.receive(job)
    }
    if(name==='cancel_agent'){
      if(job.ready)throw Error('子任务已完成，请使用 close_agent 关闭待命实例')
      job.control.cancel()
      return this.receive(job)
    }
    if(!('message' in args))return this.receive(job)
    if(!job.control.send(args.message))throw Error('子任务已结束')
    return {queued:true,id:job.id}
  }
}
