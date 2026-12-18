import {rmSync,readFileSync,readdirSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import asar from '@electron/asar'

export function checkFile(name,bytes){
  const file=name.replaceAll('\\','/')
  if(/^(dist|desktop)(?=\/).*(?:[/._-](?:test|sample|demo|mock)(?:[._/-]|$)|\.(?:pptx|zip|csv|jsonl)$)/i.test(file)||file.startsWith('node_modules/json-schema-traverse/spec/'))
    throw Error('Unexpected development file '+file)
  const label=file.replace(/^(node_modules\/.*?\/|eiagent-runtime\/python\/.*?\/)(cache|cookies)\//i,"$1")
  if(/(^|\/)(\.env[^/]*|\.git|\.codex|\.cache|cache|code cache|gpucache|__pycache__|tests?|__tests__|fixtures|examples|benchmarks?|coverage|user data|local storage|session storage|indexeddb|cookies|history|preferences|logs|\.venv[^/]*)(\/|$)|\.(log|db|sqlite3?|bak|tmp|map|pyc|docx?|xlsx?|pdf|pem|pfx|key|har|dmp)$/i.test(label)&&!file.endsWith('/pip/_vendor/certifi/cacert.pem'))
    throw Error('Unexpected release file '+file)
  // pip's upstream launcher embeds its own compiler path.
  const contents=bytes.toString('latin1')
  const data=/\/pip\/_vendor\/distlib\/[tw](32|64|64-arm)\.exe$/.test(file)
    ? contents.replaceAll('C:\\Users\\Vinay\\','') : contents
  if(/(?:desktop-test-secret|provider\.example|[a-z]:[\\/]+Users[\\/]+[\w .-]+[\\/]+|\/Users\/[\w.-]+\/(?:Desktop|Documents|Downloads)\/|\bsk-(?!sksl-sisma-nosma-)[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{60,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----\s+[A-Za-z0-9+/]{24})/i.test(data))
    throw Error('Potential local data in '+file)
}

export default function afterPack({appOutDir}){
  const resources=join(appOutDir,'resources')
  rmSync(join(resources,'default_app.asar'),{force:true})
  const archive=join(resources,'app.asar')
  for(const name of asar.listPackage(archive)){
    const file=name.replaceAll('\\','/').replace(/^\//,'')
    const entry=asar.statFile(archive,name.slice(1))
    if(entry.files)continue
    if(!/^(dist\/|desktop\/|node_modules\/|demos\/file-diff\/word-pdf\.(mjs|vbs)$|package.json$|LICENSE$)/.test(file))
      throw Error('Unexpected application file '+file)
    checkFile(file,asar.extractFile(archive,name.slice(1)))
  }
  const runtime=join(resources,'eiagent-runtime')
  for(const name of readdirSync(resources,{recursive:true})){
    const path=join(resources,name)
    const info=lstatSync(path)
    if(info.isSymbolicLink())throw Error('Unexpected link '+name)
    if(info.isFile()&&name!=='app.asar')checkFile(name,readFileSync(path))
  }
  execFileSync(join(runtime,'python','python.exe'),['-I','-B','scripts/pack-icons.py',runtime],{stdio:'inherit',timeout:90000})
}
