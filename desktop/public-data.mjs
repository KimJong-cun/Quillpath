import {createHash} from 'node:crypto'
import {wdi} from './wdi.mjs'
import {load} from 'cheerio'
import {z} from 'zod'

const text=z.string().trim().min(1).max(120)
const year=z.number().int().min(1960).max(new Date().getFullYear())
const dataset=text.regex(/^[\w-][\w.-]*(?:\/[\w-][\w.-]*)?$/)
const indicator=text.regex(/^[A-Z][A-Z0-9._-]+$/)
const schema=z.discriminatedUnion('source',[
  z.object({source:z.literal('yearbook_image'),year,table:text.regex(/^[A-Za-z0-9_-]{1,64}\.jpg$/i)}),
  z.object({source:z.literal('yearbook'),year,query:text}),
  z.object({source:z.literal('hf_search'),query:text}),
  z.object({source:z.literal('hf_splits'),dataset}),
  z.object({source:z.literal('hf_rows'),dataset,config:text,split:text,offset:z.number().int().min(0).max(1e8).default(0),limit:z.number().int().min(1).max(100).default(50)}),
  z.object({source:z.literal('world_bank'),country:text.regex(/^[A-Z]{3}$/),indicator,start:year,end:year}),
  z.object({source:z.literal('wdi_panel'),start:year,end:year,balanced:z.boolean().default(true),series:z.array(z.object({indicator,lag:z.number().int().min(0).max(10).default(0)})).min(1).max(6)}),
  z.object({source:z.literal('bootstrap'),seed:z.number().int().min(0).max(4294967295),count:z.number().int().min(1).max(10000),observations:z.array(z.number()).min(2).max(1000),basis:text}),
])

async function download(url,request){
  const response=await request(url,{signal:AbortSignal.timeout(15000),redirect:'error',credentials:'omit'})
  if(!response.ok||!response.body){
    await response.body?.cancel()
    throw Error(`公开数据请求失败（HTTP ${response.status}）`)
  }
  const chunks=[]
  let size=0
  for await(const chunk of response.body){
    size+=chunk.length
    if(size>2*1024*1024)throw Error('公开数据响应过大，请减少单页行数')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function observations(meta,rows,extra={}){
  if(!rows.length)throw Error('没有取得数据行，请核对范围或分页位置')
  const keys=new Set(rows.flatMap(row=>Object.keys(row)))
  if(keys.size>500||!keys.size)throw Error('数据列数无效或超过 500 列')
  const missing=Object.fromEntries([...keys].map(key=>[key,rows.filter(row=>!Object.hasOwn(row,key)||row[key]==null||row[key]==='').length]))
  const duplicates=rows.length-new Set(rows.map(row=>JSON.stringify(row))).size
  return {...meta,quality:{count:rows.length,missing,duplicates,...extra},rows}
}

// No caller-specified hosts, credentials, executable dataset code or automatic redirects.
export async function publicData(input,request=fetch){
  const args=schema.parse(input)
  const {source}=args
  if(source==='bootstrap'){
    let state=args.seed
    const rows=Array.from({length:args.count},()=>{
      state=(Math.imul(1664525,state)+1013904223)>>>0
      return {value:args.observations[Math.floor(state/4294967296*args.observations.length)]}
    })
    return observations({source,synthetic:true,method:'有放回抽样 LCG32，仅作流程测试，不是实测数据',parameters:args},rows)
  }
  if(source==='wdi_panel')return wdi(args,url=>download(url,request),observations)
  let url
  if(source==='yearbook')url=new URL(`https://www.stats.gov.cn/sj/ndsj/${args.year}/left.htm`)
  else if(source==='yearbook_image')url=new URL(`https://www.stats.gov.cn/sj/ndsj/${args.year}/html/${args.table}`)
  else if(source==='world_bank'){
    if(args.start>args.end)throw Error('起始年份不能晚于结束年份')
    url=new URL(`https://api.worldbank.org/v2/country/${args.country}/indicator/${args.indicator}`)
    url.search=new URLSearchParams({date:`${args.start}:${args.end}`,format:'json',per_page:'100'}).toString()
  }else if(source==='hf_search'){
    url=new URL('https://huggingface.co/api/datasets')
    url.search=new URLSearchParams({search:args.query,limit:'10'}).toString()
  }else{
    url=new URL(source==='hf_rows'?'https://datasets-server.huggingface.co/rows':'https://datasets-server.huggingface.co/splits')
    url.searchParams.set('dataset',args.dataset)
    if(source==='hf_rows')for(const key of ['config','split','offset'])url.searchParams.set(key,args[key])
    if(source==='hf_rows')url.searchParams.set('length',args.limit)
  }
  let bytes
  try{
    bytes=await download(url,request)
    if(source==='world_bank'&&!JSON.parse(bytes.toString('utf8'))?.[1]?.some?.(r=>Number.isFinite(r?.value)))throw Error('没有有效行')
  }catch(error){
    if(source!=='world_bank'||error?.name==='AbortError')throw error
    return wdi(args,url=>download(url,request),observations)
  }
  const meta={source,url:url.href,retrievedAt:new Date().toISOString()}
  if(source==='yearbook_image'){
    if(bytes.length<6||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217)
      throw Error('年鉴链接没有返回完整的 JPEG 图片')
    return {...meta,sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,
      image:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),notice:'仅取得表图，尚未识别和核对数值。'}
  }
  if(source==='yearbook'){
    const html=bytes.toString('utf8')
    const $=load(html.includes('\uFFFD')?new TextDecoder('gb18030').decode(bytes):html)
    const terms=args.query.split(/\s+/)
    const tables=[]
    $('a[href]').each((_,a)=>{
      const href=$(a).attr('href'),title=$(a).text().trim().replace(/\s+/g,' ')
      if(/^html\/[\w-]+\.(?:jpg|html?|xlsx?)$/i.test(href)&&terms.some(term=>title.includes(term)))
        tables.push({title,table:href.slice(5),url:new URL(href,url).href})
    })
    return {...meta,notice:'仅核对目录；链接、表内数值和地区覆盖尚未验证。',tables:tables.slice(0,40)}
  }
  const data=JSON.parse(bytes.toString('utf8'))
  if(source==='hf_search')return {...meta,datasets:data.filter(d=>!d.private&&!d.gated).map(d=>({id:d.id,license:d.tags?.find(t=>t.startsWith('license:'))?.slice(8)??'未声明',revision:d.sha}))}
  if(source==='hf_splits')return {...meta,splits:data.splits.slice(0,100)}
  if(source==='hf_rows'){
    const rows=data.rows.map(r=>r.row)
    const offset=args.offset+rows.length
    return observations({...meta,total:data.num_rows_total,nextOffset:offset<data.num_rows_total?offset:null,partial:data.partial===true||data.rows.some(r=>r.truncated_cells?.length)},rows)
  }
  if(!Array.isArray(data[1]))throw Error('该地区或指标没有可读取的数据')
  const rows=data[1].map(r=>({country:args.country,indicator:args.indicator,date:r.date,value:r.value,unit:r.unit}))
  const present=new Set(rows.filter(r=>Number.isFinite(r.value)).map(r=>Number(r.date)))
  const missingYears=Array.from({length:args.end-args.start+1},(_,i)=>i+args.start).filter(y=>!present.has(y))
  return observations({...meta,updated:data[0]?.lastupdated},rows,{missingYears})
}
