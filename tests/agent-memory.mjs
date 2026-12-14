import {mkdtemp,readFile,writeFile,mkdir,readdir,rm,symlink} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import * as store from '../desktop/init-workspace.mjs'
const root=await mkdtemp(join(tmpdir(),'ei-memory-'))
try {
  const save=store.saveAgentMemory
  console.log('memory writer:',typeof save)
  assert.equal(typeof save,'function')
  await mkdir(join(root,'论文'))
  await save(root)
  await save(root)
  assert.deepEqual(await readdir(join(root,'论文')),[])
  const dir=join(root,'.agent','eiagent')
  await save(root,{kind:'project',text:'中文项目'})
  await save(root,{kind:'summary',taskId:'a',through:12,text:'摘要一'})
  await save(root,{kind:'summary',taskId:'b',through:4,text:'摘要二'})
  const read=async name=>JSON.parse(await readFile(join(dir,name),'utf8'))
  assert.equal((await read('project.json')).text,'中文项目')
  assert.equal((await read('task-a.json')).through,12)
  assert.equal((await read('task-b.json')).text,'摘要二')
  await save(root,{kind:'project',text:''})
  assert.equal((await read('project.json')).text,'')
  await assert.rejects(save(root,{kind:'summary',taskId:'../bad',through:3,text:'x'}))
  await assert.rejects(save(root,{kind:'summary',taskId:'a',through:-1,text:'x'}))
  const nested=join(root,'论文')
  await symlink(dir,join(nested,'.agent'),'junction')
  await assert.rejects(save(nested))
  console.log('UTF-8, task isolation, clearing, repeated open, no recursion and invalid paths passed')
} finally {await rm(root,{recursive:true,force:true})}
