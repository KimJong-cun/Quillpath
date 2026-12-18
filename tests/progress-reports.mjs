import {chromium,expect} from 'playwright/test'
import {preview} from 'vite'
const server=await preview({preview:{host:'127.0.0.1',port:4198,open:false}})
const browser=await chromium.launch({channel:'msedge'})
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.clock.install()
  await page.addInitScript(()=>sessionStorage.setItem('eiagent.providers.v1.key.demo','test'))
  await page.addInitScript(()=>localStorage.setItem('eiagent.providers.v1',JSON.stringify({
    active:'demo',profiles:[{id:'demo',name:'demo',base:'https://provider.example/v1',model:'demo',key:'test-only',enabled:true}]
  })))
  await page.addInitScript(()=>{
    const original=window.fetch
    window.calls=[]
    window.fetch=async(url,init)=>{
      if(!String(url).endsWith('/chat/completions'))return original(url,init)
      const request=JSON.parse(init.body)
      window.calls.push(request)
      const stream=new ReadableStream({start(controller){
        const emit=value=>controller.enqueue(new TextEncoder().encode('data: '+(typeof value==='string'?value:JSON.stringify(value))+'\r\n\r\n'))
        const part=(delta,finish_reason=null)=>emit({choices:[{delta,finish_reason}]})
        init.signal.addEventListener('abort',()=>controller.error(init.signal.reason))
        if(window.calls.length===1){
          part({tool_calls:[{index:0,id:'call-1',type:'function',function:{name:'cl',arguments:'{'}}]})
          part({tool_calls:[{index:0,function:{name:'ock',arguments:'}'}}]},'tool_calls')
          emit('[DONE]')
          controller.close()
        }else{
          part({content:'第一段文字'})
          window.complete=()=>{
            part({content:'，第二段文字'},'stop')
            emit({choices:[],usage:{total_tokens:42}})
            emit('[DONE]')
            controller.close()
          }
        }
      }})
      return new Response(stream,{headers:{'Content-Type':'text/event-stream; charset=utf-8'}})
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.getByLabel('消息',{exact:true}).fill('检查资料')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.locator('.runMonitor')).toBeVisible()
  await page.getByRole('button',{name:'允许这一次'}).click()
  const reply=page.locator('.reply').last()
  await expect(reply).toContainText('第一段文字')
  await expect(page.getByRole('button',{name:'停止生成'})).toBeVisible()
  const requests=await page.evaluate(()=>window.calls)
  expect(requests.length).toBe(2)
  expect(requests.every(r=>r.stream===true&&r.tools.length>0)).toBe(true)
  expect(requests[1].messages.at(-1).tool_call_id).toBe('call-1')
  await page.clock.fastForward(65000)
  await expect(page.locator('.progressReport,.progressHistory')).toHaveCount(0)
  await page.evaluate(()=>window.complete())
  await expect(reply).toContainText('第一段文字，第二段文字')
  await expect(page.locator('.runMonitor')).toHaveCount(0)
  await page.getByLabel('消息',{exact:true}).fill('停止测试')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(reply).toContainText('第一段文字')
  await page.getByRole('button',{name:'停止生成'}).click()
  await expect(page.locator('.runMonitor')).toHaveCount(0)
  await expect(reply).toContainText('第一段文字')
  await expect(reply).not.toContainText('第二段文字')
  console.log('PASS streaming tools, progressive text, cancellation and disabled reports')
}finally{await browser.close();server.httpServer.close()}
