import {z} from 'zod'

const label=z.string().trim().min(1).max(500)
const idea=z.object({reference:z.union([label,z.array(label).min(1).max(30)]),difference:label,hypothesis:label,falsifier:label})
type Work={id:string,title:string,doi:string,year?:number,author?:string}
type Hit={DOI?:string,title?:string[],published?:{'date-parts'?:number[][]},author?:{family?:string}[]}
const endpoint='https://api.crossref.org/works'
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
const doiOf=(h:Hit)=>typeof h?.DOI==='string'?h.DOI.trim().toLowerCase():''
const titleOf=(h:Hit)=>Array.isArray(h?.title)&&typeof h.title[0]==='string'?h.title[0].trim():''
export async function searchWorks(query:string,signal:AbortSignal,request=fetch,options:{references?:number,recentYears?:number}={}){
  signal.throwIfAborted()
  if(!query.trim()||query.length>240)throw Error('检索式限 1 至 240 字符')
  const verified:Work[]=[]
  const excluded:{title:string,doi:string,reason:string}[]=[]
  const limit=options.references??8,window=options.recentYears
  if(!Number.isInteger(limit)||limit<1||limit>30||window!==undefined&&(!Number.isInteger(window)||window<1||window>50))throw Error('文献检索范围无效')
  const yearNow=new Date().getFullYear(),first=window?yearNow-window+1:undefined
  const rows=options.references||window?limit*2:limit
  const params=new URLSearchParams({'query.title':query,rows:String(rows),select:'DOI,title'})
  if(first)params.set('filter',`from-pub-date:${first}-01-01,until-pub-date:${new Date().toISOString().slice(0,10)},type:journal-article`)
  const url=endpoint+'?'+params
  const report={query,url,provider:'Crossref',time:new Date().toISOString(),verified,excluded}
  const seen=new Set<string>()
  let unavailable=0
  async function get(address:string,retry=true):Promise<any>{
    signal.throwIfAborted()
    const res=await request(address,{credentials:'omit',redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])})
    if(retry&&[429,502,503,504].includes(res.status)){
      await res.body?.cancel()
      const delay=Number(res.headers.get('Retry-After')??1)
      if(Number.isFinite(delay)&&delay>=0&&delay<=5){
        await new Promise<void>(resolve=>setTimeout(resolve,delay*1000))
        return get(address,false)
      }
    }
    if(!res.ok)throw Error('HTTP '+res.status)
    return (await res.json()).message
  }
  let items:Hit[]
  try{
    items=(await get(url)).items
    if(!Array.isArray(items))throw Error('无效响应')
  }catch(error){
    signal.throwIfAborted()
    return {...report,status:'unavailable',error:String(error)}
  }
  for(const hit of items.slice(0,rows)){
    if(verified.length>=limit)break
    const title=titleOf(hit),doi=doiOf(hit)
    const exclude=(reason:string)=>excluded.push({title,doi,reason})
    if(!/^10\.\d{4,9}\/[^\s?#]+$/.test(doi)||!normalize(title)){exclude('无效 DOI 或标题');continue}
    const identity=doi
    if(seen.has(identity)){exclude('重复 DOI');continue}
    seen.add(identity)
    try{
      const work:Hit=await get(endpoint+'/'+encodeURIComponent(doi))
      if(doiOf(work)!==doi){exclude('DOI 回查不一致');continue}
      if(normalize(titleOf(work))!==normalize(title)){exclude('标题不匹配');continue}
      const year=work.published?.['date-parts']?.[0]?.[0]
      if(first&&(!year||!Number.isInteger(year)||year<first||year>yearNow)){exclude('不在指定年份内');continue}
      if(verified.some(w=>normalize(w.title)===normalize(title))){exclude('重复标题');continue}
      const author=work.author?.[0]?.family
      verified.push({id:'R'+(verified.length+1),title:titleOf(work),doi,
        year:Number.isInteger(year)?year:undefined,author:typeof author==='string'?author:undefined})
    }catch(error){
      signal.throwIfAborted()
      if(error instanceof Error&&error.message==='HTTP 404')exclude('DOI 未找到')
      else{unavailable++;exclude('回查未完成：'+String(error))}
    }
  }
  signal.throwIfAborted()
  return {...report,status:!items.length?'empty':unavailable?'partial':verified.length?'verified':'excluded'}
}

export function evaluateIdeas(input:unknown,works:Work[]){
  const ideas=z.array(idea).min(1).max(4).parse(input)
  return ideas.map(i=>{
    const raw=[i.reference].flat().join(';')
    const ids=raw.split(/[,，;；、]/).map(part=>{
      const value=part.trim().toUpperCase()
      return value.match(/^\[\s*(R\d+)\s*\]$/)?.[1]??value
    })
    const comparisons=[...new Set(ids)].map(id=>{
      const work=works.find(w=>w.id===id)
      if(!work)throw Error('候选方案引用了未核验的对照工作：'+(id||'空编号'))
      return work
    })
    return {...i,reference:comparisons.map(w=>w.id).join('; '),comparison:comparisons[0],comparisons}
  })
}
export async function validatedIdeas(response:string,works:Work[],repair:(reason:string)=>Promise<string>){
  function parse(value:string){
    return evaluateIdeas(JSON.parse(value.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')).ideas,works)
  }
  function reason(error:unknown){
    return error instanceof Error&&error.message.startsWith('候选方案引用')?error.message:'候选方案 JSON 格式或字段不完整'
  }
  try{return parse(response)}catch(error){
    const revised=await repair(reason(error))
    try{return parse(revised)}catch(e){throw Error('自动修正后仍未通过校验：'+reason(e))}
  }
}
export function checkReferences(text:string,works:Work[]){
  const issues:string[]=[]
  for(const match of text.matchAll(/\[(R\d+)\]/gi))
    if(!works.some(w=>w.id===match[1]))issues.push('未核验的文献编号 '+match[1])
  if(/\[(?:R?\d+\s*[,，;；-]\s*R?\d+|\d+)\]/i.test(text))issues.push('引用请分别使用 [R1] 形式的已核验编号')
  for(const match of text.matchAll(/\b10\.\d{4,9}\/[^\s，。；、\]]+/gi))
    if(!works.some(w=>w.doi===match[0].toLowerCase().replace(/[.,;]+$/,'')))issues.push('未核验 DOI '+match[0])
  return issues
}

type Cell={row:number,column:number,value:string}
type Metric=Cell & {baseline?:Cell}
function values(text:string){
  return Array.from(text.matchAll(/(?<![\d.])[+-]?\d+(?:\.\d+)?%?(?![\d%])/g),m=>m[0])
}
export function checkInference(sections:{text:string}[],claims:Metric[],rows:string[][]){
  const issues=new Set<string>()
  for(const c of claims){
    if(!sections.some(s=>values(s.text).includes(c.value)))issues.add('正文缺少完整数值 '+c.value)
    if(c.baseline){
      const b=c.baseline
      if(b.row<2||b.column!==c.column||b.row===c.row||rows[b.row-1]?.[b.column-1]!==b.value)
        issues.add('基线行列、数值或指标不匹配')
    }
  }
  for(const {text} of sections){
    for(const sentence of text.split(/[。！？\n]|(?<=\.)\s+/)){
      if(/普遍适用|所有场景|任何条件|必然导致|证明了因果|显著提升|显著优于|显著降低|显著提高|证明.{0,8}因果|全面优于|适用于一切|statistically significant|universally|proves causality/i.test(sentence))
        issues.add('现有结果表不能单独支持显著性、因果或普遍性结论，请收窄表述')
      if(/(?:未能|不能|无法|尚未|不足以|不可).{0,10}(?:判断|证明|确认|推断)/.test(sentence))continue
      if(!/提升|降低|优于|高于|低于|减少|增长|超过|改善|下降|提高|增加|improv|outperform|decreas|increas|higher|lower/i.test(sentence))continue
      const numbers=values(sentence)
      const pairs=claims.filter(c=>c.baseline&&numbers.includes(c.value)&&numbers.includes(c.baseline.value))
      if(!pairs.length)issues.add('比较结论缺少已标注的同指标基线和实测值')
      for(const c of pairs){
        const n=(s:string)=>Number(s.replace('%',''))
        const b=c.baseline!.value
        if(b.endsWith('%')!==c.value.endsWith('%'))issues.add('基线和结果单位不一致')
        const delta=n(c.value)-n(b)
        if((delta<=0&&/提升|高于|增长|超过|提高|增加|increas|higher/i.test(sentence))||
           (delta>=0&&/降低|低于|减少|下降|decreas|lower/i.test(sentence)))
          issues.add('比较方向与数值不一致')
      }
    }
  }
  return [...issues]
}
