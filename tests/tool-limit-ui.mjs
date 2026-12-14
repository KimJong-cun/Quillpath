import {preview} from 'vite'
import {chromium,expect} from 'playwright/test'
const server=await preview({preview:{port:42135,host:'127.0.0.1',strictPort:true,open:false}})
let browser
try{
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.goto('http://127.0.0.1:42135')
  const settings=page.getByRole('button',{name:'设置',exact:true})
  await settings.click()
  for(const [label,value] of [['供应商名称','测试服务'],['API 基础地址','https://provider.example/v1'],['模型 ID','test-model'],['API 密钥','test-only']]){
    await page.getByLabel(label,{exact:true}).fill(value)
  }
  const field=page.getByLabel('单轮工具调用上限',{exact:true})
  const seconds=page.getByLabel('请求超时（秒）',{exact:true})
  await expect(seconds).toHaveAttribute('placeholder','300')
  for(const value of ['29','31.5','1801']){
    await seconds.fill(value)
    expect(await seconds.evaluate(el=>el.validity.valid)).toBe(false)
  }
  const save=page.getByRole('button',{name:'保存并启用'})
  await expect(field).toHaveAttribute('placeholder','16')
  for(const value of ['0','1.5','257']){
    await field.fill(value)
    expect(await field.evaluate(el=>el.validity.valid)).toBe(false)
  }
  for(const value of ['32','']){
    await field.fill(value)
    await seconds.fill(value?'420':'')
    await save.click()
    await expect(field).not.toBeVisible()
    await page.reload()
    await settings.click()
    await expect(field).toHaveValue(value)
    await expect(seconds).toHaveValue(value?'420':'')
  }
  console.log('PASS UI invalid, save 32, reload, clear, reload default')
}finally{await browser?.close();await server.close()}
