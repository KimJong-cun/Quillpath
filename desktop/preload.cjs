const {contextBridge, ipcRenderer} = require('electron')

contextBridge.exposeInMainWorld('eiagentDesktop', {
  protectProviderKey: key => ipcRenderer.invoke('provider-key:protect', key),
  readProviderKey: encrypted => ipcRenderer.invoke('provider-key:read', encrypted),
  previewWordPdf: bytes => ipcRenderer.invoke('word:preview-pdf', bytes),
  images: {
    load: () => ipcRenderer.invoke('image-extension:load'),
    importSkill: () => ipcRenderer.invoke('image-extension:import-skill'),
    listTools: (server, token) => ipcRenderer.invoke('image-extension:list-tools', server, token),
    save: (config, token) => ipcRenderer.invoke('image-extension:save', config, token),
    generate: (id, workspace, revision, input) => ipcRenderer.invoke('image-extension:generate', id, workspace, revision, input),
    cancel: id => ipcRenderer.invoke('image-extension:cancel', id),
  },
  workspace: {
    onChanged: callback => {
      const listener = (_, id, paths) => callback(id, paths)
      ipcRenderer.on('workspace:changed', listener)
      return () => ipcRenderer.removeListener('workspace:changed', listener)
    },
    choose: () => ipcRenderer.invoke('workspace:choose'),
    restore: () => ipcRenderer.invoke('workspace:restore'),
    importItems: (id, kind) => ipcRenderer.invoke('workspace:import', id, kind),
    list: (id, parts) => ipcRenderer.invoke('workspace:list', id, parts),
    read: (id, parts, bounded) => ipcRenderer.invoke('workspace:read', id, parts, bounded),
    readAbsolute: path => ipcRenderer.invoke('workspace:read-absolute', path),
  },
})
