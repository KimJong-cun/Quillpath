import {app,BrowserWindow,Notification,shell,dialog,ipcMain,net,protocol,safeStorage} from 'electron'
import {createUpdates} from './updater.mjs'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {registerWorkspaceHandlers} from './workspace.mjs'
import {registerImageExtension} from './image-extension.mjs'
import {registerCodexImport} from './codex-import.mjs'
import {registerPdfToWord} from './pdf-to-word.mjs'
import {createOcrExtension,installOcrExtension} from './ocr-extension.mjs'
import {packagedRuntime} from './runtime-paths.mjs'
import {registerWordApproval} from './word-approval.mjs'
import {renderPresentationPdf} from './office/preview-ppt.mjs'
import {registerBrowserTools} from './browser.mjs'
import {maxWordPreviewBytes,renderWordPdf} from '../demos/file-diff/word-pdf.mjs'

if(process.platform==='win32')app.setAppUserModelId(app.isPackaged?'com.eiagent.desktop':process.execPath)
protocol.registerSchemesAsPrivileged([{scheme:'eiagent',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
const dist=fileURLToPath(new URL('../dist/',import.meta.url))
const isWeb=url=>/^https?:\/\//i.test(url)
async function openWorkspace(){
protocol.handle('eiagent',request=>{
  const url=new URL(request.url)
  const file=path.resolve(dist,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname))
  if(url.host!=='workspace'||!file.startsWith(path.resolve(dist)+path.sep))return new Response(null,{status:404})
  return net.fetch(pathToFileURL(file).href)
})
const preload=fileURLToPath(new URL('./preload.cjs',import.meta.url))
const win=new BrowserWindow({
  title:'Quillpath',width:1440,height:900,autoHideMenuBar:true,frame:process.platform!=='win32',
  show:false,backgroundColor:'#faf3e7',
  webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:true},
})
win.once('ready-to-show',()=>win.show())
app.on('second-instance',()=>{
  if(win.isMinimized())win.restore()
  win.focus()
})
const keyPrefix='EIagent:provider-key:'
function checkSender(event){
  if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame
    ||event.senderFrame?.url!=='eiagent://workspace/') throw new Error('Invalid IPC sender')
}
ipcMain.handle('task:alert',(event,status,notify,sound)=>{
  checkSender(event)
  if(process.platform!=='win32'||(status!=='completed'&&status!=='failed'))return
  // Use a silent toast so the independent sound switch never causes a double chime.
  if(notify===true&&Notification.isSupported()){
    try{
      const toast=new Notification({title:status==='completed'?'任务已完成':'任务执行失败',
        body:status==='completed'?'打开 Quillpath 查看结果。':'打开 Quillpath 查看失败原因。',silent:true})
      toast.on('click',()=>{
        if(win.isDestroyed())return
        if(win.isMinimized())win.restore()
        win.show();win.focus()
      })
      toast.show()
    }catch{ /* System notifications may be unavailable. */ }
  }
  if(sound===true)shell.beep()
})
ipcMain.handle('window:control',(event,action)=>{
  checkSender(event)
  switch(action){
    case 'minimize': win.minimize(); break
    case 'toggle': win.isMaximized()?win.unmaximize():win.maximize(); break
    case 'close': win.close(); return
    case 'state': return win.isMaximized()
    default: throw new Error('Unknown window action')
  }
})
for(const name of ['maximize','unmaximize']){
  win.on(name,()=>win.webContents.send('window:maximized',name==='maximize'))
}
registerImageExtension(win,checkSender,registerWorkspaceHandlers(win,checkSender))
const ocr = app.isPackaged&&packagedRuntime&&!process.env.EIAGENT_OCR_PYTHON
  ? await createOcrExtension(path.join(app.getPath('userData'),'extensions'),installOcrExtension(packagedRuntime),
    state=>{if(!win.isDestroyed())win.webContents.send('pdf:ocr-status',state)})
  : undefined
ipcMain.handle('pdf:ocr-status',event=>{checkSender(event);return ocr?.status??'ready'})
ipcMain.handle('pdf:ocr-retry',event=>{checkSender(event);if(ocr?.status==='failed')void ocr.start()})
if(ocr){
  win.once('ready-to-show',()=>void ocr.start())
  win.on('close',event=>{
    const stopped=ocr.stop()
    if(!stopped)return
    event.preventDefault()
    void stopped.then(()=>{if(!win.isDestroyed())win.close()})
  })
}
if(app.isPackaged && process.platform==='win32'){
  const {default:{autoUpdater}}=await import('electron-updater')
  const update=createUpdates(autoUpdater,app.getVersion(),state=>{
    if(!win.isDestroyed())win.webContents.send('update:state',state)
  })
  ipcMain.handle('update:action',(event,action)=>{
    checkSender(event)
    return update(action)
  })
  win.once('ready-to-show',()=>void update('check'))
}else{
  ipcMain.handle('update:action',event=>{
    checkSender(event)
    return {phase:'disabled',version:app.getVersion()}
  })
}
registerPdfToWord(ipcMain,win,dialog,checkSender,ocr)
registerWordApproval(ipcMain,checkSender,app.getPath('userData'))
registerBrowserTools(win,checkSender)
ipcMain.handle('word:preview-pdf',async (event,bytes)=>{
  checkSender(event)
  if(!(bytes instanceof ArrayBuffer)||!bytes.byteLength) return {error:'conversion'}
  if(bytes.byteLength>maxWordPreviewBytes) return {error:'too-large'}
  const {pdf,error,pages}=await renderWordPdf(Buffer.from(bytes))
  return pdf ? {pdf:new Uint8Array(pdf),pages:Number(pages)} : {error}
})
ipcMain.handle('ppt:preview-pdf', (event,bytes)=>{
  checkSender(event)
  return renderPresentationPdf(bytes)
})
function checkKeyRequest(event,value){
  checkSender(event)
  if(typeof value!=='string'||value.length>131072) throw new Error('Invalid provider key request')
  if(!safeStorage.isEncryptionAvailable()||(process.platform==='linux'&&safeStorage.getSelectedStorageBackend()==='basic_text'))
    throw new Error('OS key encryption is unavailable')
}
function protectProviderKey(event,key){
  checkKeyRequest(event,key)
  return safeStorage.encryptString(keyPrefix+key).toString('base64')
}
ipcMain.handle('provider-key:protect',protectProviderKey)
registerCodexImport(ipcMain,checkSender,protectProviderKey)
ipcMain.handle('provider-key:read',(event,encrypted)=>{
  checkKeyRequest(event,encrypted)
  const key=safeStorage.decryptString(Buffer.from(encrypted,'base64'))
  if(!key.startsWith(keyPrefix))throw new Error('Invalid provider key')
  return key.slice(keyPrefix.length)
})
win.webContents.on('will-navigate',event=>event.preventDefault())
win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
win.webContents.on('will-attach-webview',(event,prefs,params)=>{
  const publicSearch=/^research-search-[a-f0-9-]{36}$/.test(params.partition)
    && params.src.startsWith('https://www.bing.com/search?')
  if(!isWeb(params.src)||(!publicSearch&&params.partition!=='persist:research-web')){event.preventDefault();return}
  delete prefs.preload
  Object.assign(prefs,{nodeIntegration:false,nodeIntegrationInSubFrames:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false})
})
win.webContents.on('did-attach-webview',(_,guest)=>{
  if(!guest.session.isPersistent()){
    guest.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false))
    guest.session.setPermissionCheckHandler(()=>false)
  }
  const guard=(event,url)=>{if(!isWeb(url))event.preventDefault()}
  guest.on('will-navigate',guard)
  guest.on('will-redirect',guard)
  guest.setWindowOpenHandler(({url})=>{
    if(isWeb(url))setImmediate(()=>{if(!guest.isDestroyed())guest.loadURL(url).catch(()=>{})})
    return {action:'deny'}
  })
})
app.on('window-all-closed',()=>app.quit())
try {
  await win.loadURL('eiagent://workspace/')
} catch (error) {
  if (win.isDestroyed()) return
  console.error(error)
  dialog.showErrorBox('Quillpath 启动失败','无法加载工作台。请在项目目录运行 npm.cmd run build 后重试。')
  app.quit()
}
}

if(app.requestSingleInstanceLock())app.whenReady().then(openWorkspace)
else app.quit()
