import JSZip from 'jszip'
import {createHash} from 'node:crypto'

// WDI uses quoted CSV, including commas and doubled quotes in indicator names.
function fields(line){
  const cells=[]
  let value='',quoted=false
  for(let i=0;i<line.length;i++){
    const c=line[i]
    if(c==='"'){
      if(quoted&&line[i+1]==='"'){value+='"';i++}
      else quoted=!quoted
    }else if(c===','&&!quoted){cells.push(value);value=''}
    else value+=c
  }
  if(quoted)throw Error('WDI 表格引号未闭合')
  return [...cells,value]
}
async function archive(indicator,download){
  const url=new URL(`https://api.worldbank.org/v2/en/indicator/${indicator}?downloadformat=csv`)
  const bytes=await download(url)
  const zip=await JSZip.loadAsync(bytes)
  const files=zip.file(/^API_.*_DS2_en_csv_v2_.*\.csv$/i)
  if(files.length!==1)throw Error('未找到唯一 WDI 指标表')
  const chunks=[]
  let size=0
  await new Promise((resolve,reject)=>{
    const stream=files[0].internalStream('nodebuffer')
    stream.on('data',chunk=>{
      size+=chunk.length
      if(size>8*1024*1024){stream.pause();reject(Error('WDI 解压超限'));return}
      chunks.push(chunk)
    }).on('error',reject).on('end',resolve).resume()
  })
  const lines=Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,'').split(/[\r\n]+/).filter(Boolean)
  const start=lines.findIndex(l=>l.startsWith('"Country Name",'))
  if(start<0)throw Error('缺少 WDI 表头')
  const header=fields(lines[start]),values=new Map()
  let title
  for(const line of lines.slice(start+1)){
    const cells=fields(line),code=cells[1]
    if(!/^[A-Z0-9]{3}$/.test(code)||cells[3]!==indicator||values.has(code))throw Error('WDI 指标不符或地区重复')
    title=cells[2]
    const row=new Map()
    for(let i=4;i<header.length;i++)if(/^\d{4}$/.test(header[i])&&cells[i]?.trim()){
      const value=Number(cells[i]);if(!Number.isFinite(value))throw Error('WDI 指标值无效')
      row.set(Number(header[i]),value)
    }
    values.set(code,row)
  }
  const updated=lines.find(l=>l.includes('Last Updated Date'))
  return {values,meta:{indicator,title,url:url.href,updated:updated&&fields(updated)[1],sha256:createHash('sha256').update(bytes).digest('hex')}}
}
export async function wdi(args,download,observations){
  const {start,end}=args
  if(start>end)throw Error('起始年份不能晚于结束年份')
  const years=Array.from({length:end-start+1},(_,i)=>start+i)
  const retrievedAt=new Date().toISOString()
  if(args.source==='world_bank'){
    const {meta,values}=await archive(args.indicator,download)
    const series=values.get(args.country)
    const missingYears=years.filter(t=>!series?.has(t))
    if(missingYears.length===years.length)throw Error('接口与官方批量表均未取得有效观测')
    return observations({...meta,source:args.source,retrievedAt,fallback:'WDI CSV'},years.map(t=>({country:args.country,indicator:args.indicator,date:String(t),value:series.get(t)??null})),{missingYears})
  }
  if(new Set(args.series.map(s=>s.indicator)).size!==args.series.length)throw Error('请勿重复指标')
  const url=new URL('https://api.worldbank.org/v2/country?format=json&per_page=400')
  const [page,entries]=JSON.parse((await download(url)).toString('utf8'))
  if(Number(page.pages)!==1||!Array.isArray(entries))throw Error('经济体目录不完整')
  const economies=entries.filter(c=>c.region?.id&&c.region.id!=='NA')
  if(new Set(economies.map(c=>c.id)).size!==economies.length)throw Error('经济体编码重复')
  const series=[]
  for(const {indicator,lag} of args.series)series.push({...await archive(indicator,download),lag})
  const rows=[],missingBySeries=Object.fromEntries(args.series.map(s=>[s.indicator,0]))
  let matched=0,completeEconomies=0
  for(const {id:country,region} of economies){
    const group=[]
    for(const year of years){
      const row={country,region:region.id,year}
      let complete=true
      for(const {meta,values,lag} of series){
        const value=values.get(country)?.get(year-lag)
        if(value===undefined){missingBySeries[meta.indicator]++;complete=false}
        else row[meta.indicator]=value
      }
      if(complete)group.push(row)
    }
    matched+=group.length
    if(group.length===years.length)completeEconomies++
    if(!args.balanced||group.length===years.length)rows.push(...group)
  }
  if(!rows.length)throw Error('WDI 无共同样本，请核对代码、滞后和年份；不得自行替换研究对象')
  return observations({source:args.source,url:url.href,retrievedAt,start,end,balanced:args.balanced,series:series.map(({meta,lag})=>({...meta,lag}))},rows,
    {candidateEconomies:economies.length,matched,completeEconomies,missingBySeries})
}
