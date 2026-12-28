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
  await page.getByRole('button',{name:'取消',exact:true}).click()
  await assert.rejects(readFile(join(dir,'.eiagent/workspace.json')),{code:'ENOENT'})
  await page.getByRole('button',{name:'选择工作空间'}).click()
  await page.locator('.projectDialog select').selectOption('ei')
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await page.getByRole('button',{name:'新建任务'}).click()
  await page.getByLabel('权限模式').selectOption('全部同意')
  const send=page.getByRole('button',{name:'发送',exact:true})

  await mkdir(join(dir,'甲'))
  await mkdir(join(dir,'乙'))
  await writeFile(join(dir,'甲','论文.md'),'指定稿 速度从 10 提升到 99')
  await writeFile(join(dir,'乙','论文.md'),'无关稿件')
  await writeFile(join(dir,'表.csv'),'指标,结果\nspeed,15')

  const figures=['转子磁通分布','转子绕组拓扑','速度折线图','误差柱状图'].map((caption,i)=>({
    path:'论文图表/fig'+(i+1)+'.png',caption,section:2,source:i<2?'甲/论文.md':'表.csv',
    specialty:i===0?'转子气隙磁通与磁极位置的对应关系':i===1?'绕组槽位与相序的电气连接':''
  }))
  await mkdir(join(dir,'论文图表'),{recursive:true})
  for(const [i,fig] of figures.entries()){
    const png=await page.evaluate(i=>{
      const canvas=document.createElement('canvas')
      const ctx=canvas.getContext('2d')
      ctx.fillRect(0,0,10+i,50)
      return canvas.toDataURL().split(',')[1]
    },i)
    await writeFile(join(dir,fig.path),Buffer.from(png,'base64'))
  }
  let models=0,writes=0,searches=0,offline=false,empty=false
  const work={DOI:'10.1000/a',title:['Speed metrics']}
  await page.route('https://api.crossref.org/**',async route=>{
    if(offline)return route.abort()
    if(empty)return route.fulfill({json:{message:{items:[]}}})
    const url=new URL(route.request().url())
    if(url.search){
      searches++
      assert.equal(url.searchParams.get('query.title'),'speed')
    }
    await route.fulfill({json:{message:url.search?{items:[work,work,{...work,DOI:'10.1000/b'}]}:
      url.pathname.endsWith('b')?{DOI:'10.1000/b',title:['wrong title']}:work}})
  })
  let action={type:'paper',source:'甲/论文.md',results:'表.csv',goal:'研究速度变化，作者自评优秀'}
  let revision=0
  await page.route('https://example.test/v1/chat/completions',async route=>{
    const request=route.request().postDataJSON()
    if(request.tools?.some(t=>t.function.name==='propose_research_graph')){
      assert(JSON.stringify(request.messages).includes('四页双栏'))
      const nodes=[{id:'run',title:'研究任务 '+ ++revision,kind:'撰写与审稿',depends:[],action}]
      return route.fulfill({json:{choices:[{message:{role:'assistant',tool_calls:[{id:'proposal',type:'function',function:{name:'propose_research_graph',arguments:JSON.stringify({nodes})}}]}}]}})
    }
    const input=JSON.stringify(route.request().postDataJSON().messages)
    models++
    let result
    if(input.includes('[ARIS:ideas]')){
      assert(!input.includes('wrong title'))
      result={ideas:[{reference:'R1',difference:'分组实验',hypothesis:'小样本误差降低',falsifier:'若误差未下降则否定'}]}
    }else if(input.includes('[ARIS:plan]'))result={outline:'计划',figures:['表1']}
    else if(input.includes('[ARIS:review]'))result={accepted:true,specialtyFigures:[1,2],issues:[]}
    else{
      writes++
      result={title:'研究',sections:[{heading:'方法',text:'已有方法 [R1]',sources:['甲/论文.md']},
        {heading:'结果',text:writes===1?'显著提升至15 [R9]':'速度为15，见图1、图2、图3和图4。',sources:['表.csv']}],
        illustrations:figures,figures:['表1 表.csv'],claims:[{value:'15',row:2,column:2}],missing:[]}
    }
    await route.fulfill({json:{choices:[{message:{content:JSON.stringify(result)}}]}})
  })
  async function command(input){
    action=input
    const text='请规划'+input.type
    await page.getByLabel('消息',{exact:true}).fill(text)
    await send.click()
    await send.waitFor({timeout:20000})
    await page.getByRole('button',{name:'确认方案并执行'}).click()
    await send.waitFor({timeout:20000})
    const body=await page.locator('.reply').last().innerText()
    console.log(body.slice(-450))
    return body
  }
  const experiment=await command({type:'experiment',seed:42})
  assert.match(experiment,/1\.200499/)
  assert.match(experiment,/0\.012086/)
  assert.equal(models,0)
  const report=await command({type:'research',query:'speed'})
  assert.match(report,/Speed metrics/)
  assert.match(report,/若误差未下降则否定/)
  assert.match(report,/标题不匹配/)
  assert.equal(models,1)
  const body=await command({type:'paper',source:'甲/论文.md',results:'表.csv',goal:'速度研究',query:'speed'})
  assert.equal(writes,2)
  assert.match(body,/基线/)
  assert.equal(searches,2)
  const review=page.getByRole('region',{name:'待审文件改动'})
  await expect.poll(()=>readFile(join(dir,'交付文档','论文-初稿.md'),'utf8').catch(()=>'' )).toContain('Speed metrics')
  await expect(review).toHaveCount(0)
  const draft=await readFile(join(dir,'交付文档','论文-初稿.md'),'utf8')
  assert.match(draft,/Speed metrics/)
  assert.match(draft,/10\.1000\/a/)
  assert.doesNotMatch(draft,/10\.1000\/b|R9/)
  const prior=models
  offline=true
  assert.match(await command({type:'research',query:'speed'}),/未完成检索/)
  offline=false
  empty=true
  assert.match(await command({type:'research',query:'speed'}),/零结果/)
  assert.equal(models,prior)
  await page.getByLabel('权限模式').selectOption('只读')
  await page.getByLabel('消息',{exact:true}).fill('只读讨论')
  await send.click()
  await send.waitFor({timeout:20000})
  await expect(page.getByRole('button',{name:'确认方案并执行'})).toHaveCount(0)
  assert.equal(models,prior)
  const original=JSON.parse(await readFile(join(dir,'.eiagent/workspace.json'),'utf8'))
  for(const mode of ['general','journal','ei']){
    await page.locator('button.local').click()
    await page.locator('.projectDialog select').selectOption(mode)
    await page.getByRole('button',{name:'保存工作空间'}).click()
    await expect(page.locator('.projectDialog')).toHaveCount(0)
    const config=JSON.parse(await readFile(join(dir,'.eiagent/workspace.json'),'utf8'))
    assert.equal(config.mode,mode)
    assert.equal(config.id,original.id)
    await expect(page.getByRole('button',{name:'科研图谱',exact:true})).toHaveCount(mode==='general'?0:1)
  }
  console.log('PASS experiment, screened literature, falsifiable ideas and evidence-gated delivery')
}finally{await app.close();await rm(temp,{recursive:true,force:true,maxRetries:5})}
