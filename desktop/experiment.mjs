import {randomUUID} from 'node:crypto'
import {lstat,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {ensureWorkspaceDirectory} from './workspace-paths.mjs'

// A fixed, bounded benchmark. No code, paths or commands are supplied by the model.
function samples(seed){
  let state=seed
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
  return Array.from({length:256},()=>{
    const x=random()*2-1
    return {x,y:2*x+1+(random()-0.5)*0.4}
  })
}
function predict(train,test){
  const mean=key=>train.reduce((sum,p)=>sum+p[key],0)/train.length
  const x=mean('x'),baseline=mean('y')
  const variance=train.reduce((sum,p)=>sum+(p.x-x)**2,0)
  if(!Number.isFinite(variance)||variance<=0)throw Error('训练特征缺失或方差为零')
  const slope=train.reduce((sum,p)=>sum+(p.x-x)*(p.y-baseline),0)/variance
  return test.map(p=>({...p,baseline,prediction:baseline+slope*(p.x-x)}))
}

export async function runExperiment(root,{seed=42,token},check,injectFault=false){
  if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295)throw Error('种子须为无符号 32 位整数')
  check()
  if(token!==undefined&&!/^[0-9a-f-]{36}$/.test(token))throw Error('无效实验编号')
  const folder='研究记录/CPU-'+(token??randomUUID())
  const dir=await ensureWorkspaceDirectory(root,folder.split('/'))
  const save=async(name,data)=>{
    check()
    const path=join(dir,name)
    try{
      await writeFile(path,data,{flag:'wx',flush:true})
    }catch(e){
      if(!token||e.code!=='EEXIST')throw e
      const file=await lstat(path)
      if(!file.isFile()||file.size!==Buffer.byteLength(data)||await readFile(path,'utf8')!==data)
        throw Error('恢复实验时发现已有文件内容改变，请核对后回退该节点')
    }
    return folder+'/'+name
  }
  const dataset=samples(seed)
  const input=await save('input.json',JSON.stringify(dataset))
  const attempts=[]
  let points
  for(let i=0;i<2;i++){
    check()
    const train=dataset.slice(0,192)
    if(!i&&injectFault)train[0]={y:train[0].y}
    try{
      points=predict(train,dataset.slice(192))
      attempts.push({attempt:i+1,success:true})
      break
    }catch(error){
      attempts.push({attempt:i+1,success:false,error:error.message,
        action:i?'停止':'丢弃损坏的特征缓存，从固定种子原始样本重建'})
    }
  }
  const log=await save('run.json',JSON.stringify({benchmark:'linear-regression-v1',seed,train:192,test:64,attempts},null,2))
  if(!points)throw Error('实验修复失败，日志位于 '+log)
  const raw=await save('predictions.json',JSON.stringify(points))
  const mse=key=>Number((points.reduce((s,p)=>s+(p.y-p[key])**2,0)/points.length).toFixed(6))
  const baseline=mse('baseline'),candidate=mse('prediction')
  const csv=await save('results.csv',['method,mse','mean,'+baseline,'linear,'+candidate].join('\n'))
  return {seed,baseline,candidate,attempts,log,input,raw,csv}
}
