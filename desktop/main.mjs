import {app,BrowserWindow,net,protocol} from 'electron'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

protocol.registerSchemesAsPrivileged([{scheme:'eiagent',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
const dist=fileURLToPath(new URL('../dist/',import.meta.url))
const isWeb=url=>/^https?:\/\//i.test(url)
app.whenReady().then(async()=>{
protocol.handle('eiagent',request=>{
  const url=new URL(request.url)
  const file=path.resolve(dist,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname))
  if(url.host!=='workspace'||!file.startsWith(path.resolve(dist)+path.sep))return new Response(null,{status:404})
  return net.fetch(pathToFileURL(file).href)
})
const win=new BrowserWindow({title:'EIagent',width:1440,height:900,autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:true}})
win.webContents.on('will-navigate',event=>event.preventDefault())
win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
win.webContents.on('will-attach-webview',(event,prefs,params)=>{
  if(!isWeb(params.src)||params.partition!=='persist:research-web'){event.preventDefault();return}
  delete prefs.preload
  Object.assign(prefs,{nodeIntegration:false,nodeIntegrationInSubFrames:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false})
})
win.webContents.on('did-attach-webview',(_,guest)=>{
  const guard=(event,url)=>{if(!isWeb(url))event.preventDefault()}
  guest.on('will-navigate',guard)
  guest.on('will-redirect',guard)
  guest.setWindowOpenHandler(({url})=>{
    if(isWeb(url))setImmediate(()=>{if(!guest.isDestroyed())guest.loadURL(url).catch(()=>{})})
    return {action:'deny'}
  })
})
await win.loadURL('eiagent://workspace/')
app.on('window-all-closed',()=>app.quit())

})
