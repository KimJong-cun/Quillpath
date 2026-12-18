import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Download} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {SourcePreview} from './SourcePreview'
import {PreviewZoom, type Zoom} from './PreviewZoom'
import {OfficePagination} from './OfficePagination'
import type {WorkspaceFile} from './workspaceFiles'
import scrollbarStyles from './scrollbars.css?inline'

const textLimit = 256 * 1024
const docxFrame = `<!doctype html><html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>
${scrollbarStyles}
html{overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain}
.docx-wrapper{box-sizing:border-box;min-width:100%;width:max-content}
/* Word page sizes rendered inline take precedence over the fallback width. */
.docx-wrapper > section.docx{width:8.5in;overflow-wrap:anywhere}
.docx-wrapper > section.docx span{overflow-wrap:anywhere}
</style>
</head><body style="margin:0;background:#e9ede8"></body></html>`

type Content = {kind: 'text', text: string, truncated: boolean}
  | {kind: 'binary', hex: string} | {kind: 'image' | 'audio' | 'video' | 'docx' | 'pptx'}

async function readPreview(file: File): Promise<Content> {
  if (/\.docx$/i.test(file.name)) return {kind: 'docx'}
  if (/\.pptx$/i.test(file.name)) return {kind: 'pptx'}
  if (file.type.startsWith('image/')) return {kind: 'image'}
  if (file.type.startsWith('audio/')) return {kind: 'audio'}
  if (file.type.startsWith('video/')) return {kind: 'video'}
  const bytes = new Uint8Array(await file.slice(0, textLimit).arrayBuffer())
  const utf16 = (bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 254 && bytes[1] === 255)
  try {
    const encoding = utf16 ? (bytes[0] === 255 ? 'utf-16le' : 'utf-16be') : 'utf-8'
    const clipped = file.size > textLimit
    const text = new TextDecoder(encoding, {fatal: true}).decode(bytes, {stream: clipped})
    if (!/[\x00-\x08\x0b\x0e-\x1f]/.test(text)) {
      const lines = text.replace(/\r\n?/g, '\n').split('\n', 5001)
      return {kind: 'text', text: lines.slice(0, 5000).join('\n'), truncated: clipped || lines.length > 5000}
    }
  } catch {
    // This file cannot be decoded as UTF text.
  }
  const hex = Array.from(bytes.subarray(0, 256), byte => byte.toString(16).padStart(2, '0'))
  const rows = []
  for (let offset = 0; offset < hex.length; offset += 16) {
    rows.push(`${offset.toString(16).padStart(4, '0')}  ${hex.slice(offset, offset + 16).join(' ')}`)
  }
  return {kind: 'binary', hex: rows.join('\n')}
}

