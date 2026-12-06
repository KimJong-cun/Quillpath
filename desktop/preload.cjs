const {contextBridge, ipcRenderer} = require('electron')

contextBridge.exposeInMainWorld('eiagentDesktop', {
  protectProviderKey: key => ipcRenderer.invoke('provider-key:protect', key),
  readProviderKey: encrypted => ipcRenderer.invoke('provider-key:read', encrypted),
})
