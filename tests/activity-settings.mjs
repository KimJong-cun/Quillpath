import {chromium,expect} from 'playwright/test'
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 await page.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='localhost'?r.fulfill({path:'dist'+u.pathname}):r.abort()})
 await page.goto('http://localhost/index.html')
 async function open(){
   for(const name of ['设置','通用'])await page.getByRole('button',{name,exact:true}).click()
 }
 await open()
 const group=page.getByRole('group',{name:'任务过程显示项'})
 const checked=()=>group.locator('input:checked')
 await expect(checked()).toHaveCount(2)
 await group.getByLabel('↑ 上传').check()
 await group.getByLabel('默认展开任务过程').check()
 await page.reload()
 await open()
 await expect(checked()).toHaveCount(4)
 await group.getByText('恢复默认显示').click()
 await expect(checked()).toHaveCount(2)
 await group.screenshot({path:'.flow1213/fields.png'})
 console.log('PASS default, check, reload, reset')
}finally{await browser.close()}