function DocxPreview({file, zoom, onFit}: {file: File, zoom: number, onFit: (fit: number) => void}) {
  const viewport = useRef<HTMLIFrameElement>(null)
  const [frame, setFrame] = useState<Document>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [plain, setPlain] = useState<string[]>()
  useLayoutEffect(() => {
    if (frame) frame.body.style.zoom = `${zoom}%`
  }, [frame, zoom])
  useLayoutEffect(() => {
    const iframe = viewport.current
    if (status !== 'ready' || !frame || !iframe) return
    const wrapper = frame.querySelector<HTMLElement>('.docx-wrapper')
    if (!wrapper) return
    const style = iframe.contentWindow!.getComputedStyle(wrapper)
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
    const width = Array.from(wrapper.querySelectorAll<HTMLElement>(':scope > section'))
      .reduce((widest, page) => Math.max(widest, page.offsetWidth), 0) + padding
    if (width <= 0) return
    function updateFit() {
      const available = iframe!.contentDocument?.documentElement.clientWidth ?? 0
      if (available) onFit(Math.max(1, Math.min(100, Math.floor(100 * available / width))))
    }
    updateFit()
    const observer = new ResizeObserver(updateFit)
    observer.observe(iframe)
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [frame, status, onFit])
  useEffect(() => {
    if (!frame) return
    let active = true
    const stopLink = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.('a')) event.preventDefault()
    }
    frame.body.addEventListener('click', stopLink)
    async function render(frame: Document) {
      const [{parseAsync, renderDocument}, bytes] = await Promise.all([
        import('docx-preview'), file.arrayBuffer(),
      ])
      if (!active) return
      const options = {renderAltChunks: false, useBase64URL: true}
      const document = await parseAsync(bytes, options)
      const nodes = await renderDocument(document, options)
      if (!active) return

      // Keep the frame's own stylesheet and resource policy in the head.
      const content = frame.createDocumentFragment()
      const styles = frame.createDocumentFragment()
      for (const node of nodes) {
        (node.nodeName === 'STYLE' ? styles : content).appendChild(node)
      }
      if (!content.querySelector('.docx-wrapper > section')) {
        throw Error('缺少可显示的页面')
      }
      frame.head.append(styles)
      frame.body.replaceChildren(content)
      setStatus('ready')
    }
    void render(frame).catch(async () => {
      if (!active) return
      try {
        const {openWord, paragraphText} = await import('../demos/file-diff/compare.js')
        const {paragraphs} = await openWord(await file.arrayBuffer())
        const text = paragraphs.map(paragraphText)
        if (active && text.some(line => line.trim())) setPlain(text)
      } catch {
        // An unreadable archive has neither a rendered page nor recoverable body text.
      }
      if (active) setStatus('failed')
    })
    return () => {
      active = false
      frame.body.removeEventListener('click', stopLink)
    }
  }, [file, frame])
  return <>
    {status === 'loading' && <div className="pdfLoading loadingStatus" role="status">正在加载 Word 文档…</div>}
    {status === 'failed' && (plain ? <article className="webArticle" style={{zoom:zoom/100}}>
      <small>正文预览 · 原版式未能载入</small>{plain.map((line,i)=><p key={i}>{line}</p>)}
    </article> : <div className="filePreviewStatus" role="alert">无法预览此 Word 文档。请检查文件是否完整，或下载原稿打开。</div>)}
    <iframe ref={viewport} className="docxPreview" title="Word 文档预览" sandbox="allow-same-origin" srcDoc={docxFrame}
      hidden={status !== 'ready'} onLoad={event => {
        const document = event.currentTarget.contentDocument
        if (document?.URL === 'about:srcdoc') setFrame(document)
      }}/>
  </>
}

function ImageArea({zoom,change,children}:{zoom:Zoom,change:(zoom:Zoom)=>void,children:React.ReactNode}){
  const area=useRef<HTMLDivElement>(null)
  const drag=useRef<{x:number,y:number}|null>(null)
  useEffect(()=>{
    const element=area.current!
    function wheel(event:WheelEvent){
      if(!event.deltaY)return
      event.preventDefault()
      const next=(zoom==='auto'?100:zoom)+(event.deltaY<0?10:-10)
      change(Math.max(50,Math.min(200,next)))
    }
    element.addEventListener('wheel',wheel,{passive:false})
    return ()=>element.removeEventListener('wheel',wheel)
  },[zoom,change])
  return <div ref={area} className="filePreview filePreviewImage" title="滚轮缩放 · 拖动平移 · 双击切换原尺寸和自动适应"
    onDoubleClick={()=>change(zoom==='auto'?100:'auto')}
    onDragStart={event=>event.preventDefault()}
    onPointerDown={event=>{
      if(event.button!==0)return
      const element=event.currentTarget
      element.setPointerCapture(event.pointerId)
      drag.current={x:event.clientX+element.scrollLeft,y:event.clientY+element.scrollTop}
    }}
    onLostPointerCapture={()=>{drag.current=null}}
    onPointerMove={event=>{
      if(!drag.current)return
      event.currentTarget.scrollTo(drag.current.x-event.clientX,drag.current.y-event.clientY)
    }}>{children}</div>
}

