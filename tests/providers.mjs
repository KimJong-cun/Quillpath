import assert from 'node:assert/strict'
import { chromium, expect } from 'playwright/test'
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
  const models=['test-model','second','gpt-6.2-sol','gpt-6.2-astra','codex-auto-review',...Array.from({length:7},(_,i)=>'model-'+i)]
  const limits={'test-model':128000,second:64000,'model-5':'32768','model-6':131072}
  const contextWindow=page.getByLabel('模型上下文窗口',{exact:true})
  await expect(contextWindow).toHaveAttribute('placeholder','500000')
  await page.route('https://provider.example/v1/models',route=>route.fulfill({json:{
    data:models.map(id=>({id,context_length:limits[id]})),
  }}))
  await page.getByRole('button',{name:'获取模型'}).click()
  await page.getByText('已加载 12 个模型').waitFor()
  const choices=page.getByLabel('已加载的模型')
  assert.equal(await choices.locator('option').count(),12)
  for (const model of models) {
    await choices.selectOption(model)
    await expect(contextWindow).toHaveAttribute('placeholder','500000')
  }
  await choices.selectOption('model-6')
  await page.getByRole('button',{name:'保存并启用'}).click()
  await page.evaluate(()=>{
    const key='eiagent.providers.v1'
    const config=JSON.parse(localStorage.getItem(key))
    config.profiles[0].contextWindows={'model-6':131072}
    config.profiles[0].options={second:{history:0}}
    localStorage.setItem(key,JSON.stringify(config))
  })
  await page.reload()
  assert.equal(await page.getByLabel('聊天模型').inputValue(),'model-6')
  assert.equal(await page.locator('.modelControls label').count(),0)
  assert.equal(await page.getByLabel('思考等级').locator('option:checked').innerText(),'思考等级')
  const ring=page.getByRole('button',{name:'上下文用量',exact:true})
  const contextDetail=page.getByRole('group',{name:'上下文用量详情',exact:true})
  const history=page.getByLabel('历史上下文（字符）',{exact:true})
  await expect(history).toHaveCount(0)
  await ring.click()
  await expect(contextDetail).toContainText(/\/ 500,?000 token/)
  await page.keyboard.press('Escape')
  await page.getByLabel('聊天模型').selectOption('model-5')
  await ring.click()
  await expect(contextDetail).toContainText(/\/ 500,?000 token/)
  await page.keyboard.press('Escape')
  await page.getByLabel('聊天模型').selectOption('second')
  await page.getByLabel('思考等级').selectOption('high')
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await expect(history).toHaveCount(0)
  await expect(contextWindow).toHaveAttribute('placeholder','500000')
  await contextWindow.fill('80000')
  await page.getByRole('button',{name:'保存并启用'}).click()
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('test-only'))
  await page.getByRole('button',{name:'新建任务',exact:true}).click()
  let replies=0
  await page.route('https://provider.example/v1/chat/completions',async route=>{
    assert.equal(route.request().headers().authorization,'Bearer test-only')
    assert.equal(route.request().postDataJSON().model,'second')
    assert.equal(route.request().postDataJSON().reasoning_effort,'high')
    const {messages}=route.request().postDataJSON()
    assert.deepEqual(messages[0],{role:'system',content:'使用中文回答'})
    assert.deepEqual(messages[1],{role:'user',content:'测试请求'})
    if(replies++===0)assert.equal(messages.length,2)
    else{
      assert.equal(messages.length,4)
      assert.equal(messages[2].role,'assistant')
      assert.ok(messages[2].content.includes('测试服务回复成功'))
      assert.deepEqual(messages[3],{role:'user',content:'继续测试'})
    }
    await route.fulfill({json:{choices:[{message:{reasoning_content:'检查测试请求',content:'** 《论文标题》 **\n中文译名\n\n- 测试服务回复成功\n\nhttps://example.org/'}}]}})
  })
  await page.getByLabel('消息',{exact:true}).fill('测试请求')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await page.getByText('测试服务回复成功',{exact:true}).waitFor()
  await page.locator('summary').filter({hasText:/^思考$/}).click()
  await expect(page.getByText('检查测试请求',{exact:true})).toBeVisible()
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
  await expect(contextWindow).toHaveValue('80000')
  await page.getByRole('button',{name:'保存并启用'}).click()
  await page.unroute('https://provider.example/v1/chat/completions')
  const original='需要保留的研究背景。'.repeat(220)
  const summary='任务摘要：保留研究背景与已确定的分析方法。'
  const editor=page.getByRole('textbox',{name:'消息',exact:true})
  const send=page.getByRole('button',{name:'发送',exact:true})
  const compact=page.getByRole('button',{name:'压缩上下文',exact:true})
  let compactions=0
  await page.route('https://provider.example/v1/chat/completions',async route=>{
    const body=route.request().postDataJSON()
    if (JSON.stringify(body.messages).includes('压缩会话历史')) {
      assert.ok(!body.tools)
      if(compactions<2)assert.ok(JSON.stringify(body.messages).includes(original))
      else{
        assert.ok(JSON.stringify(body.messages).includes(summary))
        assert.ok(!JSON.stringify(body.messages).includes('/compact'))
      }
      if (++compactions===1) return route.fulfill({status:503})
      return route.fulfill({json:{choices:[{message:{content:summary}}]}})
    }
    const last=body.messages.at(-1).content
    if (last==='压缩后的问题') {
      assert.ok(body.messages.some(message=>message.content.includes(summary)))
      assert.ok(!JSON.stringify(body.messages).includes(original))
    }
    await route.fulfill({json:{choices:[{message:{content:'上下文测试回复'}}],usage:{prompt_tokens:3000,completion_tokens:40,total_tokens:3040}}})
  })
  await editor.fill(original)
  await send.click()
  await page.getByText('上下文测试回复',{exact:true}).waitFor()
  await editor.fill('保留输入草稿')
  await ring.click()
  await expect(contextDetail).toContainText(/\/ 80,?000 token/)
  await expect(contextDetail).toContainText(/已用.*3,?040/)
  const before=await contextDetail.getByTestId('context-remaining').innerText()
  if (process.env.EIAGENT_CONTEXT_SCREENSHOT) {
    await page.setViewportSize({width:900,height:700})
    await page.screenshot({path:process.env.EIAGENT_CONTEXT_SCREENSHOT})
  }
  await compact.click()
  await expect(page.getByRole('alert')).toContainText('HTTP 503')
  await expect(editor).toHaveValue('保留输入草稿')
  await ring.click()
  await compact.click()
  await expect(page.getByRole('status').filter({hasText:'上下文已压缩'})).toBeVisible()
  await expect(editor).toHaveValue('保留输入草稿')
  await ring.click()
  const after=await contextDetail.getByTestId('context-remaining').innerText()
  assert.ok(Number(after.replace(/\D/g,''))>Number(before.replace(/\D/g,'')))
  await page.keyboard.press('Escape')
  await editor.fill('压缩后的问题')
  await send.click()
  await expect(page.getByText('上下文测试回复',{exact:true})).toHaveCount(2)
  await expect(page.getByText(original,{exact:true})).toBeVisible()
  await editor.fill('/compact')
  await send.click()
  await expect(editor).toHaveValue('')
  assert.equal(compactions,3)
  await expect(page.getByText('/compact',{exact:true})).toHaveCount(0)

  await page.getByRole('button',{name:'设置',exact:true}).click()
  await page.getByRole('button',{name:'获取模型'}).click()
  await page.getByText('已加载 12 个模型').waitFor()
  await expect(contextWindow).toHaveValue('80000')
  await contextWindow.fill('')
  await page.getByRole('button',{name:'保存并启用'}).click()
  await page.reload()
  await ring.click()
  await expect(contextDetail).toContainText(/\/ 500,?000 token/)
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await expect(contextWindow).toHaveValue('')
  await choices.selectOption('model-6')
  await expect(contextWindow).toHaveAttribute('placeholder','500000')
  await page.getByLabel('API 基础地址').fill('https://another.example/v1')
  await expect(contextWindow).toHaveAttribute('placeholder','500000')
  await page.getByRole('button',{name:'添加供应商'}).click()
  await page.getByRole('button',{name:'OpenAI',exact:true}).click()
  assert.equal(await page.getByLabel('API 基础地址').inputValue(),'https://api.openai.com/v1')
  assert.equal(await page.getByLabel('API 密钥').inputValue(),'')
  console.log('Provider setup, reload and chat passed')
} finally {await browser.close()}




