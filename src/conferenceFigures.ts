import {z} from 'zod'
import {workspaceFile,workspaceIdentity,workspacePaths,workspaceSubdirectory,type WorkspaceDirectory} from './workspaceFiles'
import {documentRevision,type DocumentSource} from './documents'

export const illustration=z.object({
  path:z.string().trim().min(1),caption:z.string().trim().min(1),
  section:z.number().int().positive(),source:z.string().trim().min(1),specialty:z.string().trim()
})
type Figure=z.infer<typeof illustration>
export const conferenceRules='EI 会议每篇至少4张独立图片，其中至少2张专业特有图。每图回答不同问题，表格、同图子图、重复导出、截图和装饰不补足数量。折线图、柱状图、散点图及通用流程图均不算专业图。专业图须体现研究对象特有的结构、机理、空间关系或观测证据。'
export const figureFormat=conferenceRules+' 规划时在 figures 列出图型、问题、对应文件、依据与位置。写作时 figures 仅保留表格，另返回 illustrations 数组，按首次出现顺序列出每图 {"path":"从 imageFiles 原样选取","caption":"不含编号的图题，明确图型","source":"稿件或结果表的完整相对路径","section":2,"specialty":"专业特有信息与可核验证据，常规图填空字符串"}。section 从1起算，正文相应节逐图引用 Fig. 1 或图1，不手写图片链接。评审时逐图核实专业性和图文对应，通用图换名不得通过，无法确认的内容如实记录。在评审 JSON 中追加 specialtyFigures 数字数组，只列独立认可的专业图序号，从1开始。'

export async function imageFiles(workspace:WorkspaceDirectory){
  const files:string[]=[]
  for(const root of ['论文图表','交付文档']){
    const dir=await workspaceSubdirectory(workspace,root)
    if(dir)for await(const path of workspacePaths(dir,root+'/')){
      if(/\.(png|jpe?g|webp)$/i.test(path)&&!/(?:preview|预览|缩略图|占位数据)/i.test(path))files.push(path)
    }
  }
  return files
}

const ordinary=/折线|柱状|条形图|散点|曲线图|通用流程|一般流程|普通流程|generic (?:framework|diagram)|通用框架|柱形|条形|(?:line|bar|scatter)\s*(?:chart|plot|graph)|generic flowchart/i
export function figureIssues(figs:Figure[],sections:{text:string}[],sources:string[],files:string[],approved:number[]){
  const issues:string[]=[]
  const unique=(key:'path'|'caption')=>new Set(figs.map(f=>f[key].toLowerCase())).size
  if(figs.length<4||unique('path')!==figs.length||unique('caption')!==figs.length)issues.push('至少4张不同文件、不同图题的图片，表格不计')
  const special=figs.filter((f,i)=>approved.includes(i+1)&&f.specialty&&!ordinary.test(f.caption))
  if(new Set(special.map(f=>f.specialty)).size<2)issues.push('至少2张专业特有图，需分别说明专业信息并由评审确认图号')
  figs.forEach((f,i)=>{
    if(!files.includes(f.path)||!sources.includes(f.source))issues.push('图'+(i+1)+'文件或依据不在输入清单')
    const text=sections[f.section-1]?.text??''
    if((i&&f.section<figs[i-1].section)||!new RegExp('(图|Fig(?:ure)?\\.?)\\s*'+(i+1)+'(?!\\d)','i').test(text))issues.push('核对图'+(i+1)+'的章节顺序和正文引用')
  })
  return issues
}

export async function verifyImages(workspace:WorkspaceDirectory,figs:Figure[],inputs:DocumentSource[]){
  const hashes=new Set<string>()
  for(const {path} of figs){
    const file=await workspaceFile(workspace,path,true)
    if(!file)throw Error('缺少图片 '+path)
    const bitmap=await createImageBitmap(file)
    bitmap.close()
    const revision=await documentRevision(await file.arrayBuffer())
    if(hashes.has(revision))throw Error('重复图片文件，请替换 '+path)
    hashes.add(revision)
    inputs.push({path,revision,workspace:workspaceIdentity(workspace)})
  }
}

export function sectionImages(figs:Figure[],section:number){
  return figs.flatMap((f,i)=>{
    if(f.section!==section)return []
    const relative=f.path.startsWith('交付文档/')?f.path.slice('交付文档/'.length):'../'+f.path
    const link=relative.replace(/[% #?()<>]/g,c=>'%'+c.charCodeAt(0).toString(16))
    const caption='Fig. '+(i+1)+'. '+f.caption.replace(/[\r\n]+/g,' ')
    return ['!['+caption.replace(/[[\]\\]/g,'\\$&')+']('+link+')\n\n'+caption]
  })
}
