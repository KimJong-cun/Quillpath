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
  const preview = () => page.locator('.preview img.imagePreview')
  const openImage = async (thumbnail,width=1) => {
    await thumbnail.click()
    await expect(preview()).toBeVisible()
    await expect.poll(()=>preview().evaluate(img=>{
      const box=img.closest('.filePreview').getBoundingClientRect()
      const rect=img.getBoundingClientRect()
      return Math.max(Math.abs(rect.left+rect.right-box.left-box.right),Math.abs(rect.top+rect.bottom-box.top-box.bottom))
    })).toBeLessThanOrEqual(2)
    await expect(preview()).toHaveJSProperty('naturalWidth',width)
    await expect(preview()).toHaveAttribute('alt',await thumbnail.getAttribute('alt'))
  }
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
  await page.getByRole('button',{name:'关闭预览栏'}).click()
  await openImage(draftImage())
  await openImage(draftImage())
  await expect(page.locator('.preview [role=tab]')).toHaveCount(1)
  await draft().getByRole('button',{name:/移除/}).click()
  await expect(draft()).toHaveCount(0)
  await expect(preview()).toHaveCount(0)
  await expect(page.getByRole('button',{name:'发送',exact:true})).toBeDisabled()

  await editor().fill('请识别这张图')
  await pasteImage()
  await expect(draftImage()).toBeVisible()
  await openImage(draftImage())
  await expect(editor()).toHaveValue('请识别这张图')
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
  await expect(preview()).toBeVisible()
  await openImage(page.locator('.messages .user').getByRole('img'))
  const selectedTab = () => page.locator('.preview [role=tab][aria-selected=true]')
  const sentTab = await selectedTab().getAttribute('id')
  await pasteImage()
  await expect(draftImage()).toBeVisible()
  await openImage(draftImage())
  assert.notEqual(await selectedTab().getAttribute('id'),sentTab)
  await selectedTab().press('Delete')
  await expect(selectedTab()).toHaveAttribute('id',sentTab)
  await expect(preview()).toBeVisible()
  await app.close()
  app=await launch()
  page=await app.firstWindow()
  await expect(page.locator('.messages .user').getByRole('img')).toHaveJSProperty('naturalWidth',1)
  await expect(draftImage()).toHaveJSProperty('naturalWidth',1)
  await openImage(draftImage())
  await draft().getByRole('button',{name:/移除/}).click()
  await mock()
  await openImage(page.locator('.messages .user').getByRole('img'))
  await editor().fill('图里还有什么？')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('已收到图片',{exact:true})).toHaveCount(2)
  assert.deepEqual(request.messages.find(message=>message.role==='user').content[1],payload)
  assert.equal(request.messages.at(-1).content,'图里还有什么？')
  await page.getByRole('button',{name:'新建任务'}).click()
  await pasteImage()
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('已收到图片',{exact:true})).toBeVisible()
  assert.deepEqual(request.messages.at(-1).content,[payload])
  await editor().evaluate((el,base64)=>{
    const transfer=new DataTransfer()
    const bytes=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0))
    for(let i=0;i<12;i++)transfer.items.add(new File([bytes],i+'.png',{type:'image/png'}))
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}))
    el.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}))
  },png)
  await expect(draftImage()).toHaveCount(20)
  await expect(page.getByText(/最多添加 20 张/)).toBeVisible()
  await editor().fill('批量识别')
  await app.close()
  app=await launch()
  page=await app.firstWindow()
  await mock()
  await expect(draftImage()).toHaveCount(20)
  await expect(editor()).toHaveValue('批量识别')
  await editor().press('Enter')
  await expect(draft()).toHaveCount(0)
  await expect.poll(()=>request.messages.at(-1).content.length).toBe(21)
  assert.equal(request.messages.at(-1).content.filter(part=>part.type==='image_url').length,20)
  await page.getByRole('button',{name:'新建任务'}).click()
  let release
  const wait=new Promise(resolve=>{release=resolve})
  const api='https://example.test/v1/chat/completions'
  await page.route(api,async route=>{
    request=route.request().postDataJSON()
    if(request.messages.at(-1).content==='等待追加'){
      await wait
      return route.fulfill({json:{choices:[{message:{content:'初步结果'}}]}})
    }
    await route.fulfill({json:{choices:[{message:{content:'已合并图片'}}]}})
  })
  await editor().fill('等待追加')
  const pendingRequest=page.waitForRequest(api)
  await editor().press('Enter')
  await pendingRequest
  await editor().evaluate(async element=>{
    const canvas=document.createElement('canvas')
    canvas.width=2048
    canvas.height=1100
    const blob=await new Promise(resolve=>canvas.toBlob(resolve))
    const clipboard=new DataTransfer()
    clipboard.items.add(new File([blob],'wide.png',{type:'image/png'}))
    element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,bubbles:true,cancelable:true}))
  })
  await openImage(draftImage(),2048)
  await preview().dblclick()
  await expect(page.locator('.zoomReset')).toHaveText('100%')
  await preview().hover()
  await page.mouse.wheel(0,-100)
  await expect(page.locator('.zoomReset')).toHaveText('110%')
  await preview().dblclick()
  await expect(page.locator('.fileTools [aria-pressed=true]')).toHaveText('自动')
  await page.locator('.fileTools').getByRole('button',{name:'放大',exact:true}).click()
  assert.ok(await preview().evaluate(img=>{
    const box=img.closest('.filePreview')
    return box.scrollWidth>box.clientWidth && img.getBoundingClientRect().left>=box.getBoundingClientRect().left-1
  }))
  await page.locator('.fileTools').getByRole('button',{name:'自动'}).click()
  await editor().fill('补充截图')
  await editor().press('Enter')
  await expect(page.getByText('等待下一轮处理',{exact:true})).toBeVisible()
  release()
  await expect(page.getByText('已合并图片',{exact:true})).toBeVisible()
  assert.equal(request.messages.at(-1).content[0].text,'补充截图')
  assert.equal(request.messages.at(-1).content[1].type,'image_url')
  await openImage(page.locator('.followUp img'),2048)
  console.log('Clipboard, centered preview, zoom, follow-up input and history passed')
} finally {
  await app?.close()
  await rm(data,{recursive:true,force:true})
}
