import {documentRevision} from './documents'
import type {Artifact} from './subagent'
import type {WorkspaceDirectory} from './workspaceFiles'

// Only attach observations read from the verified copy, never a model-supplied preview.
export async function evidenceFor(workspace:WorkspaceDirectory,artifact:Artifact,pages?:number){
  if(!workspace.readAgentCopy)throw Error('无法读取核验副本')
  const file=await workspace.readAgentCopy(artifact.copy,true)
  const bytes=await file.arrayBuffer()
  if(!bytes.byteLength||await documentRevision(bytes)!==artifact.hash)throw Error('产物为空或版本已变化：'+artifact.path)
  const info={copy:artifact.copy,sha256:artifact.hash,bytes:bytes.byteLength}
  if(pages!==undefined){
    const result=await window.eiagentDesktop!.previewWordPdf(bytes)
    if('error' in result||!result.pages)throw Error('无法核验 Word 页数：'+('error' in result?result.error:'未返回页数'))
    if(result.pages!==pages)throw Error(`Word 实际 ${result.pages} 页，要求 ${pages} 页。调整内容和排版后重新生成，不得填充空白页。`)
    return {...info,pages}
  }
  if(/\.(csv|tsv)$/i.test(artifact.path)){
    const lines=(await file.text()).trim().split(/\r?\n/).filter(l=>l.trim())
    const delimiter=/\.tsv$/i.test(artifact.path)?'\t':','
    if(lines.length<2||!lines[0].includes(delimiter)||lines.slice(1).some(l=>!l.includes(delimiter)||!l.replace(/[,\s"\t]/g,'')))throw Error('表格缺少有效记录：'+artifact.path)
    return {...info,lines:lines.length,sample:lines.slice(0,3).map(s=>s.slice(0,400))}
  }
  if(/\.json$/i.test(artifact.path)){
    const data=JSON.parse(await file.text())
    const rows=Array.isArray(data)?data:data?.rows
    if(data?.synthetic||data?.partial||data?.nextOffset!=null||!Array.isArray(rows)||!rows.length||!rows.some(r=>r&&typeof r==='object'&&Object.values(r).some(v=>v!=null&&v!=='')))throw Error('需要完整、非模拟且有有效行的数据表')
    return {...info,source:data.source,url:data.url,series:data.series,count:rows.length,quality:data.quality,sample:JSON.stringify(rows.slice(0,2)).slice(0,800)}
  }
  return info
}
