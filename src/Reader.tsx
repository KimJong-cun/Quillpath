import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import type {PDFPageProxy, RenderTask} from 'pdfjs-dist'
import {ChevronLeft, ChevronRight} from 'lucide-react'
import {PreviewZoom, type Zoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'
import type {OcrExtensionStatus, PdfWordProgress} from './desktopStorage'

export type ReadingPosition = {page: number, progress: number, zoom: Zoom}
type Page = {source: PDFPageProxy | null, aspect: number}
const start: ReadingPosition = {page: 1, progress: 0, zoom: 'auto'}
const conversionErrors: Record<string, string> = {
  invalid: '无法读取此 PDF。',
  'too-large': '可转换的 PDF 最大为 50 MB。',
  busy: '另一个 PDF 正在转换，请稍后重试。',
  setup: '尚未安装 PaddleOCR。请按《项目使用说明》配置 PDF 转 Word 环境。',
  install: 'OCR 扩展尚未安装完成。',
  timeout: 'PDF 转换超过 30 分钟。请分成较短的 PDF 后重试。',
  save: '无法保存 Word 文档。请检查保存位置和文件扩展名。',
}

function PdfToWord({url, name}: {url: string, name: string}) {
  const bridge = window.eiagentDesktop
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<PdfWordProgress>()
  const [status, setStatus] = useState<{message: string, failed?: boolean}>()
  const [extension, setExtension] = useState<OcrExtensionStatus>('ready')
  useEffect(() => bridge?.watchOcrExtension?.(setExtension), [bridge])
  if (!bridge) return null

  async function convert() {
    setBusy(true)
    setStatus(undefined)
    setProgress({stage: 'prepare'})
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error('PDF is unavailable')
      const file = await response.blob()
      const result = file.size > 50 * 1024 * 1024
        ? {error: 'too-large'}
        : await bridge!.convertPdfToWord(await file.arrayBuffer(), name, setProgress)
      if ('error' in result) {
        setStatus({message: conversionErrors[result.error] ?? 'PDF 转换失败，请检查文件后重试。', failed: true})
      } else {
        setStatus('saved' in result ? {message: 'Word 文档已保存。'} : undefined)
      }
    } catch {
      setStatus({message: 'PDF 转换失败，请检查文件后重试。', failed: true})
    } finally {
      setBusy(false)
      setProgress(undefined)
    }
  }

  return <>
    <button disabled={busy || extension !== 'ready'} onClick={() => void convert()}>转为 Word</button>
    {(extension === 'pending' || extension === 'packages') && <span role="status">正在下载并安装 OCR 扩展…</span>}
    {extension === 'models' && <span role="status">正在下载并准备 OCR 模型…</span>}
    {extension === 'failed' && <>
      <span role="status">OCR 扩展安装失败，请检查网络后重试。</span>
      <button onClick={() => void bridge.retryOcrExtension().catch(() => {})}>重试安装 OCR</button>
    </>}
    {progress && <div className="pdfConversionProgress">
      {progress.stage === 'prepare' && <span role="status">正在准备 OCR 模型…</span>}
      {progress.stage === 'download' && <>
        <span>下载模型 {progress.model}{progress.percent === undefined ? '' : ` · ${Math.floor(progress.percent)}%`}</span>
        <progress aria-label="模型下载进度" max={100} value={progress.percent}/>
      </>}
      {progress.stage === 'recognize' && <>
        <span>识别 PDF · 已完成 {progress.completed} / {progress.total} 页</span>
        <progress aria-label="识别进度" max={progress.total} value={progress.completed}/>
      </>}
      {progress.stage === 'save' && <span role="status">请选择 Word 文档的保存位置。</span>}
    </div>}
    {status && <span role={status.failed ? 'alert' : 'status'}>{status.message}</span>}
  </>
}

function PageCanvas({source, label}: {source: PDFPageProxy, label: string}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const output = canvas.current!
    const base = source.getViewport({scale: 1})
    let render: RenderTask | undefined
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      if (!width) return
      render?.cancel()
      const scale = Math.min(width * window.devicePixelRatio / base.width, 4096 / Math.max(base.width, base.height))
      const viewport = source.getViewport({scale})
      // Keep the previous bitmap visible until the new size finishes rendering.
      const buffer = document.createElement('canvas')
      buffer.width = Math.max(1, Math.ceil(viewport.width))
      buffer.height = Math.max(1, Math.ceil(viewport.height))
      const job = source.render({canvasContext: buffer.getContext('2d')!, viewport})
      render = job
      void job.promise.then(() => {
        if (render !== job) return
        output.width = buffer.width
        output.height = buffer.height
        output.getContext('2d')!.drawImage(buffer, 0, 0)
        setReady(true)
        setFailed(false)
      }).catch(() => {
        if (render === job) setFailed(true)
      })
    })
    observer.observe(output)
    return () => {
      observer.disconnect()
      render?.cancel()
      render = undefined
    }
  }, [source])

  return <>
    <canvas ref={canvas} aria-label={`${label} 第 ${source.pageNumber} 页`} data-page={source.pageNumber} data-ready={ready}/>
    {!ready && !failed && <span className="pdfPageError loadingStatus" role="status">正在绘制页面…</span>}
    {failed && <span className="pdfPageError">页面渲染失败</span>}
  </>
}

