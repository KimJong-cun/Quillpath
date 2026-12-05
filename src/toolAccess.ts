export const labels={clock:'查看当前时间',calculate:'四则运算',list_files:'列出工作区文件',read_text:'读取工作区文本',write_text:'保存文本到授权文件'}
export type ToolName=keyof typeof labels
export type OutputFile={name:string,createWritable:()=>Promise<FileSystemWritableFileStream>}
export const modes=["询问我","只读","AI 自行决定","全部同意"] as const
export type Mode=typeof modes[number]
export function policy(mode:Mode,workspace?:WorkspaceDirectory,output?:OutputFile):Access{
  const allowed:ToolName[]=["clock","calculate"]
  if(workspace)allowed.push("list_files","read_text")
  if(output&&mode!=="只读")allowed.push("write_text")
  return {mode,allowed,workspace,output}
}
export type Access={mode:Mode,allowed:ToolName[],workspace?:WorkspaceDirectory,output?:OutputFile}
const fields={clock:{},calculate:{a:{type:'number'},b:{type:'number'},operator:{type:'string',enum:['+','-','*','/']}},list_files:{},read_text:{path:{type:'string'}},write_text:{text:{type:'string'}}}
export function definitions(access:Access){
  return access.allowed.map(name=>({type:'function',function:{name,description:labels[name]+(name==='write_text'?'（覆盖 '+access.output?.name+'）':''),parameters:{type:'object',properties:fields[name],required:Object.keys(fields[name]),additionalProperties:false}}}))
}
export async function executeTool(name:ToolName,args:Record<string,unknown>,access:Access,checkWriteAuthorization:()=>void){
  if(!access.allowed.includes(name))throw Error('工具权限已关闭')
  if(name==='clock')return new Date().toString()
  if(name==='calculate'){
    const {a,b,operator}=args
    if(typeof a!=='number'||typeof b!=='number')throw Error('需要数字参数')
    const value=operator==='+'?a+b:operator==='-'?a-b:operator==='*'?a*b:operator==='/'?a/b:NaN
    if(!Number.isFinite(value))throw Error('无效运算')
    return String(value)
  }
  if(name==='list_files'&&access.workspace){
    const paths:string[]=[]
    for await (const path of workspacePaths(access.workspace)) {
      paths.push(path)
      if(paths.length===500)break
    }
    return JSON.stringify(paths)
  }
  if(name==='read_text'){
    const file=access.workspace&&typeof args.path==='string'&&/\.(txt|md|csv|json|ya?ml|log)$/i.test(args.path)
      ? await workspaceFile(access.workspace,args.path) : undefined
    if(!file)throw Error('请选择工作区中的文本文件')
    return (await file.slice(0,65536).text())
  }
  if(name!=='write_text'||!access.output||typeof args.text!=='string')throw Error('需要授权目标文件和文本')
  checkWriteAuthorization()
  const stream=await access.output.createWritable()
  try {
    checkWriteAuthorization()
    await stream.write(args.text)
    // Closing the stream commits the staged write to the target file.
    checkWriteAuthorization()
    await stream.close()
  } catch (error) {
    await stream.abort().catch(()=>{})
    throw error
  }
  return '已保存 '+access.output.name
}

import {workspaceFile, workspacePaths, type WorkspaceDirectory} from './workspaceFiles'

