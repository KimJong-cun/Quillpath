import {chromium,expect} from 'playwright/test'
import {preview} from 'vite'
const server=await preview({preview:{host:'127.0.0.1',port:4199,open:false}})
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
    let n=0
    const original=window.fetch
    window.fetch=async(url,init)=>{
      if(!String(url).endsWith('/chat/completions'))return original(url,init)
      const step=++n
      if(step===2||step===3)return new Response(new ReadableStream({start(controller){
        const send=content=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n'))
        send(step===2?'子任务首段\n\n### 预定控制变量\n\n|控制项|定义|\n|---|---|\n|投资强度|固定资产|\n\n**样本**':'主任务首段')
        window[step===2?'finishChild':'finishRoot']=()=>{
          send('继续输出')
          controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
          controller.close()
        }
      }}),{headers:{'Content-Type':'text/event-stream'}})
      const delta=step===1?{tool_calls:[{index:0,id:'a',type:'function',function:{name:'spawn_agent',arguments:JSON.stringify({task:'实验设计',execution:'sync'})}}]}:{content:'方案完成'}
      const data={choices:[{delta,finish_reason:step===1?'tool_calls':'stop'}]}
      return new Response(`data: ${JSON.stringify(data)}\n\ndata: [DONE]\n\n`,{headers:{'Content-Type':'text/event-stream'}})
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.getByLabel('消息',{exact:true}).fill('设计实验')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  const card=page.locator('.agentCard').first()
  await expect(card).toBeVisible()
  await card.locator('summary').first().press('Enter')
  await expect(card.getByText('停止子任务')).toBeVisible()
  await card.getByText('查看详情').click()
  const panel=page.locator('.agentDetail')
  await expect(panel).toContainText('实验设计')
  await expect(panel).toContainText('子任务首段')
  await expect(panel.getByRole('heading',{name:'预定控制变量'})).toBeVisible()
  await expect(panel.getByRole('cell',{name:'固定资产'})).toBeVisible()
  await expect(panel.locator('strong').filter({hasText:'样本'})).toBeVisible()
  const tabs=page.getByRole('navigation',{name:'右栏视图'})
  await tabs.getByText('预览',{exact:true}).click()
  await expect(page.getByLabel('网页地址')).toBeVisible()
  await tabs.getByText('子任务',{exact:true}).click()
  await expect(panel.getByRole('table')).toBeVisible()
  await page.evaluate(()=>window.finishChild())
  await expect(page.getByText('主任务首段',{exact:true})).toBeVisible()
  await page.evaluate(()=>window.finishRoot())
  await expect(page.getByText('主任务首段继续输出',{exact:true})).toBeVisible()
  await expect(panel).toContainText('已完成')
  await expect(panel.getByRole('table')).toBeVisible()
  for(const name of ['上下文','执行记录','成果','概览'])await panel.getByRole('button',{name,exact:true}).click()
  await tabs.getByText('预览',{exact:true}).click()
  await expect(panel).toHaveCount(0)
  await expect(card).not.toContainText('正在执行')
  await expect(card).not.toContainText('已验收')
  for(const [theme,width] of [['warm',1320],['night',760],['white',375]]){
    await page.setViewportSize({width,height:800})
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme)
    await card.getByText('查看详情').click()
    await expect(panel).toBeVisible()
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    if(process.env.CARD_PREVIEW)await page.screenshot({path:`.math-review/detail-${theme}.png`})
    if(await page.getByLabel('关闭子任务详情').isVisible())await page.getByLabel('关闭子任务详情').click()
    else await tabs.getByText('预览',{exact:true}).click()
  }
  console.log('PASS agent card and detail')
}finally{await browser.close();server.httpServer.close()}
