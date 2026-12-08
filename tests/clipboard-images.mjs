import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const data = await mkdtemp(join(tmpdir(), 'eiagent-clipboard-'))
const launch = () => _electron.launch({args:['desktop/main.mjs','--user-data-dir='+data],timeout:20_000})
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ZkAAAAASUVORK5CYII='
let app
try {
  app = await launch()
  let page = await app.firstWindow()
  await page.getByRole('button',{name:'配置模型'}).click()
  for (const [label,value] of [['供应商名称','视觉测试'],['API 基础地址','https://example.test/v1'],['模型 ID','vision'],['API 密钥','test']]) {
    await page.getByLabel(label,{exact:true}).fill(value)
  }
  await page.getByRole('button',{name:'保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText:'供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button',{name:'关闭设置'}).click()
  await page.getByRole('button',{name:'新建任务'}).click()

  const editor = () => page.getByLabel('消息',{exact:true})
  const draft = () => page.getByRole('group',{name:'待发送图片'})
  const draftImage = () => draft().getByRole('img',{name:/剪贴板图片/})
  const pasteImage = async () => {
    await editor().focus()
    if(process.env.EIAGENT_TEST_NATIVE_CLIPBOARD==='1'){
      await app.evaluate(({BrowserWindow,clipboard,nativeImage}, base64) => {
        clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(base64,'base64')))
        BrowserWindow.getAllWindows()[0].webContents.paste()
      },png)
      return
    }
    await editor().evaluate((element,base64)=>{
      const bytes=Uint8Array.from(atob(base64),character=>character.charCodeAt(0))
      const clipboard=new DataTransfer()
      clipboard.items.add(new File([bytes],'image.png',{type:'image/png'}))
      element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,bubbles:true,cancelable:true}))
    },png)
  }
  await pasteImage()
  await expect(draftImage()).toHaveJSProperty('naturalWidth',1)
  await draft().getByRole('button',{name:/移除/}).click()
  await expect(draft()).toHaveCount(0)
  await expect(page.getByRole('button',{name:'发送',exact:true})).toBeDisabled()

  await editor().fill('请识别这张图')
  await pasteImage()
  await expect(draftImage()).toBeVisible()
  let request
  const mock = async () => page.route('https://example.test/v1/chat/completions', async route=>{
    request=route.request().postDataJSON()
    await route.fulfill({json:{choices:[{message:{content:'已收到图片'}}]}})
  })
  await mock()
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('已收到图片',{exact:true})).toBeVisible()
  assert.deepEqual(request.messages.at(-1).content[0],{type:'text',text:'请识别这张图'})
  const payload = request.messages.at(-1).content[1]
  assert.equal(payload.type,'image_url')
  assert.match(payload.image_url.url,/^data:image\/png;base64,/)
  await expect(draft()).toHaveCount(0)
  await expect(page.locator('.messages .user').getByRole('img')).toHaveJSProperty('naturalWidth',1)
  await pasteImage()
  await expect(draftImage()).toBeVisible()
  await app.close()
  app=await launch()
  page=await app.firstWindow()
  await expect(page.locator('.messages .user').getByRole('img')).toHaveJSProperty('naturalWidth',1)
  await expect(draftImage()).toHaveJSProperty('naturalWidth',1)
  await draft().getByRole('button',{name:/移除/}).click()
  await mock()
  await editor().fill('图里还有什么？')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('已收到图片',{exact:true})).toHaveCount(2)
  assert.deepEqual(request.messages[0].content[1],payload)
  assert.equal(request.messages.at(-1).content,'图里还有什么？')
  await page.getByRole('button',{name:'新建任务'}).click()
  await pasteImage()
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('已收到图片',{exact:true})).toBeVisible()
  assert.deepEqual(request.messages.at(-1).content,[payload])
  console.log('Clipboard image paste, preview, model input and history passed')
} finally {
  await app?.close()
  await rm(data,{recursive:true,force:true})
}
