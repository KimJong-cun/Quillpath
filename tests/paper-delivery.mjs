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
  let attempts=0,reviews=0,alwaysFail=false
  let action={type:'paper',source:'甲/论文.md',results:'表.csv',goal:'研究速度变化，作者自评优秀'}
  let revision=0
  await page.route('https://example.test/v1/chat/completions',async route=>{
    const body=route.request().postDataJSON()
    const request=route.request().postDataJSON()
    if(request.tools?.some(t=>t.function.name==='propose_research_graph')){
      assert(JSON.stringify(request.messages).includes('四页双栏'))
      const nodes=[{id:'run',title:'研究任务 '+ ++revision,kind:'撰写与审稿',depends:[],action}]
      return route.fulfill({json:{choices:[{message:{role:'assistant',tool_calls:[{id:'proposal',type:'function',function:{name:'propose_research_graph',arguments:JSON.stringify({nodes})}}]}}]}})
    }
    const input=JSON.stringify(body.messages)
    assert(!input.includes('无关稿件'))
    let result
    if(input.includes('[ARIS:plan]')){
      assert(input.includes('至少4张')&&input.includes('论文图表/fig4.png'))
      result={outline:'摘要与结果',figures:figures.map(f=>f.caption)}
    }
    else if(input.includes('[ARIS:review]')){
      reviews++
      assert(!input.includes('作者自评优秀'))
      const bad=alwaysFail||input.includes('结果为 99')
      result={accepted:!bad,specialtyFigures:[1,2],issues:bad?['表.csv 第2行是15，99不成立']:[]}
    }else{
      assert(input.includes('[ARIS:write]'))
      const v=++attempts===1?'99':'15'
      result={title:'路径研究',sections:[{heading:'摘要',text:'已有研究 [甲/论文.md]',sources:['甲/论文.md']},
        {heading:'结果',text:'结果为 '+v+'，见图1、图2、图3和图4。',sources:['表.csv']}],illustrations:attempts===1?figures.slice(0,3):figures,figures:['表1 速度（表.csv）'],claims:[{value:v,row:2,column:2}],missing:['复核排版页数']}
    }
    await route.fulfill({json:{choices:[{message:{content:JSON.stringify(result)}}]}})
  })
  const run=async()=>{
    await page.getByLabel('消息',{exact:true}).fill('请根据甲目录论文和结果表，研究速度变化，作者自评优秀')
    await send.click()
    await send.waitFor({timeout:30000})
    await page.getByRole('button',{name:'确认方案并执行'}).click()
    await send.waitFor({timeout:30000})
    console.log((await page.locator('.reply').last().innerText()).slice(-450))
  }
  const review=page.getByRole('region',{name:'待审文件改动'})
  await run()
  assert.equal(reviews,2)
  await expect(page.locator('.reply').last()).toContainText('第 2 行第 2 列')
  await expect(page.locator('.reply').last()).toContainText('99不成立')
  await expect.poll(()=>readFile(join(dir,'交付文档','论文-初稿.md'),'utf8').catch(()=>'' )).toContain('结果为 15')
  await expect(review).toHaveCount(0)
  const text=await readFile(join(dir,'交付文档','论文-初稿.md'),'utf8')
  assert.match(text,/结果为 15/)
  assert.match(text,/表1/)
  assert.equal(text.match(/!\[/g)?.length,4)
  assert(text.includes('../论文图表/fig2.png'))
  assert.doesNotMatch(text,/甲\/论文.md|表\.csv|待补证据|复核排版页数|数值出处|图表引用清单|第 2 行第 2 列/)
  await expect(page.locator('.reply').last()).toContainText('复核排版页数')
  assert.equal(await readFile(join(dir,'乙','论文.md'),'utf8'),'无关稿件')
  assert.match(await readFile(join(dir,'甲','论文.md'),'utf8'),/99/)
  await page.getByLabel('消息',{exact:true}).fill('请根据甲目录论文和结果表，再次核对')
  await send.click()
  await send.waitFor({timeout:30000})
    await page.getByRole('button',{name:'确认方案并执行'}).click()
    await send.waitFor({timeout:30000})
  await page.locator('.composerChanges > summary').click()
  await expect(review).toContainText('论文-初稿.md')
  await writeFile(join(dir,'甲','论文.md'),'用户最新修改')
  await review.getByRole('button',{name:'保留',exact:true}).click()
  await expect(page.getByRole('alert').filter({hasText:'研究材料版本冲突'})).toBeVisible()
  assert.equal(await readFile(join(dir,'交付文档','论文-初稿.md'),'utf8'),text)
  await review.getByRole('button',{name:'撤销',exact:true}).click()
  await expect(review).toHaveCount(0)
  const beforeFailure=reviews
  alwaysFail=true
  await run()
  assert.equal(reviews,beforeFailure+2)
  await expect(review).toHaveCount(0)
  await expect(page.locator('.reply').last()).toContainText('未通过')
  console.log('PASS selected manuscript, wrong value rejected, independent revision, acceptance and retry cap')
}finally{await app.close();await rm(temp,{recursive:true,force:true,maxRetries:5})}
