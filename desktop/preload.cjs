const {contextBridge, ipcRenderer, webUtils} = require('electron')
let pdfConversionId = 0

contextBridge.exposeInMainWorld('eiagentDesktop', {
  taskAlert: process.platform==='win32'?(status,notify,sound)=>ipcRenderer.invoke('task:alert',status,notify,sound):undefined,
  windowControls: process.platform==='win32'?{
    run: action=>ipcRenderer.invoke('window:control',action),
    subscribe: callback=>{
      const listener=(_,value)=>callback(value)
      ipcRenderer.on('window:maximized',listener)
      return ()=>ipcRenderer.removeListener('window:maximized',listener)
    },
  }:undefined,
  updates: {
    run: action => ipcRenderer.invoke('update:action',action),
    subscribe: callback => {
      const listener=(_,state)=>callback(state)
      ipcRenderer.on('update:state',listener)
      return ()=>ipcRenderer.removeListener('update:state',listener)
    },
  },
  protectProviderKey: key => ipcRenderer.invoke('provider-key:protect', key),
  readProviderKey: encrypted => ipcRenderer.invoke('provider-key:read', encrypted),
  codex: {
    provider: () => ipcRenderer.invoke('codex:provider'),
    skills: () => ipcRenderer.invoke('codex:skills'),
    resource: (skill,path) => ipcRenderer.invoke('codex:resource',skill,path),
    skill: id => ipcRenderer.invoke('codex:skill', id),
  },
  previewWordPdf: bytes => ipcRenderer.invoke('word:preview-pdf', bytes),
  previewPresentationPdf: bytes => ipcRenderer.invoke('ppt:preview-pdf', bytes),
  browser: {
    run: (page, name, args) => ipcRenderer.invoke('browser:tool', page, name, args),
  },
  wordApproval: {
    read: task => ipcRenderer.invoke('word-approval:read', task),
    save: (task, checkpoint) => ipcRenderer.invoke('word-approval:save', task, checkpoint),
    decide: (task, id, decision) => ipcRenderer.invoke('word-approval:decide', task, id, decision),
    clear: (task, id) => ipcRenderer.invoke('word-approval:clear', task, id),
  },
  watchOcrExtension: onStatus => {
    let active = true
    let received = false
    const listener = (_, status) => { received = true; onStatus(status) }
    ipcRenderer.on('pdf:ocr-status', listener)
    void ipcRenderer.invoke('pdf:ocr-status').then(status => {
      if (active && !received) onStatus(status)
    }).catch(() => {})
    return () => { active = false; ipcRenderer.removeListener('pdf:ocr-status', listener) }
  },
  retryOcrExtension: () => ipcRenderer.invoke('pdf:ocr-retry'),
  convertPdfToWord: async (bytes, name, onProgress) => {
    const requestId = ++pdfConversionId
    const listener = (_, id, progress) => { if (id === requestId) onProgress(progress) }
    ipcRenderer.on('pdf:word-progress', listener)
    try {
      return await ipcRenderer.invoke('pdf:convert-word', bytes, name, requestId)
    } finally {
      ipcRenderer.removeListener('pdf:word-progress', listener)
    }
  },
  images: {
    load: () => ipcRenderer.invoke('image-extension:load'),
    importSkill: () => ipcRenderer.invoke('image-extension:import-skill'),
    localConfig: workspace => ipcRenderer.invoke('image-extension:local-config', workspace),
    localSkill: id => ipcRenderer.invoke('image-extension:local-skill', id),
    prepareSkill: text => ipcRenderer.invoke('image-extension:prepare-skill', text),
    listTools: (server, token, localId) => ipcRenderer.invoke('image-extension:list-tools', server, token, localId),
    save: (config, token) => ipcRenderer.invoke('image-extension:save', config, token),
    generate: (id, workspace, revision, input) => ipcRenderer.invoke('image-extension:generate', id, workspace, revision, input),
    cancel: id => ipcRenderer.invoke('image-extension:cancel', id),
  },
  workspace: {
    saveDocument: (id, name, data, expectedRevision, ticket) => ipcRenderer.invoke('workspace:save-document', id, name, data, expectedRevision, ticket),
    office: (id,task,action,input) => ipcRenderer.invoke('workspace:office',id,task,action,input),
    readPresentationDraft: (id,task,proposal) => ipcRenderer.invoke('workspace:office',id,task,'read-presentation',{proposal}),
    code: (id,name,args,agent) => ipcRenderer.invoke('workspace:code',id,name,args,agent),
    agent: (id,action,input) => ipcRenderer.invoke('workspace:agent',id,action,input),
    onChanged: callback => {
      const listener = (_, id, paths) => callback(id, paths)
      ipcRenderer.on('workspace:changed', listener)
      return () => ipcRenderer.removeListener('workspace:changed', listener)
    },
    configure: (id,input) => ipcRenderer.invoke('workspace:configure',id,input),
    graph: (id,graph) => ipcRenderer.invoke('workspace:graph',id,graph),
    choose: () => ipcRenderer.invoke('workspace:choose'),
    temporary: task => ipcRenderer.invoke('workspace:temporary',task),
    clearTemporary: () => ipcRenderer.invoke('workspace:clear-temporary'),
    restore: identity => ipcRenderer.invoke('workspace:restore', identity),
    importItems: (id, kind, files) => ipcRenderer.invoke('workspace:import', id, kind, files?.map(file => webUtils.getPathForFile(file))),
    saveMemory: (id, entry) => ipcRenderer.invoke('workspace:save-memory', id, entry),
    entryMenu: (id, parts) => ipcRenderer.invoke('workspace:entry-menu', id, parts),
    list: (id, parts) => ipcRenderer.invoke('workspace:list', id, parts),
    read: (id, parts, bounded) => ipcRenderer.invoke('workspace:read', id, parts, bounded),
    readAbsolute: path => ipcRenderer.invoke('workspace:read-absolute', path),
  },
})
