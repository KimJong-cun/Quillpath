import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const root=await mkdtemp(join(tmpdir(),'quill-alert-'))
let app
try{
  app=await _electron.launch({args:['desktop/main.mjs','--user-data-dir='+root],timeout:20000})
  const page=await app.firstWindow()
  page.setDefaultTimeout(5000)
  await app.evaluate(({Notification,shell})=>{
    globalThis.events=[]
    Notification.prototype.show=function(){globalThis.events.push([this.title,this.silent])}
    shell.beep=()=>globalThis.events.push('sound')
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const settings=async()=>{await button('设置').click();await button('通用').click()}
  const toast=page.getByLabel('Windows 通知',{exact:true})
  const sound=page.getByLabel('任务提示音',{exact:true})
  await settings()
  await expect(toast).toBeChecked();await expect(sound).toBeChecked()
  await button('关闭设置').click()
  await button('配置模型').click()
  for(const [name,value] of Object.entries({'供应商名称':'Alert','API 基础地址':'http://127.0.0.1:39182/v1','模型 ID':'test','API 密钥':'test'}))await page.getByLabel(name,{exact:true}).fill(value)
  await button('保存并启用').click();await button('关闭设置').click()
  let fail=false
  await page.route('http://127.0.0.1:39182/**',route=>route.fulfill(fail?{status:400,json:{error:{message:'test'}}}:{json:{choices:[{message:{content:'完成'}}]}}))
  async function send(expected){
    await page.getByRole('textbox',{name:'消息',exact:true}).fill('测试')
    await button('发送').click();await expect(button('发送')).toBeVisible()
    assert.deepEqual(await app.evaluate(()=>globalThis.events.splice(0)),expected)
  }
  await send([['任务已完成',true],'sound'])
  await settings();await sound.uncheck();await button('关闭设置').click()
  fail=true
  await send([['任务执行失败',true]])
  await settings();await toast.uncheck();await sound.check();await button('关闭设置').click()
  fail=false
  await send(['sound'])
  await settings();await sound.uncheck();await button('关闭设置').click()
  await page.reload();await settings();await expect(toast).not.toBeChecked();await expect(sound).not.toBeChecked();await button('关闭设置').click()
  await send([])
  console.log('Windows task alerts: completion, failure, independent controls and persistence passed')
}finally{await app?.close();await rm(root,{recursive:true,force:true,maxRetries:3})}
