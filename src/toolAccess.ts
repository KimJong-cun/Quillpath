export const labels={clock:'查看当前时间',calculate:'四则运算',list_files:'列出工作区文件',read_text:'读取工作区文本',write_text:'保存文本到授权文件'}
export type ToolName=keyof typeof labels
export type OutputFile={name:string,createWritable:()=>Promise<{write:(text:string)=>Promise<void>,close:()=>Promise<void>}>}
export const modes=["询问我","只读","AI 自行决定","全部同意"] as const
export type Mode=typeof modes[number]
export function policy(mode:Mode,files:File[],output?:OutputFile):Access{
  const allowed:ToolName[]=["clock","calculate"]
  if(files.length)allowed.push("list_files","read_text")
  if(output&&mode!=="只读")allowed.push("write_text")
  return {mode,allowed,files,output}
}
export type Access={mode:Mode,allowed:ToolName[],files:File[],output?:OutputFile}
const fields={clock:{},calculate:{a:{type:'number'},b:{type:'number'},operator:{type:'string',enum:['+','-','*','/']}},list_files:{},read_text:{path:{type:'string'}},write_text:{text:{type:'string'}}}
export function definitions(access:Access){
  return access.allowed.map(name=>({type:'function',function:{name,description:labels[name]+(name==='write_text'?'（覆盖 '+access.output?.name+'）':''),parameters:{type:'object',properties:fields[name],required:Object.keys(fields[name]),additionalProperties:false}}}))
}
export async function executeTool(name:ToolName,args:Record<string,unknown>,access:Access){
  if(!access.allowed.includes(name))throw Error('工具权限已关闭')
  if(name==='clock')return new Date().toString()
  if(name==='calculate'){
    const {a,b,operator}=args
    if(typeof a!=='number'||typeof b!=='number')throw Error('需要数字参数')
    const value=operator==='+'?a+b:operator==='-'?a-b:operator==='*'?a*b:operator==='/'?a/b:NaN
    if(!Number.isFinite(value))throw Error('无效运算')
    return String(value)
  }
  const path=(f:File)=>f.webkitRelativePath.split('/').slice(1).join('/')
  if(name==='list_files')return JSON.stringify(access.files.slice(0,500).map(path))
  if(name==='read_text'){
    const file=access.files.find(f=>path(f)===args.path)
    if(!file||!(/\.(txt|md|csv|json|ya?ml|log)$/i.test(file.name)))throw Error('请选择工作区中的文本文件')
    return (await file.slice(0,65536).text())
  }
  if(name!=='write_text'||!access.output||typeof args.text!=='string')throw Error('需要授权目标文件和文本')
  const stream=await access.output.createWritable()
  await stream.write(args.text)
  await stream.close()
  return '已保存 '+access.output.name
}

