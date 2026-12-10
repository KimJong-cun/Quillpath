import {activateDocument, describeDocument, latestDocumentWork, proposeDocument, sameDocumentSource, type DocumentAccess, type DocumentWork} from './documents'
import {readFileText} from './fileReading'
import type {ImageRequest} from './imageTools'
import {isOfficeTool,isOfficeWrite,officeDescriptions,officeFields,officeLabels,officeRequired,type OfficeAccess} from './officeTools'
import {browserDescriptions,browserFields,browserLabels,isBrowserTool,type BrowserAccess} from './browserTools'

const codeLabels={write_file:'创建或更新工作区文本文件',run_program:'运行本机程序',process_status:'查看运行状态和输出',stop_program:'停止本次启动的程序'} as const
export const labels={...codeLabels,...officeLabels,...browserLabels,browser_search:'用内置浏览器搜索',provider_search:'使用供应商原生搜索',clock:'查看当前时间',calculate:'四则运算',list_files:'列出工作区文件',read_text:'按路径读取文件文本',write_text:'生成授权文件的修改建议',read_document:'读取当前或切换前的工作稿',open_document:'切换当前工作稿',write_document:'生成待审阅的文档建议',generate_image:'生成图片'}
export type ToolName=keyof typeof labels
export type SearchMode='browser'|'provider'
export type OutputFile=Pick<FileSystemFileHandle,'name'|'getFile'|'createWritable'>
export const modes=["询问我","只读","AI 自行决定","全部同意"] as const
export type Mode=typeof modes[number]
type ImageAccess={skill:string, service:string, generate:(input:ImageRequest, signal:AbortSignal)=>Promise<string[]>}
export function policy(mode:Mode,workspace?:WorkspaceDirectory,output?:OutputFile,document?:DocumentAccess,image?:ImageAccess,office?:OfficeAccess):Access{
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
  if(image&&workspace?.desktopId&&mode!=='只读')allowed.push('generate_image')
  if(workspace?.desktopId && window.eiagentDesktop?.workspace.code && mode!=='只读')allowed.push('write_file','run_program','process_status','stop_program')
  if(office&&workspace?.desktopId)allowed.push(...(Object.keys(officeLabels) as (keyof typeof officeLabels)[]).filter(name=>mode!=='只读'||!isOfficeWrite(name)))
  return {mode,allowed,workspace,output,document,image,office}
}
export type Access={mode:Mode,allowed:ToolName[],workspace?:WorkspaceDirectory,output?:OutputFile,document?:DocumentAccess,image?:ImageAccess,office?:OfficeAccess,browser?:BrowserAccess,
  withoutBrowser?:Access,
  openSearch?:(query:string,signal:AbortSignal,checkAuthorization:()=>void)=>Promise<boolean>,
  runCode?:(name:ToolName,args:Record<string,unknown>,signal:AbortSignal,checkAuthorization:()=>void)=>Promise<unknown>,
  observeDocument?:(path:string)=>void,
  stageText?:(file:OutputFile,text:string,checkAuthorization:()=>void)=>Promise<void>}
