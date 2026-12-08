import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'})
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:5173')
  await page.getByRole('button',{name:'设置',exact:true}).click()
  for(const [label,value] of [['供应商名称','测试服务'],['API 基础地址','https://provider.example/v1'],['模型 ID','test-model'],['API 密钥','test-only']]){
    await page.getByLabel(label,{exact:true}).fill(value)
  }
  await page.getByLabel('配置备注').fill('研究任务')
  await page.getByLabel('系统提示词').fill('使用中文回答')
  const models=['test-model','second',...Array.from({length:7},(_,i)=>'model-'+i)]
  let limits={'test-model':128000,second:64000,'model-5':'32768','model-6':131072}
  await page.route('https://provider.example/v1/models',route=>route.fulfill({json:{
    data:models.map(id=>({id,context_length:limits[id]})),
  }}))
  await page.getByRole('button',{name:'获取模型'}).click()
  await page.getByText('已加载 9 个模型').waitFor()
  const choices=page.getByLabel('已加载的模型')
  const contextWindow=page.getByLabel('模型上下文窗口',{exact:true})
  assert.equal(await choices.locator('option').count(),9)
  assert.match(await contextWindow.innerText(),/128,?000 tokens/)
  for(const id of ['model-4','model-5']){
    await choices.selectOption(id)
    assert.equal(await contextWindow.innerText(),'未知')
  }
  await choices.selectOption('model-6')
  assert.match(await contextWindow.innerText(),/131,?072 tokens/)
  await page.getByRole('button',{name:'保存并启用'}).click()
  await page.reload()
  assert.equal(await page.getByLabel('聊天模型').inputValue(),'model-6')
  assert.equal(await page.locator('.modelControls label').count(),0)
  assert.equal(await page.getByLabel('思考等级').locator('option:checked').innerText(),'思考等级')
  assert.equal(await page.getByLabel('历史上下文（字符）').getAttribute('placeholder'),'历史上下文（字符）')
  assert.match(await contextWindow.innerText(),/131,?072 tokens/)
  assert.equal(await page.locator('.modelChoice').filter({has:page.getByLabel('聊天模型')})
    .getByLabel('模型上下文窗口',{exact:true}).count(),1)
  await page.getByLabel('聊天模型').selectOption('model-5')
  assert.equal(await contextWindow.count(),0)
  await page.getByLabel('聊天模型').selectOption('second')
  assert.match(await contextWindow.innerText(),/64,?000 tokens/)
  await page.getByLabel('思考等级').selectOption('high')
  await page.getByLabel('历史上下文（字符）').fill('1')
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('test-only'))
  let replies=0
  await page.route('https://provider.example/v1/chat/completions',async route=>{
    assert.equal(route.request().headers().authorization,'Bearer test-only')
    assert.equal(route.request().postDataJSON().model,'second')
    assert.equal(route.request().postDataJSON().reasoning_effort,'high')
    assert.equal(route.request().postDataJSON().messages.length,2)
    assert.deepEqual(route.request().postDataJSON().messages[0],{role:'system',content:'使用中文回答'})
    const request=replies++?'继续测试':'测试请求'
    assert.deepEqual(route.request().postDataJSON().messages[1],{role:'user',content:request})
    await route.fulfill({json:{choices:[{message:{content:'** 《论文标题》 **\n中文译名\n\n- 测试服务回复成功\n\nhttps://example.org/'}}]}})
  })
  await page.getByLabel('消息',{exact:true}).fill('测试请求')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await page.getByText('测试服务回复成功',{exact:true}).waitFor()
  await page.locator('.reply strong').filter({hasText:'《论文标题》'}).waitFor()
  assert.equal(await page.locator('.reply li').last().innerText(),'测试服务回复成功')
  assert.equal(await page.locator('.reply a').last().getAttribute('href'),'https://example.org/')
  await page.getByLabel('消息',{exact:true}).fill('继续测试')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await page.getByText('测试服务回复成功',{exact:true}).nth(1).waitFor()
  assert.equal(replies,2)

  await page.locator('.reply a').last().click()
  await page.locator('iframe[src="https://example.org/"]').waitFor()
  assert.equal(page.context().pages().length,1)
  assert.equal(page.url(),'http://127.0.0.1:5173/')
  await page.getByRole('button',{name:'设置',exact:true}).click()
  assert.equal(await page.getByLabel('配置备注').inputValue(),'研究任务')
  const settingsWindow=page.getByRole('dialog').getByLabel('模型上下文窗口',{exact:true})
  assert.match(await settingsWindow.innerText(),/64,?000 tokens/)
  limits={...limits,second:0}
  await page.getByRole('button',{name:'获取模型'}).click()
  await page.getByText('已加载 9 个模型').waitFor()
  assert.equal(await settingsWindow.innerText(),'未知')
  await choices.selectOption('model-6')
  assert.match(await settingsWindow.innerText(),/131,?072 tokens/)
  await page.getByLabel('API 基础地址').fill('https://another.example/v1')
  assert.equal(await settingsWindow.innerText(),'未知')
  await page.getByRole('button',{name:'添加供应商'}).click()
  await page.getByRole('button',{name:'OpenAI',exact:true}).click()
  assert.equal(await page.getByLabel('API 基础地址').inputValue(),'https://api.openai.com/v1')
  assert.equal(await page.getByLabel('API 密钥').inputValue(),'')
  console.log('Provider setup, reload and chat passed')
} finally {await browser.close()}




