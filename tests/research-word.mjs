import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
const temp=await mkdtemp(join(tmpdir(),'ei-delivery-'))
const dir=join(temp,'work')
await mkdir(dir)
await writeFile(join(dir,'草稿.md'),'初稿')
const app=await _electron.launch({args:['desktop/main.mjs','--user-data-dir='+join(temp,'profile')],timeout:20000})
try{
  const page=await app.firstWindow()
  page.setDefaultTimeout(8000)
  await page.getByRole('button',{name:'配置模型'}).click()
  for(const [label,value] of Object.entries({'供应商名称':'test','API 基础地址':'https://example.test/v1','模型 ID':'mock','API 密钥':'mock'}))
    await page.getByLabel(label,{exact:true}).fill(value)
  await page.getByRole('button',{name:'保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText:'供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button',{name:'关闭设置'}).click()
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},dir)
  await page.getByRole('button',{name:'选择工作空间'}).click()
  await page.locator('.projectDialog select').selectOption('ei')
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await page.getByRole('button',{name:'新建任务'}).click()
  await expect(page.getByLabel('权限模式')).toHaveCount(0)
  const send=page.getByRole('button',{name:'发送',exact:true})

  const nodes=[{id:'make',title:'排版',kind:'排版与交付',depends:[],action:{type:'work',pages:2,goal:'生成两页论文'}},
    {id:'check',title:'核验',kind:'排版与交付',depends:['make'],action:{type:'review',goal:'检查实际正文'}}]
  let runs=0,checked=false
  await page.route('https://example.test/v1/chat/completions',async route=>{
    const {tools,messages}=route.request().postDataJSON()
    const call=(name,args)=>({tool_calls:[{id:'test'+runs,type:'function',function:{name,arguments:JSON.stringify(args)}}]})
    const input=JSON.stringify(messages)
    let reply
    if(tools?.some(t=>t.function.name==='propose_research_graph'))reply=call('propose_research_graph',{nodes})
    else if(input.includes('独立核对前置任务')){
      checked=input.includes('MEASURED_42')&&input.includes('已核对版本的稿件正文')
      reply={content:JSON.stringify({accepted:checked,reason:'checked'})}
    }else if(!runs||runs===1&&input.includes('实际 1 页')){
      runs++
      reply=call('run_program',{program:'python',args:['-c',`from pathlib import Path;from docx import Document;p=Path('交付文档/paper.docx');p.parent.mkdir(exist_ok=True);d=Document();d.add_paragraph('Test');${runs===2?"d.add_page_break();d.add_paragraph('MEASURED_42');":''}d.save(p)`],new_documents:['交付文档/paper.docx']})
    }else reply={content:'生成完毕'}
    await route.fulfill({json:{choices:[{message:{role:'assistant',...reply}}]}})
  })
  await page.getByLabel('消息',{exact:true}).fill('两页文稿')
  await send.click();await send.waitFor({timeout:20000})
  await page.getByRole('button',{name:'确认方案并执行'}).click();await send.waitFor({timeout:65000})
  console.log((await page.locator('.reply').last().innerText()).slice(-450))
  assert.equal(runs,2);assert.ok(checked)
  await expect.poll(()=>readFile(join(dir,'交付文档','paper.docx')).then(b=>b.length,()=>0)).toBeGreaterThan(0)
  console.log('PASS real Word 1 → 2 pages, review of verified text, automatic delivery')
}finally{await app.close();await rm(temp,{recursive:true,force:true})}
