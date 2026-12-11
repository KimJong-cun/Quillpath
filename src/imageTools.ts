export type ImageServer = {transport:'http', url:string} | {transport:'stdio', command:string, args:string[]}
export type ImageSettings = {
  enabled:boolean
  skill:string
  server?:ImageServer
  tool?:string
  promptField?:string
  outputField?:string
  extra?:string
}
export type ImageConfig = ImageSettings & {revision:string, hasToken:boolean, loadError?:boolean}
export type ImageRequest = {prompt:unknown, name?:unknown, delivery_folder?:unknown}
type LocalEntry = {name:string, source:string, id:number}
export type LocalImageConfig = {skills:LocalEntry[], servers:(LocalEntry & {server:ImageServer})[], warnings:string[]}
export type DesktopImageBridge = {
  load():Promise<ImageConfig>
  importSkill():Promise<string | null>
  localConfig(workspace?:string):Promise<LocalImageConfig>
  localSkill(id:number):Promise<string>
  prepareSkill(text:string):Promise<string>
  listTools(server:ImageServer, token:string, localId?:number):Promise<string[]>
  save(config:ImageSettings & {localId?:number}, token:string):Promise<ImageConfig>
  generate(id:string, workspace:string, revision:string, input:ImageRequest):Promise<string[]>
  cancel(id:string):Promise<void>
}

export async function generateImages(bridge:DesktopImageBridge, workspace:string, config:ImageConfig,
  input:ImageRequest, signal:AbortSignal) {
  signal.throwIfAborted()
  const id=crypto.randomUUID()
  const cancel=()=>void bridge.cancel(id).catch(()=>{})
  signal.addEventListener('abort',cancel,{once:true})
  try {
    return await bridge.generate(id,workspace,config.revision,input)
  } finally {
    signal.removeEventListener('abort',cancel)
  }
}
