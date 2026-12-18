import {createHash,randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {lstat,readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {ensureWorkspaceDirectory} from './workspace-paths.mjs'
import {packagedRuntime} from './runtime-paths.mjs'

const hash=text=>createHash('sha256').update(text).digest('hex')
const script=fileURLToPath(new URL('./aris/evidence_check.py',import.meta.url)).replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
const uuid=/^[a-f0-9-]{36}$/
async function load(file){
  const info=await lstat(file)
  if(!info.isFile()||info.size>16*1024*1024)throw Error('无效的任务资源')
  return readFile(file,'utf8')
}

// Only fixed filenames in a fresh run directory are passed to the pinned checker.
async function audit(dir,{cells,claims}){
  if(!Array.isArray(cells)||!Array.isArray(claims)||!cells.length||cells.length>100||cells.length!==claims.length)
    throw Error('证据数量无效')
  const code=await load(script)
  if(hash(code.replace(/\r\n/g,'\n'))!=='2edbd901d760d22e7e43a14e8e88ab0e089303f489055cd9b5e9d1f4dce50382')
    throw Error('ARIS 校验脚本版本不匹配')
  const folder=await mkdtemp(join(dir,'check-'))
  const batch=claims.map((c,i)=>({id:i,value:String(c.value),source:'cell-'+i+'.txt'}))
  await Promise.all(batch.map(({source},i)=>writeFile(join(folder,source),String(cells[i]),{flag:'wx'})))
  await writeFile(join(folder,'claims.json'),JSON.stringify(batch),{flag:'wx'})
  await writeFile(join(folder,'input.json'),JSON.stringify({claims,cells}),{flag:'wx'})
  const python=packagedRuntime?join(packagedRuntime,'python','python.exe'):process.platform==='win32'?'python':'python3'
  const log=await new Promise(resolve=>execFile(python,['-I','-X','utf8',script,'.','--batch','claims.json'],
    {cwd:folder,timeout:15000,maxBuffer:1024*1024,windowsHide:true,encoding:'utf8'},
    (error,stdout,stderr)=>resolve({exit:error?error.code??-1:0,stdout,stderr:stderr||error?.message||''})))
  await writeFile(join(folder,'process.json'),JSON.stringify(log),{flag:'wx'})
  if(![0,1].includes(log.exit))throw Error('ARIS 数值校验无法执行，请检查 Python 运行环境和 process.json')
  const {results}=JSON.parse(log.stdout)
  if(!Array.isArray(results)||results.length!==claims.length)throw Error('校验输出缺失')
  return {exit:log.exit,results,passed:log.exit===0&&results.every(r=>r.status==='verified')}
}

export function resourceStore(){
  return async(root,action,input)=>{
    const {task,instance}=input
    if(![task,instance].every(s=>typeof s==='string'&&s.length>0&&s.length<=256))throw Error('缺少任务身份')
    const dir=await ensureWorkspaceDirectory(root,['.agent','eiagent','runs',hash(task),hash(instance)])
    if(action==='audit')return audit(dir,input)
    if(action==='get'){
      if(!uuid.test(input.ref))throw Error('引用无效')
      return load(join(dir,input.ref+'.txt'))
    }
    if(action!=='put'||typeof input.text!=='string'||Buffer.byteLength(input.text)>16*1024*1024)throw Error('任务记录无效或过大')
    const ref=randomUUID()
    await writeFile(join(dir,ref+'.txt'),input.text,{flag:'wx',mode:0o600})
    return ref
  }
}
