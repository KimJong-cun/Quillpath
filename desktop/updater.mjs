export function createUpdates(client,version,notify){
  let state={phase:'idle',version}
  const set=(phase,fields={})=>{
    state={...state,...fields,phase}
    notify(state)
  }
  client.autoDownload=false
  client.autoInstallOnAppQuit=false
  client.on('error',()=>set('error'))
  client.on('download-progress',({percent,bytesPerSecond})=>{
    if(state.phase==='downloading')set('downloading',{percent:Math.floor(percent),speed:bytesPerSecond})
  })
  return async action=>{
    try{
      if(action==='check' && ['idle','latest','error','available'].includes(state.phase)){
        set('checking',{next:undefined,notes:undefined})
        const result=await client.checkForUpdates()
        if(!result)throw Error('Update service unavailable')
        if(result.isUpdateAvailable){
          const {version:next,releaseNotes}=result.updateInfo
          set('available',{next,notes:typeof releaseNotes==='string'?releaseNotes:''})
        }else set('latest')
      }else if(action==='download' && state.phase==='available'){
        set('downloading',{percent:0,speed:0})
        await client.downloadUpdate()
        set('ready')
      }else if(action==='install' && state.phase==='ready'){
        set('installing')
        client.quitAndInstall(false,true)
      }
    }catch{set('error')}
    return state
  }
}
