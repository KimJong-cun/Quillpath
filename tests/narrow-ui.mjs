import {chromium,expect} from 'playwright/test'
import {preview} from 'vite'
const server=await preview({preview:{host:'127.0.0.1',port:4196,open:false}})
const browser=await chromium.launch({channel:'msedge'})
try{
  const page=await browser.newPage({viewport:{width:460,height:840}})
  await page.addInitScript(()=>{
    localStorage.setItem('eiagent.layout.visibility','[true,true,false]')
    localStorage.setItem('eiagent.layout.widths','{"110":[12,88]}')
  })
  await page.goto(server.resolvedUrls.local[0])
  await expect(page.locator('.chat')).toBeVisible()
  await expect(page.locator('aside')).toBeHidden()
  await page.getByRole('button',{name:'切换到文件栏'}).click()
  await expect(page.locator('aside')).toBeVisible()
  await page.getByRole('button',{name:'切换到对话栏'}).click()
  await expect(page.locator('.chat')).toBeVisible()
  await page.setViewportSize({width:1100,height:800})
  await expect.poll(async()=> (await page.locator('aside').boundingBox())?.width).toBeGreaterThanOrEqual(200)
  await expect(page.locator('aside')).toHaveCSS('width',/2[01]\d(\.\d+)?px/)
  await page.setViewportSize({width:320,height:660})
  await expect(page.locator('.paneTabs')).toBeVisible()
  await expect(page.getByRole('button',{name:'设置',exact:true})).toBeInViewport()
  await expect(page.locator('.composer')).toBeInViewport()
  console.log('narrow layout passed')
}finally{await browser.close();server.httpServer.close()}
