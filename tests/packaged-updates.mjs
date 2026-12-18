import {strict as assert} from 'node:assert'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {_electron} from 'playwright'
import {runPpt} from '../desktop/office/ppt.mjs'
import {execFileSync} from 'node:child_process'
const dir=resolve(process.argv[2]||'release/win-unpacked')
const profile=await mkdtemp(join(tmpdir(),'quillpath-clean-'))
const runtime=join(dir,'resources','eiagent-runtime')
let app
try{
  const config=await readFile(join(dir,'resources','app-update.yml'),'utf8')
  assert.match(config,/owner: KimJong-cun\r?\nrepo: Quillpath\r?\nprovider: github/)
  app=await _electron.launch({executablePath:join(dir,'Quillpath.exe'),args:['--user-data-dir='+profile],
    env:{...process.env,EIAGENT_OCR_PYTHON:join(runtime,'python','python.exe')},timeout:20000})
  const page=await app.firstWindow({timeout:15000})
  await page.getByRole('button',{name:'设置',exact:true}).click({timeout:10000})
  await page.getByRole('button',{name:'通用',exact:true}).click({timeout:5000})
  const clean=await page.evaluate(async()=>{
    const open=indexedDB.open('eiagent.conversations')
    const db=await new Promise(resolve=>{open.onsuccess=()=>resolve(open.result)})
    const request=db.transaction('history').objectStore('history').get('providers')
    const profiles=await new Promise(resolve=>{request.onsuccess=()=>resolve(request.result?.profiles?.length??0)})
    db.close()
    return !profiles&&!localStorage.getItem('eiagent.providers.v1')
  })
  assert.equal(clean,true)
  const state=await page.evaluate(()=>window.eiagentDesktop.updates.run('status'))
  assert.notEqual(state.phase,'disabled')
  await page.getByText('Quillpath '+state.version,{exact:false}).first().waitFor({timeout:5000})
  console.log('Fresh profile settings',state.version,state.phase)
  await app.close()
  app=undefined
  const slides=['<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720" lang="zh-CN"><rect width="1280" height="720" fill="#F8F6F1"/><text x="90" y="120" font-family="Arial" font-size="42" fill="#242622">Quillpath</text></svg>']
  await runPpt(runtime,'ppt_create',{slides},profile,null,AbortSignal.timeout(20000))
  execFileSync(join(runtime,'python','python.exe'),['-I','-B','-c',
    'import sys,pathlib;sys.path.insert(0,sys.argv[1]);import icon_sync;assert icon_sync.sync_icons(pathlib.Path(sys.argv[2]),["tabler-outline/home"])[0]',
    join(runtime,'ppt-master/skills/ppt-master/scripts'),profile],{timeout:10000})
  console.log('Packaged PPT and icon passed')
}finally{
  await app?.close()
  await rm(profile,{recursive:true,force:true,maxRetries:5})
}
