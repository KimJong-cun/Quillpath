const {contextBridge, ipcRenderer} = require('electron')

contextBridge.exposeInMainWorld('eiagentDesktop', {
  protectProviderKey: key => ipcRenderer.invoke('provider-key:protect', key),
  readProviderKey: encrypted => ipcRenderer.invoke('provider-key:read', encrypted),
  workspace: {
    choose: () => ipcRenderer.invoke('workspace:choose'),
    restore: () => ipcRenderer.invoke('workspace:restore'),
    list: (id, parts) => ipcRenderer.invoke('workspace:list', id, parts),
    read: (id, parts, bounded) => ipcRenderer.invoke('workspace:read', id, parts, bounded),
    readAbsolute: path => ipcRenderer.invoke('workspace:read-absolute', path),
  },
})
