import {activateDocument, describeDocument, proposeDocument, type DocumentAccess, type DocumentWork} from './documents'
import {readFileText} from './fileReading'

export const labels={clock:'查看当前时间',calculate:'四则运算',list_files:'列出工作区文件',read_text:'按路径读取文件文本',write_text:'保存文本到授权文件',read_document:'读取当前或切换前的工作稿',open_document:'切换当前工作稿',write_document:'生成待审阅的文档建议'}
export type ToolName=keyof typeof labels
export type OutputFile={name:string,createWritable:()=>Promise<FileSystemWritableFileStream>}
export const modes=["询问我","只读","AI 自行决定","全部同意"] as const
export type Mode=typeof modes[number]
export function policy(mode:Mode,workspace?:WorkspaceDirectory,output?:OutputFile,document?:DocumentAccess):Access{
  const allowed:ToolName[]=["clock","calculate"]
  if(workspace)allowed.push("list_files")
  if(workspace||window.eiagentDesktop?.workspace?.readAbsolute)allowed.push("read_text")
  if(output&&mode!=="只读"&&!/\.docx$/i.test(output.name))allowed.push("write_text")
  if(document){
    allowed.push("read_document")
    if(mode!=="只读"){
      allowed.push("write_document")
      if(workspace)allowed.push("open_document")
    }
  }
  return {mode,allowed,workspace,output,document}
}
export type Access={mode:Mode,allowed:ToolName[],workspace?:WorkspaceDirectory,output?:OutputFile,document?:DocumentAccess}
const fields={clock:{},calculate:{a:{type:'number'},b:{type:'number'},operator:{type:'string',enum:['+','-','*','/']}},list_files:{
  directory:{type:'string',description:'从此工作区相对目录递归列出文件；省略时从工作区根目录开始'},
  format:{type:'string',enum:['docx','md'],description:'只列出对应格式的文件，先过滤再截取最多 500 项'},
  contains:{type:'string',description:'按相对路径的片段筛选文件，不区分大小写，适用于文件名、扩展名或目录名'},
},read_text:{
  path:{type:'string',description:'默认使用工作区相对路径。读取工作区外的指定文件时使用本机绝对路径。支持纯文本、DOCX 正文和 PDF 文本层。读取参考文件不会切换工作稿'},
  offset:{type:'integer',minimum:0,description:'文本分段偏移量。需要续读时用上一次返回的 nextOffset'},
  page:{type:'integer',minimum:1,description:'仅用于 PDF，默认第 1 页。续读同一页时保留页码；翻页时用 nextPage 并省略 offset'},
  encoding:{type:'string',enum:['utf-8','utf-16le','utf-16be','gb18030'],description:'可选的纯文本编码，默认识别 UTF-8 或带 BOM 的 UTF-16'},
},write_text:{text:{type:'string'}},read_document:{
  previous:{type:'boolean',description:'为 true 时读取最近一次切换前保存的工作稿，例如原 Markdown 修订建议'},
},open_document:{
  path:{type:'string',description:'工作区相对文件路径，例如 论文交付/论文.docx。支持 .docx 和 .md。可以切换到其他文件继续修改，原文件的待审建议会保留；重新打开同一文件会恢复任务内的版本'},
},write_document:{
  name:{type:'string',description:'新建时指定 .md 或 .docx 文件名，编辑时省略'},
  text:{type:'string',description:'Markdown 的完整正文。Word 新建时的正文，编辑时追加到正文末尾'},
  replacements:{type:'array',description:'仅限 Word。先用 read_document 获取可编辑的段落编号，再提交替换',
    items:{type:'object',properties:{paragraph:{type:'integer',minimum:1},text:{type:'string'}},required:['paragraph','text'],additionalProperties:false}},
}}
export const isWriteTool=(name:ToolName)=>name==='write_text'||name==='write_document'||name==='open_document'
export const isDocumentTool=(name:ToolName)=>name==='read_document'||name==='write_document'||name==='open_document'
export function definitions(access:Access){
  return access.allowed.map(name=>({type:'function',function:{name,description:labels[name]+(name==='write_text'?'（覆盖 '+access.output?.name+'）':''),parameters:{type:'object',properties:fields[name],required:name==='read_text'?['path']:name==='list_files'||name==='read_document'||name==='write_document'?[]:Object.keys(fields[name]),additionalProperties:false}}}))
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
    const prefix=args.directory===undefined?undefined:workspaceRelativePath(args.directory)
    const directory=prefix?await workspaceSubdirectory(access.workspace,prefix):access.workspace
    if(!directory)throw Error('未找到工作区目录：'+prefix)
    if(args.format!==undefined&&args.format!=='docx'&&args.format!=='md')throw Error('文件格式筛选支持 docx 或 md')
    if(args.contains!==undefined&&typeof args.contains!=='string')throw Error('请提供文本搜索词')
    const suffix=typeof args.format==='string'?'.'+args.format:undefined
    const contains=typeof args.contains==='string'?args.contains.toLowerCase():undefined
    const paths:string[]=[]
    for await (const path of workspacePaths(directory,prefix?prefix+'/':'')) {
      const lower=path.toLowerCase()
      if((suffix&&!lower.endsWith(suffix))||(contains&&!lower.includes(contains)))continue
      paths.push(path)
      if(paths.length===500)break
    }
    return JSON.stringify(paths)
  }
  if(name==='read_text'){
    if(typeof args.path!=='string'||!args.path)throw Error('请提供要读取的文件路径')
    const file=await localFile(args.path,access.workspace)
    checkWriteAuthorization()
    const result=await readFileText(file,args.path,args)
    checkWriteAuthorization()
    return result
  }
  if(isDocumentTool(name)){
    const document=access.document
    if(!document)throw Error('文档工具不可用')
    const draft=document.read()
    if(name==='read_document'){
      const file=args.previous===true?draft?.previous:draft?.file
      const description=file?await describeDocument(file)
        :args.previous===true?'没有切换前的工作稿':'当前任务没有已应用的工作稿'
      checkWriteAuthorization()
      if(draft!==document.read())throw Error('工作稿已更改，请重新读取')
      return description
    }
    checkWriteAuthorization()
    if(name==='open_document'){
      const path=workspaceRelativePath(args.path)
      if(!/\.(docx|md)$/i.test(path)||!access.workspace)throw Error('请选择工作区中的 .docx 或 .md 文件')
      const workspace=workspaceIdentity(access.workspace)
      const matches=(work:DocumentWork)=>work.source?.workspace===workspace&&work.source.path===path
      if(draft&&matches(draft)){
        if(draft.proposal)throw Error('请先审阅该文件的建议，再对它继续修改')
        return '已切换当前工作稿 · '+path
      }
      const existing=draft?.other?.find(matches)
      if(existing){
        document.commit(draft,activateDocument(draft,existing))
        return '已切换当前工作稿 · '+path+(existing.proposal?'（已有待审阅建议）':'')
      }
      const file=await workspaceFile(access.workspace,path)
      if(!file)throw Error('未找到工作区文件：'+path)
      await describeDocument(file)
      checkWriteAuthorization()
      document.commit(draft,activateDocument(draft,{file,source:{workspace,path}}))
      return '已切换当前工作稿 · '+path
    }
    const proposal=await proposeDocument(draft,args)
    checkWriteAuthorization()
    document.commit(draft,{...draft,proposal})
    return '已生成待审阅建议 · '+proposal.after.name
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

import {localFile, workspaceFile, workspaceIdentity, workspacePaths, workspaceRelativePath, workspaceSubdirectory, type WorkspaceDirectory} from './workspaceFiles'