export function Reader({url, target, onTarget, source, wordExportName, position, onPosition, presentation = false, toolbarAction}: {
  target?:{page:number}, onTarget?:()=>void,
  url: string, source?: WorkspaceFile, wordExportName?: string, position?: ReadingPosition, onPosition: (position: ReadingPosition) => void,
  presentation?: boolean, toolbarAction?: React.ReactNode,
}) {
  const label = presentation ? 'PowerPoint' : 'PDF'
  const reading = useRef(position ?? start)
  const [spread,setSpread]=useState(false)
  const [outline,setOutline]=useState<{title:string,page:number}[]>([])
  const [pages, setPages] = useState<Page[]>([])
  const [page, setPage] = useState(reading.current.page)
  const [zoom, setZoom] = useState(reading.current.zoom)
  const [error, setError] = useState('')
  const [pdfUrl, setPdfUrl] = useState(url)
  const [nearby, setNearby] = useState<Set<number>>(() => new Set())
  const area = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const lastScrollTop = useRef(0)

  useEffect(() => {
    let active = true
    let localUrl: string | undefined
    let task: ReturnType<typeof import('./pdfDocument').getDocument> | undefined
    setPages([])
    setOutline([])
    setNearby(new Set())
    setError('')
    setPdfUrl(url)
    async function load() {
      const {getDocument} = await import('./pdfDocument')
      if (!active) return
      if (source) {
        const file = await source.getFile()
        if (!active) return
        localUrl = URL.createObjectURL(file)
        setPdfUrl(localUrl)
      }
      task = getDocument(localUrl ?? url)
      const pdf = await task.promise
      if(!presentation)void (async()=>{
        const nodes=await pdf.getOutline()
        if(!nodes?.length)return
        const items:{title:string,page:number}[]=[]
        async function visit(entries:typeof nodes){
          for(const node of entries){
            if(!active)return
            try{
              const dest=typeof node.dest==='string'?await pdf.getDestination(node.dest):node.dest
              if(dest?.length){
                const index=typeof dest[0]==='number'?dest[0]:await pdf.getPageIndex(dest[0])
                if(index>=0&&index<pdf.numPages)items.push({title:node.title,page:index+1})
              }
            }catch{/* Skip a broken bookmark without losing the remaining outline. */}
            if(node.items?.length)await visit(node.items)
          }
        }
        await visit(nodes)
        if(active)setOutline(items)
      })().catch(()=>{})
      // Reserve each page's actual height before restoring scroll or rendering canvases.
      const layouts = await Promise.all(Array.from({length: pdf.numPages}, async (_, index) => {
        try {
          const source = await pdf.getPage(index + 1)
          const {width, height} = source.getViewport({scale: 1})
          return {source, aspect: width / height}
        } catch {
          return {source: null, aspect: 0}
        }
      }))
      if (!active) return
      const fallback = layouts.find(layout => layout.aspect > 0)?.aspect ?? 0.71
      setPages(layouts.map(layout => layout.aspect ? layout : {...layout, aspect: fallback}))
    }
    void load().catch(() => {
      if (active) setError(presentation ? '无法打开此 PowerPoint 预览' : '无法打开此 PDF')
    })
    return () => {
      active = false
      void task?.destroy().catch(() => {})
      if (localUrl) URL.revokeObjectURL(localUrl)
    }
  }, [url, source, presentation])

  useLayoutEffect(() => {
    const scroller = area.current
    if (!scroller || !pages.length) return
    scroller.scrollTop = reading.current.progress * (scroller.scrollHeight - scroller.clientHeight)
    lastScrollTop.current = scroller.scrollTop
  }, [pages, zoom])

  useEffect(() => {
    if (presentation || !pages.length || !stack.current || !area.current) return
    const observer = new IntersectionObserver(entries => {
      setNearby(previous => {
        const visible = new Set(previous)
        for (const entry of entries) {
          const number = Number((entry.target as HTMLElement).dataset.pdfPage)
          if (entry.isIntersecting) visible.add(number)
          else visible.delete(number)
        }
        return visible
      })
    }, {root: area.current, rootMargin: '100% 0px'})
    for (const element of Array.from(stack.current.children)) observer.observe(element)
    return () => observer.disconnect()
  }, [pages, presentation])

  function savePosition(nextPage: number, scroller: HTMLDivElement) {
    const range = scroller.scrollHeight - scroller.clientHeight
    // scrollTop may be fractional while the two heights are rounded CSS pixels.
    const progress = range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0
    lastScrollTop.current = scroller.scrollTop
    reading.current = {page: nextPage, progress, zoom}
    setPage(nextPage)
    onPosition(reading.current)
  }

  function updateFromScroll(scroller: HTMLDivElement) {
    const elements = stack.current?.children
    const top = scroller.scrollTop
    if (!elements?.length || top === lastScrollTop.current) return
    if (top > 0 && top + scroller.clientHeight >= scroller.scrollHeight - 1) {
      savePosition(spread?Math.ceil(elements.length/2)*2-1:elements.length, scroller)
      return
    }
    // Find the page at the upper third of the reader without measuring every page.
    const anchor = top + Math.min(scroller.clientHeight / 3, (elements[0] as HTMLElement).offsetHeight / 2)
    let first = 0
    let last = elements.length - 1
    while (first < last) {
      const middle = Math.ceil((first + last) / 2)
      if ((elements[middle] as HTMLElement).offsetTop <= anchor) first = middle
      else last = middle - 1
    }
    savePosition(spread?first-first%2+1:first+1, scroller)
  }

  function goToPage(nextPage: number) {
    const scroller = area.current
    if (!scroller) return
    if (presentation) {
      scroller.scrollTop = 0
      scroller.scrollLeft = 0
      savePosition(nextPage, scroller)
      return
    }
    const target = stack.current?.children[nextPage - 1] as HTMLElement | undefined
    if (!target) return
    scroller.scrollTop = target.offsetTop
    savePosition(nextPage, scroller)
  }

  useLayoutEffect(()=>{
    if(!target||!pages.length)return
    goToPage(Math.min(pages.length,Math.max(1,target.page)))
    onTarget?.()
  },[pages,target])
  useLayoutEffect(()=>{if(pages.length)goToPage(reading.current.page)},[spread])

  function changeZoom(nextZoom: Zoom) {
    reading.current = {...reading.current, zoom: nextZoom}
    onPosition(reading.current)
    setZoom(nextZoom)
  }

  const presentationPage = presentation ? page : undefined
  // PDF scroll can change the page counter while the mounted pages stay the same.
  const pageElements = useMemo(() => {
    const visiblePages = presentationPage === undefined ? pages : pages.slice(presentationPage - 1, presentationPage)
    return visiblePages.map(({source, aspect}, index) => {
      const number = presentationPage ?? index + 1
      return <div key={number} className="pdfPage" data-pdf-page={number} style={{aspectRatio: aspect}}>
        {source ? (presentationPage !== undefined || nearby.has(number)) && <PageCanvas source={source} label={label}/> : <span className="pdfPageError">页面渲染失败</span>}
      </div>
    })
  }, [pages, presentationPage, nearby, label])
  const firstPage=spread?page-(page-1)%2:page
  const lastPage=spread?Math.min(firstPage+1,pages.length):page
  return <>
    <div className="readerTools">
      {!presentation&&pages.length>0&&<>
        <select className="pdfOutline" aria-label="PDF 目录" value="" onChange={event=>goToPage(Number(event.target.value))}>
          <option value="" disabled>目录</option>
          {outline.map((item,i)=><option value={item.page} key={i}>{item.title} · {item.page}</option>)}
          {pages.map((_,i)=><option key={'p'+i} value={i+1}>第 {i+1} 页</option>)}
        </select>
        <button aria-pressed={spread} onClick={()=>setSpread(!spread)}>双页</button>
      </>}
      <button aria-label="上一页" disabled={firstPage <= 1} onClick={() => goToPage(firstPage - (spread?2:1))}><ChevronLeft/></button>
      <output aria-label={label + ' 当前页'}>{firstPage}{lastPage>firstPage?'–'+lastPage:''} / {pages.length || '…'}</output>
      <button aria-label="下一页" disabled={lastPage >= pages.length} onClick={() => goToPage(lastPage + 1)}><ChevronRight/></button>
      <i/>
      <PreviewZoom zoom={zoom} onChange={changeZoom}/>
      {!!pages.length && wordExportName && pdfUrl && <PdfToWord url={pdfUrl} name={wordExportName}/>}
      {toolbarAction}
    </div>
    <div ref={area} className="paperArea"
      role="region" aria-label={label + ' 页面预览'} tabIndex={0}
      onScroll={presentation ? undefined : event => updateFromScroll(event.currentTarget)}>
      {error ? <div role="alert">{error}</div> : !pages.length
        ? <div className="pdfLoading loadingStatus" role="status">正在加载 {label}…</div>
        : <div ref={stack} className={spread?"pdfPages spread":"pdfPages"} style={{width: `${zoom === 'auto' ? 100 : zoom}%`}}>
        {pageElements}
      </div>}
    </div>
  </>
}
