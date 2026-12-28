import {chromium,expect} from 'playwright/test'
import {preview} from 'vite'
import {mkdir} from 'node:fs/promises'
const server=await preview({preview:{host:'127.0.0.1',port:4197,open:false}})
const browser=await chromium.launch({channel:'msedge'})
try{
  const dir='release/workbench-polish'
  await mkdir(dir,{recursive:true})
  for(const [theme,width,scale] of [['warm',1280,1],['white',1440,1.25],['night',1024,1],['warm',360,1]]){
    const page=await browser.newPage({viewport:{width,height:800},deviceScaleFactor:scale})
    const button=name=>page.getByRole('button',{name,exact:true})
    await page.addInitScript(t=>localStorage.setItem("eiagent.theme",t),theme)
    await page.goto(server.resolvedUrls.local[0])
    const input=page.getByLabel('消息',{exact:true})
    await expect(input).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme)
    const shot=name=>page.screenshot({path:`${dir}/${width}-${name}.png`,scale:'css'})
    await shot('home')
    await expect(page.locator('.taskStart')).toBeVisible({timeout:1000})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button('添加 PDF').click()])
    await chooser.setFiles([])
    await button('快捷操作').click()
    await expect(input).toBeFocused()
    await expect(page.locator('.quickMenu')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.quickMenu')).toBeHidden()
    await input.fill('保留草稿')
    await expect(page.locator('.taskStart')).toHaveCount(0)
    await button('设置').click()
    await button('通用').click()
    await expect(button('关闭设置')).toBeInViewport()
    await shot('settings')
    await button('关闭设置').click()
    await expect(input).toHaveValue('保留草稿')
    await page.close()
    console.log('PASS',theme,width,scale)
  }
}finally{await browser.close();server.httpServer.close()}