export function FilePreview({source, onOpen, initialZoom, onZoom, showReadError}: {
  source: WorkspaceFile, onOpen: (url: string) => void,
  initialZoom?: Zoom, onZoom: (zoom: Zoom) => void, showReadError?: boolean,
}) {
  const [loaded, setLoaded] = useState<{source: WorkspaceFile} &
    ({file: File, url: string, content: Content} | {error: string})>()
  const [sourceMode, setSourceMode] = useState(false)
  const [wordPagination, setWordPagination] = useState(false)
  const [zoom, setZoom] = useState<Zoom>(initialZoom ?? 'auto')
  const [fit, setFit] = useState(100)
  useEffect(() => {
    let active = true
    let url: string | undefined
    void source.getFile().then(async file => {
      const content = await readPreview(file)
      if (!active) return
      url = URL.createObjectURL(file)
      setLoaded({source, file, url, content})
    }).catch(error => {if (active) setLoaded({source,error: error instanceof Error ? error.message : ''})})
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [source])

  if (loaded?.source !== source) return <div className="pdfLoading loadingStatus" role="status">正在加载文件…</div>
  if ('error' in loaded) return <div className="filePreviewStatus" role="alert">{showReadError && loaded.error || '无法读取此文件'}</div>
  const {file, url, content} = loaded
  if (content.kind === 'pptx') return <OfficePagination file={file} presentation initialZoom={initialZoom}
    onZoom={onZoom} download={<a aria-label="下载原文件" title="下载原文件" download={file.name} href={url}><Download/></a>}/>
  if (content.kind === 'docx' && wordPagination) return <>
    <div className="readerTools fileTools">
      <button onClick={() => setWordPagination(false)}>返回快速预览</button>
      <a aria-label="下载文件" download={file.name} href={url}><Download/></a>
    </div>
    <OfficePagination file={file}/>
  </>
  const percent = zoom === 'auto' ? fit : zoom
  const markdown = content.kind === 'text' && /\.(md|markdown)$/i.test(file.name)
  let view
  switch (content.kind) {
    case 'docx': view = <DocxPreview file={file} zoom={percent} onFit={setFit}/>; break
    case 'image': view = <img className="imagePreview" style={zoom==='auto'?{maxHeight:'100%'}:{maxWidth:'none',zoom:percent/100}} src={url} alt={file.name}/>; break
    case 'audio': view = <audio controls src={url}/>; break
    case 'video': view = <video controls className="imagePreview" src={url}/>; break
    case 'binary': view = <div className="filePreviewStatus"><p>二进制预览 · 前 {Math.min(file.size, 256)} 字节</p><pre>{content.hex}</pre></div>; break
    case 'text': view = <>
      {content.truncated && <div className="filePreviewStatus">当前显示文件开头，下载可查看完整内容。</div>}
      {markdown && !sourceMode ? <article className="markdown fileMarkdown"><Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
        a: ({href, children}) => href && /^https?:\/\//i.test(href)
          ? <a href={href} onClick={event => {event.preventDefault(); onOpen(href)}}>{children}</a>
          : <span>{children}</span>,
        img: ({alt}) => <span>{alt}</span>,
      }}>{content.text}</Markdown></article> : <SourcePreview name={file.name} text={content.text}/>}
    </>; break
  }
  return <>
    <div className="readerTools fileTools">
      {content.kind === 'docx' && window.eiagentDesktop &&
        <button onClick={() => setWordPagination(true)}>Word 分页预览</button>}
      {markdown && <>
        <button aria-pressed={!sourceMode} onClick={() => setSourceMode(false)}>预览</button>
        <button aria-pressed={sourceMode} onClick={() => setSourceMode(true)}>源码</button>
      </>}
      <PreviewZoom zoom={zoom} fit={fit} onChange={next => {setZoom(next); onZoom(next)}}/>
      <a aria-label="下载文件" download={file.name} href={url}><Download/></a>
    </div>
    {content.kind === 'docx' ? <div className="filePreview filePreviewDocx">{view}</div>
      : content.kind === 'image' ? <ImageArea zoom={zoom} change={next=>{setZoom(next);onZoom(next)}}>{view}</ImageArea>
      : <div className="filePreview"><div style={{zoom: `${percent}%`}}>{view}</div></div>}
  </>
}
