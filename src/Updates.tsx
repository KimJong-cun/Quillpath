import {useEffect,useState} from 'react'

const labels={
  idle:'检查更新',checking:'正在检查…',available:'下载更新',latest:'已是最新版本',
  downloading:'正在下载',ready:'重启并安装',installing:'正在安装…',error:'重试',disabled:'仅 Windows 安装版支持更新'
}
type State={phase:keyof typeof labels,version:string,next?:string,notes?:string,percent?:number,speed?:number}
export type UpdateBridge={
  run(action:'status'|'check'|'download'|'install'):Promise<State>
  subscribe(fn:(s:State)=>void):()=>void
}
export function Updates({busy}:{busy:()=>boolean}){
  const bridge=window.eiagentDesktop?.updates
  const [state,set]=useState<State>()
  useEffect(()=>{
    if(!bridge)return
    let active=true
    const off=bridge.subscribe(s=>{active=false;set(s)})
    void bridge.run('status').then(s=>{if(active)set(s)})
    return ()=>{active=false;off()}
  },[bridge])
  if(!bridge||!state)return null
  const {phase,version,next,notes,percent,speed}=state
  function run(){
    if(phase==='ready'){
      if(busy())return window.alert('请等待正在执行的任务结束后再安装。')
      if(!window.confirm('请先保存文档并结束后台操作。现在重启 Quillpath 并安装更新？'))return
    }
    void bridge?.run(phase==='ready'?'install':phase==='available'?'download':'check')
  }
  return <div className="preferenceRow">
    <div aria-live="polite">
      <strong>Quillpath {version}{next&&' → '+next}</strong>
      {notes&&<details><summary>更新说明</summary><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{notes}</div></details>}
      {phase==='error'&&<p className="settingsHint">更新失败，请检查网络和 GitHub 发布页后重试。</p>}
      {phase==='latest'&&<p className="settingsHint">已是最新版本</p>}
      {phase==='downloading'&&<p><progress max={100} value={percent}/> {percent}% · {((speed??0)/1048576).toFixed(1)} MB/s</p>}
    </div>
    <button type="button" disabled={['disabled','checking','downloading','installing'].includes(phase)} onClick={run}>
      {phase==='latest'?'重新检查':labels[phase]}
    </button>
  </div>
}