export function withBrowserAccess(access:Access,browser:BrowserAccess):Access{
  const allowed=[...access.allowed]
  if(browser.shared){
    allowed.push('browser_read')
    if(access.mode!=='只读')allowed.push('browser_action')
  }else allowed.push('browser_share')
  return {...access,allowed,browser,withoutBrowser:access}
}
const searchFields={query:{type:'string',description:'用于公开网页搜索的关键词',maxLength:500}}
const documentVersionFields={
  document_versions:{type:'array',description:'每份修改或另存的文档都要提供原稿与输出路径',items:{type:'object',
    properties:{before_path:{type:'string'},after_path:{type:'string'}},required:['before_path','after_path'],additionalProperties:false}},
  new_documents:{type:'array',items:{type:'string'},description:'从零新建的文档的工作区相对路径'},
}
export function searchQuery(args:Record<string,unknown>){
  const query=typeof args.query==='string'?args.query.trim():''
  if(!query||query.length>500)throw Error('请输入 1 至 500 字符的搜索关键词。')
  return query
}
const fields={...officeFields,...browserFields,browser_search:searchFields,provider_search:searchFields,write_file:{path:{type:'string',description:'工作区相对路径，支持新目录和任意文本扩展名'},text:{type:'string',description:'完整 UTF-8 文件内容，已有文件会被替换'}},run_program:{program:{type:'string',description:'可执行文件名或路径，如 py、python、git。Windows shell 内置命令可通过 powershell.exe 运行'},args:{type:'array',items:{type:'string'},description:'独立参数。程序在工作区根目录运行；运行时间较长时返回任务 ID，可查询输出或停止'}},process_status:{id:{type:'string'}},stop_program:{id:{type:'string'}},clock:{},calculate:{a:{type:'number'},b:{type:'number'},operator:{type:'string',enum:['+','-','*','/']}},list_files:{
  directory:{type:'string',description:'从此工作区相对目录递归列出文件；省略时从工作区根目录开始'},
  format:{type:'string',description:'按扩展名筛选，例如 py、ts、md 或 docx'},
  contains:{type:'string',description:'按相对路径的片段筛选文件，不区分大小写，适用于文件名、扩展名或目录名'},
},read_text:{
  path:{type:'string',description:'默认使用工作区相对路径。读取工作区外的指定文件时使用本机绝对路径。支持纯文本、DOCX 正文和 PDF 文本层。读取参考文件不会切换工作稿'},
  offset:{type:'integer',minimum:0,description:'文本分段偏移量。需要续读时用上一次返回的 nextOffset'},
  page:{type:'integer',minimum:1,description:'仅用于 PDF，默认第 1 页。续读同一页时保留页码；翻页时用 nextPage 并省略 offset'},
  encoding:{type:'string',enum:['utf-8','utf-16le','utf-16be','gb18030'],description:'可选的纯文本编码，默认识别 UTF-8 或带 BOM 的 UTF-16'},
},write_text:{text:{type:'string'}},read_document:{
  previous:{type:'boolean',description:'为 true 时读取最近一次切换前保存的工作稿，例如原 Markdown 修订建议'},
},open_document:{
  path:{type:'string',description:'工作区相对文件路径，例如 论文交付/论文.docx。支持 .docx 和 .md。切换时会检查磁盘文件是否更新，并保留各文件的待审建议'},
},write_document:{
  name:{type:'string',description:'新建时指定 .md 或 .docx 文件名，编辑时省略'},
  text:{type:'string',description:'Markdown 的完整正文。Word 新建时的正文，编辑时追加到正文末尾'},
  replacements:{type:'array',description:'仅限 Word。先读取段落。整段重写且 editable 为 true 时省略 match。局部修改、表格文字或保留混合格式时优先使用 match，要求 exactMatch 为 true。跨格式边界失败时，缩小匹配范围；无法保留原结构时，说明未完成的部分',
    items:{type:'object',properties:{
      paragraph:{type:'integer',minimum:1},
      match:{type:'string',description:'精确替换时提供段落内唯一的原文，不能跨格式、超链接或控制字符边界'},
      text:{type:'string',description:'新的整段正文或匹配位置的新文字'},
    },required:['paragraph','text'],additionalProperties:false}},
},generate_image:{
  prompt:{type:'string',description:'发给图片服务的画面描述。只传入生成图片所需的内容'},
  name:{type:'string',description:'可选的文件名，不含目录和扩展名'},
}}
export const isWriteTool=(name:ToolName)=>isOfficeWrite(name)||name==='browser_action'||name==='run_program'||name==='write_file'||name==='stop_program'||name==='write_text'||name==='write_document'||name==='open_document'||name==='generate_image'
export function requiresToolApproval(name:ToolName,args:Record<string,unknown>,mode:Mode){
  if(name==='browser_search'||name==='provider_search'||name==='browser_read')return false
  if(name==='browser_share')return true
  if(name==='browser_action')return args.action!=='scroll'
  return mode==='询问我'||mode==='AI 自行决定'&&isWriteTool(name)
}
export const isDocumentTool=(name:ToolName)=>name==='read_document'||name==='write_document'||name==='open_document'
export function definitions(access:Access){
  return access.allowed.map(name=>({type:'function',function:{name,description:labels[name]+(
    isOfficeTool(name)?officeDescriptions[name]:
    isBrowserTool(name)?browserDescriptions[name]:
    name==='browser_search'?'。需要联网检索公开资料时用此工具。它将在右栏打开 Bing 搜索结果。公开结果可用 browser_read 直接读取。若页面未共享，先用 browser_share。':
    name==='provider_search'?'。需要联网检索公开资料时用此工具。它返回当前供应商的搜索摘要和来源。回答时引用来源链接。':
    name==='write_text'?'（为 '+access.output?.name+' 生成待审阅内容，用户保留后写入）':
    name==='read_document'?'。当前稿件关联工作区文件时会核对磁盘更新。Word 段落提供 editable（可整段替换）、exactMatch（可尝试原文精确替换）和 tableCell（位于表格单元格内）':
    name==='write_document'?'。修改 Word 或 Markdown 正文时优先用此工具提交文档迭代，回复中会附前后对比。每轮编辑现有稿件前先用 read_document 确认当前内容和段落编号。':
    name==='run_program'?'。修改或另存现有 Word、Markdown 或 PDF 时，必须用 document_versions 逐份指定迭代前后的工作区相对路径，包括另行导出的版本。真正新建的文档用 new_documents 标注，首次生成的 Word 会和空白稿对比。':
    name==='process_status'?'。查询程序状态。若 document_changes 提示缺少原稿，请用同一运行 ID 和 document_versions 补报迭代前后路径。':
    name==='generate_image'?'。使用已配置的图片服务，在工作区「图片」目录保存结果并返回相对路径。'+(access.image?.skill?'\n用户导入的图片 Skill 指引：\n'+access.image.skill:''):
    ''),parameters:{type:'object',properties:name==='run_program'||name==='process_status'?{...fields[name],...documentVersionFields}:fields[name],
      required:isOfficeTool(name)?officeRequired[name]:name==='browser_action'?['action']:name==='generate_image'?['prompt']:name==='read_text'?['path']:name==='list_files'||name==='read_document'||name==='write_document'?[]:Object.keys(fields[name]),additionalProperties:false}}}))
}
export async function executeTool(name:ToolName,args:Record<string,unknown>,access:Access,checkWriteAuthorization:()=>void,signal:AbortSignal){
  if(!access.allowed.includes(name))throw Error('工具权限已关闭')
  if(name==='browser_search'&&access.openSearch){
    checkWriteAuthorization()
    const shared=await access.openSearch(searchQuery(args),signal,checkWriteAuthorization)
    checkWriteAuthorization()
    return shared?'已打开并共享公开搜索结果，请用 browser_read 读取。':'已打开搜索结果。请用 browser_share 请求共享此页。'
  }
  if(isBrowserTool(name)&&access.browser){
    checkWriteAuthorization()
    if(name==='browser_share'){
      if(!access.browser.shared)access.browser.share()
      return '当前网页已共享。请用 browser_read 读取。'
    }
    const result=await access.browser.run(name,args)
    checkWriteAuthorization()
    return JSON.stringify(result)
  }
  if(isOfficeTool(name)&&access.office){
    checkWriteAuthorization()
    const result=await access.office.run(name,args,signal)
    checkWriteAuthorization()
    return JSON.stringify(result)
  }
  if(Object.hasOwn(codeLabels,name) && access.workspace?.desktopId && window.eiagentDesktop){
    checkWriteAuthorization()
    if(access.runCode)return JSON.stringify(await access.runCode(name,args,signal,checkWriteAuthorization))
    return JSON.stringify(await window.eiagentDesktop.workspace.code(access.workspace.desktopId,name,args))
  }
  if(name==='generate_image'&&access.image){
    checkWriteAuthorization()
    const paths=await access.image.generate({prompt:args.prompt,name:args.name},signal)
    return JSON.stringify({savedImages:paths})
  }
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
    if(args.format!==undefined&&(typeof args.format!=='string'||!args.format.trim()))throw Error('请提供文件扩展名')
    if(args.contains!==undefined&&typeof args.contains!=='string')throw Error('请提供文本搜索词')
    const suffix=typeof args.format==='string'?'.'+args.format.trim().replace(/^\./,'').toLowerCase():undefined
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
    if(!isAbsoluteFilePath(args.path))access.observeDocument?.(workspaceRelativePath(args.path))
    return result
  }
  if(isDocumentTool(name)){
    const document=access.document
    if(!document)throw Error('文档工具不可用')
    const draft=document.read()
    if(name==='read_document'){
      const latest=args.previous!==true&&draft?await latestDocumentWork(draft,access.workspace):undefined
      const file=args.previous===true?draft?.previous:latest?.file
      const description=file?await describeDocument(file)
        :args.previous===true?'没有切换前的工作稿':'当前任务没有已应用的工作稿'
      checkWriteAuthorization()
      if(draft!==document.read())throw Error('工作稿已更改，请重新读取')
      if(args.previous!==true){
        document.observedSource=latest?.source
        if(latest?.source&&access.workspace&&latest.source.workspace===workspaceIdentity(access.workspace))access.observeDocument?.(latest.source.path)
      }
      return description
    }
    checkWriteAuthorization()
    if(document.selection){
      const {paragraph,text}=document.selection
      const replacement=Array.isArray(args.replacements)&&args.replacements.length===1 ? args.replacements[0] : undefined
      if(name!=='write_document'||args.text!==undefined||replacement?.paragraph!==paragraph||replacement?.match!==text){
        throw Error('请只使用精确替换修改选中的文字')
      }
    }
    if(name==='open_document'){
      const path=workspaceRelativePath(args.path)
      if(!/\.(docx|md)$/i.test(path)||!access.workspace)throw Error('请选择工作区中的 .docx 或 .md 文件')
      const workspace=workspaceIdentity(access.workspace)
      const source={workspace,path}
      const matches=(work:DocumentWork)=>sameDocumentSource(work.source,source)
      if(draft&&matches(draft)){
        if(draft.proposal)throw Error('请先审阅该文件的建议，再对它继续修改')
        const latest=await latestDocumentWork(draft,access.workspace)
        if(latest.file&&latest.file!==draft.file)await describeDocument(latest.file)
        checkWriteAuthorization()
        if(latest!==draft)document.commit(draft,latest)
        return '已切换当前工作稿 · '+path+(latest.file!==draft.file?'（已读取磁盘更新，请重新读取段落）':'')
      }
      const existing=draft?.other?.find(matches)
      const target=existing?.proposal?existing:await latestDocumentWork<DocumentWork>(existing??{source},access.workspace)
      if(target.file&&target.file!==existing?.file)await describeDocument(target.file)
      checkWriteAuthorization()
      document.commit(draft,activateDocument(draft,target))
      return '已切换当前工作稿 · '+path+(target.proposal?'（已有待审阅建议）':'')
    }
    const latest=draft?await latestDocumentWork(draft,access.workspace):undefined
    const observed=document.observedSource
    const readCurrentSource=sameDocumentSource(observed,latest?.source)
    if ((readCurrentSource&&observed?.revision!==latest?.source?.revision) ||
      (!readCurrentSource&&latest?.file!==draft?.file)) {
      throw Error('磁盘文件已修改，请先重新读取当前工作稿，再生成建议')
    }
    const proposal=await proposeDocument(latest,args)
    if(latest&&(await latestDocumentWork(latest,access.workspace)).file!==latest.file) {
      throw Error('生成建议期间磁盘文件已修改，请重新读取工作稿')
    }
    checkWriteAuthorization()
    document.commit(draft,{...latest,proposal})
    return '已生成待审阅建议 · '+proposal.after.name
  }
  if(name!=='write_text'||!access.output||!access.stageText||typeof args.text!=='string')throw Error('需要授权目标文件和文本')
  await access.stageText(access.output,args.text,checkWriteAuthorization)
  return '已生成待审阅建议 · '+access.output.name
}

export async function writeOutput(file:OutputFile,text:string,checkWriteAuthorization:()=>void,checkRevision:()=>Promise<void>){
  await checkRevision()
  checkWriteAuthorization()
  const stream=await file.createWritable()
  try {
    checkWriteAuthorization()
    await stream.write(text)
    // Closing the stream commits the staged write to the target file.
    checkWriteAuthorization()
    await checkRevision()
    checkWriteAuthorization()
    await stream.close()
  } catch (error) {
    await stream.abort().catch(()=>{})
    throw error
  }
}

import {isAbsoluteFilePath, localFile, workspaceIdentity, workspacePaths, workspaceRelativePath, workspaceSubdirectory, type WorkspaceDirectory} from './workspaceFiles'

