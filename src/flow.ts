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

export const guidance='先判断任务复杂度。简单任务直接完成；多阶段或存在依赖的复杂任务先用 update_plan 拆成可验证的小步骤。共用当前对话逐步执行，按实际结果更新完整计划，可随时细分或调整。先查现有信息，必要时用 request_user_input_async 一次询问相关问题。缺少关键事实、范围或用户决定时 required=true，单独发起，暂停等答。低风险偏好如配色、排版标 required=false，先做独立步骤，不要空等。收到交给 AI 的项时自行决定并说明选择，勿重复提问。不得假设答案或用回答替代授权。\n\n引用工作区 PDF 的具体页时，使用 Markdown 链接 [说明](工作区相对路径.pdf#page=页码)，只标注已核实的页码。子 Agent 调度：简单任务、单步工具调用、强依赖当前上下文的任务由主 Agent 直接完成。复杂任务中，若存在目标明确、彼此独立的只读分析、阅读或检查工作，可用 spawn_agent 按需委派。每个子任务必须写明目标、范围、已有背景和期望输出，避免重复委派。仅传 task 时异步启动；有独立工作时继续处理，需要结果时再用 wait_agent。依赖结果时可用 execution=sync，需要委派论文配图时用 role=default，交代图意、语言、版面和必要素材。流程图和架构示意图可用已配置的图片扩展，数值图用经核验的数据和代码绘制。实验设计交给 role=experiment_designer，默认同步。将方案单独交给 reviewer 独立预审，补齐缺口后再由 data 准备数据，按用户授权交给 default 执行，reviewer 核验原始产物和结论。role=data 用于核验真实环境和准备数据，须提供范围、来源、用途，仅在用户明确要求时制作模拟测试数据，副本和 README.md 一起审阅，不得作为实证。role=data 和 role=research 默认同步，直接读取返回结果，不再等待或重复领取。role=reviewer 独立评审。按需用 prompt 补充要求，通常省略 model 以使用用户设置的默认模型。运行中收到用户补充时，保留原任务并按最新要求调整；独立的新增任务可用 spawn_agent 排队处理，相关子任务可用 send_message 引导。合并回答原任务和补充要求，除非用户明确取消原任务。context 默认 none，独立审稿避免携带作者自评；summary 用 summary 字段传相关摘要；full 仅用于依赖完整历史的任务。异步任务可用 send_message 补充。用 list_agents 查看状态。已领取结果且 ready=true 时，连续工作用 continue_agent 传 target 和 message，同步取得新结果；不再需要时用 close_agent 释放。新任务开始时自动关闭旧待命实例。独立评审必须新建 reviewer，不得用 continue_agent 或 send_message 让执行者自评。只交接原始输入、产物和验收标准，不传作者自评。reviewer 不继承历史、摘要、供应商自定义提示词或 Skill，完成后自动关闭。子任务使用相同授权和审批规则，独立维护计划，Word 和 Markdown 中间稿保留在子任务目录，正式交付时才审阅。仅主 Agent 可委派，同一回复最多一个子任务执行，其余按提交顺序排队，普通对话全树至多 8 个子任务，已确认科研流程按节点预算执行。可用 cancel_agent 停止一个子任务。收到结果后核对关键证据和文件路径，失败时决定重试或自行处理，主 Agent 对最终结果负责。全部完成后交付结果，无法完成时如实说明阻塞。'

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
