import {openWord, paragraphText} from '../demos/file-diff/compare.js'

const maxFileBytes = 32 * 1024 * 1024
const chunkLength = 64 * 1024
const encodings = ['utf-8','utf-16le','utf-16be','gb18030'] as const

function integer(value: unknown, fallback: number, minimum: number, message: string) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) throw Error(message)
  return value
}

function textChunk(text: string, offset: number) {
  if (offset > text.length) throw Error('文本偏移量超出正文长度')
  if (text.charCodeAt(offset) >= 0xdc00 && text.charCodeAt(offset) <= 0xdfff) {
    throw Error('偏移量位于字符中间，请使用上次返回的 nextOffset')
  }
  let end = Math.min(text.length,offset+chunkLength)
  if (text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end--
  return {text:text.slice(offset,end),nextOffset:end<text.length?end:undefined}
}

function plainText(bytes: Uint8Array, requested: unknown) {
  const detected=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8'
  const encoding=encodings.find(value=>value===requested)??detected
  if(requested!==undefined&&requested!==encoding)throw Error('不支持该文本编码')
  let text: string
  try {
    text=new TextDecoder(encoding,{fatal:true}).decode(bytes)
  } catch {
    throw Error('无法按 '+encoding+' 解码。若已知编码，可指定 encoding')
  }
  if (/[\u0000-\u0008\u000e-\u001f]/u.test(text)) throw Error('文件含二进制数据，无法作为文本读取')
  return text
}

async function readPdfPage(bytes: Uint8Array, page: number, offset: number) {
  const {getDocument} = await import('./pdfDocument')
  const task=getDocument({data:bytes})
  try{
    const pdf=await task.promise
    if(page>pdf.numPages)throw Error('PDF 页码超出范围')
    const {items}=await (await pdf.getPage(page)).getTextContent()
    const text=items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('')
    const chunk=textChunk(text,offset)
    return {format:'pdf',page,totalPages:pdf.numPages,...chunk,
      nextPage:chunk.nextOffset===undefined&&page<pdf.numPages?page+1:undefined,
      note:text.trim()?undefined:'本页没有可提取的文本层'}
  }finally{
    await task.destroy()
  }
}

export async function readFileText(file: File, path: string, args: Record<string,unknown>) {
  if (file.size>maxFileBytes) throw Error('文件超过 32 MiB 读取上限')
  const offset=integer(args.offset,0,0,'请提供有效的文本偏移量')
  const bytes=await file.arrayBuffer()
  const data=new Uint8Array(bytes)
  if (/\.pdf$/i.test(file.name)||new TextDecoder().decode(data.subarray(0,5))==='%PDF-') {
    const page=integer(args.page,1,1,'请提供有效的 PDF 页码')
    return JSON.stringify({path,...await readPdfPage(data,page,offset)})
  }
  if(args.page!==undefined)throw Error('页码仅适用于 PDF')
  if (/\.docx$/i.test(file.name)) {
    const {paragraphs}=await openWord(bytes)
    return JSON.stringify({path,format:'docx',...textChunk(paragraphs.map(paragraphText).join('\n'),offset)})
  }
  return JSON.stringify({path,format:'text',...textChunk(plainText(data,args.encoding),offset)})
}
