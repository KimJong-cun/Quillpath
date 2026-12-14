import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
if(process.argv[2]){
 const s=readFileSync(process.argv[2]+'/main.tsx','utf8')
 const top=s.split('<header className="bar">')[1].split('</header>')[0].includes('文档迭代')
 const menu=s.split('id="file-actions"')[1].split('</div>')[0].includes('文档迭代')
 console.log({top,menu})
 assert(!top&&menu)
}else{
 const browser=await chromium.launch({channel:'msedge'})
 try{
 const page=await browser.newPage()
 page.setDefaultTimeout(4000)
 await page.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='localhost'?r.fulfill({path:'dist'+u.pathname}):r.abort()})
 await page.goto('http://localhost/index.html')
 await page.getByRole('button',{name:'文件',exact:true}).click()
 assert.equal(await page.locator('header.bar').getByText('文档迭代').count(),0)
 await page.locator('#file-actions').getByText('文档迭代').click()
 await page.getByRole('dialog',{name:'文档迭代'}).waitFor()
 console.log('PASS top absent, menu opens dialog')
 }finally{await browser.close()}
}
