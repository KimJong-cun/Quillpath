import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {agentFiles} from '../desktop/agent-files.mjs'
const root=await mkdtemp(join(tmpdir(),'ei-agent-'))
try{
  const run=randomUUID()
  const files=agentFiles()
  const make=()=>({run,id:randomUUID(),task:'研究'})
  const a=make(),b=make()
  const save=(agent,path,text)=>files.stage(root,agent,path,Buffer.from(text))
  for(const folder of ['甲','乙']){
    await mkdir(join(root,folder))
    await writeFile(join(root,folder,'稿.md'),'原稿')
  }
  const path='甲/稿.md'
  const one=await save(a,path,'A')
  const two=await save(b,'乙/稿.md','B')
  assert.notEqual(one.copy,two.copy)
  assert.equal(await readFile(join(root,path),'utf8'),'原稿')
  assert.equal(await readFile(join(root,one.copy),'utf8'),'A')
  assert.equal((await files.inspect(root,one.copy)).hash,one.hash)
  await writeFile(join(root,path),'用户新版')
  await assert.rejects(files.inspect(root,one.copy),/冲突/)
  await assert.rejects(files.merge(root,one),/冲突/)
  assert.equal(await readFile(join(root,path),'utf8'),'用户新版')
  assert.equal(await readFile(join(root,one.copy),'utf8'),'A')
  await files.merge(root,two)
  assert.equal(await readFile(join(root,'乙/稿.md'),'utf8'),'B')
  for(const bad of ['../bad','C:/bad','.eiagent/agents/bad','a/../b'])await assert.rejects(save(a,bad,'bad'))
  const x=await save(a,'代码/test.txt','x')
  const y=await save(b,'代码/test.txt','y')
  assert.equal((await Promise.allSettled([files.merge(root,x),files.merge(root,y)])).filter(r=>r.status==='fulfilled').length,1)
  console.log('PASS A07 A17 separate copies, version conflicts, path validation, exclusive merge')
}finally{await rm(root,{recursive:true,force:true})}
