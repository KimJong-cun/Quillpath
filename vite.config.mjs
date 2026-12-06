import http from 'node:http'
import https from 'node:https'
import {lookup} from 'node:dns/promises'
import ipaddr from 'ipaddr.js'
import {loadBuffer} from 'cheerio'

async function readPublic(url,signal,redirects=0){
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)throw Error('仅支持公共网页的标准 HTTP/HTTPS 地址')
  const host=url.hostname.replace(/^\[|\]$/g,'')
  const {address,family}=await lookup(host)
  const ip=ipaddr.process(address)
  // Local DNS proxies can map HTTPS hostnames into the benchmark range.
  // TLS still authenticates the original hostname at the pinned address.
  const proxyDns=url.protocol==='https:'&&!ipaddr.isValid(host)&&ip.kind()==='ipv4'&&ip.match(ipaddr.parse('198.18.0.0'),15)
  if(ip.range()!=='unicast'&&!proxyDns)throw Error('此地址不属于公共网站')
  const client=url.protocol==='https:'?https:http
  const response=await new Promise((resolve,reject)=>{
    client.get(url,{signal,agent:false,family,autoSelectFamily:false,lookup:(_host,_opts,done)=>done(null,address,family)},resolve).on('error',reject)
  })
  const status=response.statusCode
  if(status>=300&&status<400&&response.headers.location){
    response.destroy()
    if(redirects>=5)throw Error('网站重定向次数过多')
    return readPublic(new URL(response.headers.location,url),signal,redirects+1)
  }
  if(status!==200){response.destroy();throw Error('来源网站返回 HTTP '+status)}
  const parts=[]
  let size=0
  for await(const chunk of response){
    size+=chunk.length
    if(size>24*1024*1024)throw Error('文件超过 24 MB 阅读上限')
    parts.push(chunk)
  }
  const bytes=Buffer.concat(parts)
  if(bytes.subarray(0,5).toString()==='%PDF-')return {type:'application/pdf',body:bytes}
  if(!/text\/html|application\/xhtml/i.test(response.headers['content-type']||''))throw Error('此链接未返回网页或 PDF')
  const $=loadBuffer(bytes)
  $('script,style,nav,footer,form,aside,noscript,[hidden]').remove()
  const title=$('title').first().text().trim()||url.hostname
  const root=$('article').first().length?$('article').first():$('main').first().length?$('main').first():$('body')
  const paragraphs=root.find('h1,h2,h3,p,li,pre').map((_,el)=>$(el).text().trim()).get().filter(Boolean)
  if(!paragraphs.length&&root.text().trim())paragraphs.push(root.text().trim())
  if(!paragraphs.length)throw Error('此页面未提供可读取的静态正文')
  return {type:'application/json',body:JSON.stringify({title,paragraphs})}
}
function install(server){
  server.middlewares.use('/api/web-reader',async(req,res)=>{
    try{
      if(req.method!=='GET'||req.headers['x-ei-reader']!=='1'||req.headers['sec-fetch-site']==='cross-site')throw Error('不支持此请求')
      const value=new URL(req.url,'http://localhost').searchParams.get('url')
      const result=await readPublic(new URL(value),AbortSignal.timeout(20000))
      res.setHeader('Content-Type',result.type)
      res.setHeader('Cache-Control','no-store')
      res.end(result.body)
    }catch(error){
      res.statusCode=422
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({error:error.message}))
    }
  })
}
export default {
  resolve:{dedupe:['diff','jszip']},
  optimizeDeps:{entries:['index.html']},
  plugins:[{name:'workspace-web-reader',configureServer:install,configurePreviewServer:install}],
}
