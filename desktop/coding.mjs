import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdir, realpath, rename, rm, writeFile} from 'node:fs/promises'
import path from 'node:path'

export function codingSession() {
  const jobs = new Map()
  async function write(root, filename, text) {
    if (typeof text !== 'string' || typeof filename !== 'string') throw Error('需要相对路径和文本')
    const parts = filename.split(/[\\/]/)
    if (parts.some(part => !part || part === '.' || part === '..' || /[:\x00]/.test(part))) throw Error('请使用工作区相对路径')
    const name = parts.pop()
    let directory = root
    for (const part of parts) {
      directory = path.join(directory,part)
      await mkdir(directory).catch(error => {if(error.code !== 'EEXIST') throw error})
      directory = await realpath(directory)
      const relative = path.relative(root,directory)
      if (relative.startsWith('..'+path.sep) || relative === '..' || path.isAbsolute(relative)) throw Error('目录位于工作区外')
    }
    const temporary = path.join(directory,randomUUID()+'.tmp')
    try {
      await writeFile(temporary,text,{encoding:'utf8',flag:'wx'})
      await rename(temporary,path.join(directory,name))
    } finally { await rm(temporary,{force:true}) }
    return {path:filename,bytes:Buffer.byteLength(text)}
  }
  function lookup(root,id) {
    const job = jobs.get(id)
    if (!job || job.root !== root) throw Error('找不到该工作区的运行记录')
    return job
  }
  function snapshot(job) {
    return {id:job.id,running:!job.finished,exitCode:job.child.exitCode,signal:job.child.signalCode,output:job.output,truncated:job.truncated}
  }
  async function waitForOutput(job, milliseconds) {
    if (!job.finished) await new Promise(resolve => {
      const timer = setTimeout(resolve, milliseconds)
      job.done.then(() => {clearTimeout(timer);resolve()})
    })
    return snapshot(job)
  }
  async function stop(root,id) {
    const job = lookup(root,id)
    if (!job.finished && job.child.pid) {
      if (process.platform === 'win32') {
        await new Promise(resolve => {
          const kill = spawn('taskkill.exe',['/PID',String(job.child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'})
          kill.once('error',resolve); kill.once('close',resolve)
        })
      } else { try { process.kill(-job.child.pid,'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') throw error } }
      if (!job.finished) job.child.kill()
      await job.done
    }
    return snapshot(job)
  }
  async function run(root,program,args) {
    if (typeof program !== 'string' || !program.trim() || !Array.isArray(args) || args.some(value => typeof value !== 'string')) throw Error('需要程序名和参数数组')
    const child = spawn(program,args,{cwd:root,windowsHide:true,detached:process.platform !== 'win32',stdio:['ignore','pipe','pipe'],env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONUNBUFFERED:'1'}})
    const job = {id:randomUUID(),root,child,output:'',truncated:false,finished:false}
    jobs.set(job.id,job)
    for (const stream of [child.stdout,child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', chunk => {
        const next = job.output + chunk
        if (next.length > 65536) job.truncated = true
        job.output = next.slice(-65536)
      })
    }
    child.on('error',error => {job.output+=error.message})
    job.done = new Promise(resolve => child.once('close',()=>{job.finished=true;resolve()}))
    const result = await waitForOutput(job,1200)
    for (const [id,old] of jobs) if (jobs.size>100 && old.finished && old!==job) jobs.delete(id)
    return result
  }
  return {write,run,status:(root,id)=>waitForOutput(lookup(root,id),3000),stop,
    close:()=>Promise.all([...jobs.values()].filter(job=>!job.finished).map(job=>stop(job.root,job.id)))}
}
