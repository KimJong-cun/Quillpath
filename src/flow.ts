import {z} from 'zod'

const text=z.string().trim().min(1).max(500)
const step=z.strictObject({step:text,status:z.enum(['pending','in_progress','completed'])})
const plan=z.strictObject({plan:z.array(step).min(1).max(40)})
const question=z.strictObject({title:text,required:z.boolean().optional().describe('缺少答案无法继续时为 true（默认）；可由 AI 决定的偏好为 false'),options:z.array(text).max(6).optional()})
const input=z.strictObject({questions:z.array(question).min(1).max(5)})
export const flowTools=[
  {name:'update_plan',description:'替换完整扁平计划，最多一项执行中',parameters:z.toJSONSchema(plan)},
  {name:'request_user_input_async',description:'逐题标明 required，必答暂停，可选继续。不得用于授权',parameters:z.toJSONSchema(input)}
].map(fn=>({type:'function',function:fn}))

export const guidance='先判断任务复杂度。简单任务直接完成；多阶段或存在依赖的复杂任务先用 update_plan 拆成可验证的小步骤。共用当前对话逐步执行，按实际结果更新完整计划，可随时细分或调整。先查现有信息，必要时用 request_user_input_async 一次询问相关问题。缺少关键事实、范围或用户决定时 required=true，单独发起，暂停等答。低风险偏好如配色、排版标 required=false，先做独立步骤，不要空等。收到交给 AI 的项时自行决定并说明选择，勿重复提问。不得假设答案或用回答替代授权。全部完成后交付结果，无法完成时如实说明阻塞。'

export class Flow {
  plan:z.infer<typeof step>[]=[]
  request?:z.infer<typeof input>&{id:string}
  private wake?:()=>void
  private reply?:string
  get open(){return this.plan.some(s=>s.status!=='completed')}
  update(args:unknown){
    const next=plan.parse(args).plan
    if(next.filter(s=>s.status==='in_progress').length>1)throw Error('只能有一个执行中步骤')
    this.plan=next
    return '计划已更新'
  }
  get blocked(){return this.request?.questions.some(q=>q.required!==false)??false}
  delegate(){
    if(!this.request||this.blocked)return false
    return this.answer(this.request.id,this.request.questions.map(()=>''))
  }
  ask(args:unknown){
    if(this.request||this.reply)throw Error('已有问题待处理')
    this.request={...input.parse(args),id:crypto.randomUUID()}
    return JSON.stringify({request_id:this.request.id,status:this.blocked?'paused':'pending',questions:this.request.questions})
  }
  answer(id:string,answers:string[]){
    if(!this.request||this.request.id!==id||answers.length!==this.request.questions.length||
      answers.some((a,i)=>a.length>4000||(!a.trim()&&this.request!.questions[i].required!==false)))return false
    this.reply=JSON.stringify({...this.request,answers:answers.map(a=>a.trim()
      ?{source:'user',value:a.trim()}:{source:'AI',instruction:'用户未指定，请自行选择，不代表授权'})})
    this.request=undefined
    this.wake?.()
    return true
  }
  take(){
    const result=this.reply
    this.reply=undefined
    return result
  }
  get answered(){return !!this.reply}
  async wait(signal:AbortSignal){
    signal.throwIfAborted()
    if(!this.blocked)return
    const wake=()=>this.wake?.()
    try{
      await new Promise<void>(resolve=>{
        this.wake=resolve
        signal.addEventListener('abort',wake,{once:true})
      })
      signal.throwIfAborted()
    }finally{
      signal.removeEventListener('abort',wake)
      this.wake=undefined
    }
  }
}
