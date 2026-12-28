import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]||'src'
const src=readFileSync(root+'/main.tsx','utf8')
const sidebar=src.slice(src.indexOf('const sidebar=<aside'),src.indexOf('</aside>',src.indexOf('const sidebar=<aside'))+8)
const result=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React,{Fragment} from 'react'
import {createRoot} from 'react-dom/client'
import {ChevronDown,ChevronRight,Folder,FolderOpen,Plus,Search,MessageSquare,Pencil,Trash2,RefreshCw,PanelLeftClose,X} from 'lucide-react'
import {WorkspaceTree} from './src/WorkspaceTree'
const children=['代码','交付文档','论文交付','论文原文','数据集','experiment','1.docx','任务书局部截图——基于深度学习.docx','model.docx'].map(name=>({name,kind:name.endsWith('docx')?'file':'directory'}))
const workspace={directory:{name:'遥感',importItems:true,values:()=>children}},labelsByProject=new Map([['temporary','临时对话'],['A','C:/Users/33088/Desktop/遥感'],['B','C:/Users/33088/Desktop/项目/很长的工作空间名称用于测试截断/论文修订']]),project='A',choosingWorkspace=false,importingWorkspace=false,workspaceReady=true,closeButton=()=><button><X/></button>,show=()=>{},chooseLabel='打开其他文件夹',createTask=()=>{},searchOpen=false,archiveView=false,archivedCount=0,index=0,visibleTasks=['工作流联调，只用 update_plan','帮我整理当时论文的内容'].map((name,i)=>({item:{id:i,name},i})),groupOf=()=>2,groupCounts=[0,0,2],taskStatus=()=>'',workspaceTreeVersion=0,workspaceReveal=undefined,workspaceImportKind='mixed',workspaceImportNotice='',memoryWarning='',workspaceError='',directory={}
function Rail(){
const temporary=false,workspaceMenu=React.useRef(null)
const [folder,setFolder]=React.useState(true)
const [tasksOpen,setTasksOpen]=React.useState(true)
const [importOpen,setImportOpen]=React.useState(false)
const closeSearch=()=>{}
${sidebar}
return sidebar
}
createRoot(document.querySelector('.workspaceLayout')).render(<Rail/>)
`},jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(2500)
 await page.setContent('<div class="workspaceLayout" style="display:block;padding:0;width:270px;height:685px"></div>')
 await page.addStyleTag({content:readFileSync(root+'/style.css','utf8')})
 await page.addStyleTag({content:readFileSync(root+'/workbench.css','utf8')})
 await page.addScriptTag({content:result.outputFiles[0].text})
 await page.locator('.treeFile').first().waitFor()
 const rail=page.locator('aside')
 if(process.env.RAIL_SHOT)await rail.screenshot({path:process.env.RAIL_SHOT})
 console.log('standalone folder',await rail.locator('.local').count())
 assert.equal(await rail.locator('.local').count(),0)
 for(const [name,selector] of [['项目任务','.taskName'],['项目文件','.treeFile']]){
   const toggle=rail.getByRole('button',{name,exact:true})
   await toggle.click()
   await rail.locator(selector).first().waitFor({state:'hidden'})
   await toggle.click()
   await rail.locator(selector).first().waitFor()
 }
 await rail.getByRole('button',{name:'导入文件',exact:true}).click()
 await rail.getByLabel('导入类型').waitFor()
 for(const width of [270,200,340]){
   await page.setViewportSize({width:width===200?360:1100,height:720})
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,width===200?'night':width===340?'white':'warm')
   await page.locator('.workspaceLayout').evaluate((e,w)=>e.style.width=w+'px',width)
   if(process.argv.includes('--header')){
     const title=rail.locator('.projectTitle')
     console.log('header',await title.innerText())
     assert.match(await title.innerText(),/当前工作空间/)
     assert.equal(await rail.getByTitle('收起侧栏').count(),1)
     assert.equal(await title.getByLabel('切换工作空间').count(),1)
     assert(await title.evaluate(el=>el.scrollWidth<=el.clientWidth))
     await title.getByLabel('切换工作空间').click()
     const menu=page.locator('#workspace-menu')
     const red=width===200?'rgb(255, 126, 126)':'rgb(196, 30, 42)'
     const trash=menu.locator('[data-remove="A"]')
     const color=button=>button.locator('svg').evaluate(el=>getComputedStyle(el).stroke)
     assert.equal(await color(trash),red)
     await trash.hover()
     assert.equal(await color(trash),red)
     assert.equal(await color(rail.locator('.selected .taskAction:last-child')),red)
     const box=await menu.boundingBox()
     const row=await menu.locator('[data-workspace="B"]').boundingBox()
     const remove=await menu.locator('[data-remove="B"]').boundingBox()
     if(process.env.MENU_SHOT)await page.screenshot({path:process.env.MENU_SHOT+width+'.png',clip:{x:0,y:0,width:Math.min(460,page.viewportSize().width),height:250}})
     assert(box.width<=320&&box.x+box.width<=page.viewportSize().width)
     assert(row.height<=32&&remove.width>=28&&row.x+row.width<=remove.x+1)
     assert(await menu.evaluate(el=>el.scrollWidth<=el.clientWidth))
     await page.keyboard.press('Escape')
   }
   const metrics=await rail.evaluate(e=>{
     const rect=s=>e.querySelector(s).getBoundingClientRect()
     return [Math.round(rect('.taskGroup span').left-rect('.projectFilesHeading span').left),e.scrollWidth-e.clientWidth,Math.round(rect('.workspaceImport').width-e.clientWidth+20)]
   })
   console.log(width,metrics)
   assert(metrics.every(x=>Math.abs(x)<=2))
 }
}finally{await browser.close()}
