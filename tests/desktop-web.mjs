import {_electron} from 'playwright'
const app=await _electron.launch({args:['desktop/main.mjs'],timeout:20000})
try{
 const page=await app.firstWindow()
 const url='https://pubmed.ncbi.nlm.nih.gov/?term=sleep+intervention+randomized+controlled+trial'
 await page.getByLabel('网页地址').fill(url)
 await page.getByLabel('网页地址').press('Enter')
 const guest=page.locator('webview')
 await guest.waitFor()
 await page.waitForFunction(async()=>{try{return await document.querySelector('webview').executeJavaScript("document.querySelectorAll('.docsum-title').length>1 && document.styleSheets.length>0")}catch{return false}},{},{timeout:30000})
 console.log(await guest.evaluate(v=>v.executeJavaScript("JSON.stringify({results:document.querySelectorAll('.docsum-title').length,styles:document.styleSheets.length})")))
 await guest.evaluate(v=>v.executeJavaScript("setTimeout(()=>document.querySelector('.docsum-title').click(),0); true"))
 await page.waitForFunction(()=>/pubmed.ncbi.nlm.nih.gov\/[0-9]+/.test(document.querySelector('webview').getURL()),null,{timeout:30000})
 console.log('Internal navigation passed')
}finally{await app.close()}


