import {useEffect, useState} from 'react'
import {Download} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {SourcePreview} from './SourcePreview'
import {PreviewZoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'

const textLimit = 256 * 1024
const docxFrame = `<!doctype html><html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
</head><body style="margin:0;background:#e9ede8"></body></html>`

type Content = {kind: 'text', text: string, truncated: boolean}
  | {kind: 'binary', hex: string} | {kind: 'image' | 'audio' | 'video' | 'docx'}

async function readPreview(file: File): Promise<Content> {
  if (/\.docx$/i.test(file.name)) return {kind: 'docx'}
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

function DocxPreview({file, zoom}: {file: File, zoom: number}) {
  const [frame, setFrame] = useState<Document>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    if (frame) frame.body.style.zoom = `${zoom}%`
  }, [frame, zoom])
  useEffect(() => {
    if (!frame) return
    let active = true
    const stopLink = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.('a')) event.preventDefault()
    }
    frame.body.addEventListener('click', stopLink)
    void import('docx-preview').then(async ({renderAsync}) => {
      if (!active) return
      await renderAsync(file, frame.body, frame.head, {renderAltChunks: false, useBase64URL: true})
      if (active) setStatus('ready')
    }).catch(() => {if (active) setStatus('failed')})
    return () => {
      active = false
      frame.body.removeEventListener('click', stopLink)
    }
  }, [file, frame])
  return <>
    {status === 'loading' && <div className="pdfLoading loadingStatus" role="status">正在加载 Word 文档…</div>}
    {status === 'failed' && <div className="filePreviewStatus" role="alert">无法预览此 Word 文档</div>}
    <iframe className="docxPreview" title="Word 文档预览" sandbox="allow-same-origin" srcDoc={docxFrame}
      hidden={status !== 'ready'} onLoad={event => setFrame(event.currentTarget.contentDocument ?? undefined)}/>
  </>
}

export function FilePreview({source, onOpen, initialZoom, onZoom}: {
  source: WorkspaceFile, onOpen: (url: string) => void,
  initialZoom?: number, onZoom: (zoom: number) => void,
}) {
  const [loaded, setLoaded] = useState<{file: File, url: string, content: Content}>()
  const [error, setError] = useState(false)
  const [sourceMode, setSourceMode] = useState(false)
  const [zoom, setZoom] = useState(initialZoom ?? 100)
  useEffect(() => {
    let active = true
    let url: string | undefined
    void source.getFile().then(async file => {
      const content = await readPreview(file)
      if (!active) return
      url = URL.createObjectURL(file)
      setLoaded({file, url, content})
    }).catch(() => {if (active) setError(true)})
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [source])

  if (error) return <div className="filePreviewStatus" role="alert">无法读取此文件</div>
  if (!loaded) return <div className="pdfLoading loadingStatus" role="status">正在加载文件…</div>
  const {file, url, content} = loaded
  const markdown = content.kind === 'text' && /\.(md|markdown)$/i.test(file.name)
  let view
  switch (content.kind) {
    case 'docx': view = <DocxPreview file={file} zoom={zoom}/>; break
    case 'image': view = <img className="imagePreview" src={url} alt={file.name}/>; break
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
      {markdown && <>
        <button aria-pressed={!sourceMode} onClick={() => setSourceMode(false)}>预览</button>
        <button aria-pressed={sourceMode} onClick={() => setSourceMode(true)}>源码</button>
      </>}
      <PreviewZoom zoom={zoom} onChange={next => {setZoom(next); onZoom(next)}}/>
      <a aria-label="下载文件" download={file.name} href={url}><Download/></a>
    </div>
    {content.kind === 'docx' ? <div className="filePreview filePreviewDocx">{view}</div>
      : <div className="filePreview"><div style={{zoom: `${zoom}%`}}>{view}</div></div>}
  </>
}
