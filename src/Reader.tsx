import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {getDocument, GlobalWorkerOptions, type PDFPageProxy, type RenderTask} from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {ChevronLeft, ChevronRight, Download} from 'lucide-react'
import {PreviewZoom, type Zoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'

GlobalWorkerOptions.workerSrc = worker

export type ReadingPosition = {page: number, progress: number, zoom: Zoom}
type Page = {source: PDFPageProxy | null, aspect: number}
const start: ReadingPosition = {page: 1, progress: 0, zoom: 'auto'}

function PageCanvas({source}: {source: PDFPageProxy}) {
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
    <canvas ref={canvas} aria-label={`PDF 第 ${source.pageNumber} 页`} data-page={source.pageNumber} data-ready={ready}/>
    {!ready && !failed && <span className="pdfPageError loadingStatus" role="status">正在绘制页面…</span>}
    {failed && <span className="pdfPageError">页面渲染失败</span>}
  </>
}

export function Reader({url, source, position, onPosition}: {
  url: string, source?: WorkspaceFile, position?: ReadingPosition, onPosition: (position: ReadingPosition) => void
}) {
  const reading = useRef(position ?? start)
  const [pages, setPages] = useState<Page[]>([])
  const [page, setPage] = useState(reading.current.page)
  const [zoom, setZoom] = useState(reading.current.zoom)
  const [error, setError] = useState('')
  const [downloadUrl, setDownloadUrl] = useState(url)
  const [nearby, setNearby] = useState<Set<number>>(() => new Set())
  const area = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const lastScrollTop = useRef(0)

  useEffect(() => {
    let active = true
    let localUrl: string | undefined
    let task: ReturnType<typeof getDocument> | undefined
    async function load() {
      if (source) {
        const file = await source.getFile()
        if (!active) return
        localUrl = URL.createObjectURL(file)
        setDownloadUrl(localUrl)
      }
      task = getDocument(localUrl ?? url)
      const pdf = await task.promise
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
      if (active) setError('无法打开此 PDF')
    })
    return () => {
      active = false
      void task?.destroy().catch(() => {})
      if (localUrl) URL.revokeObjectURL(localUrl)
    }
  }, [url, source])

  useLayoutEffect(() => {
    const scroller = area.current
    if (!scroller || !pages.length) return
    scroller.scrollTop = reading.current.progress * (scroller.scrollHeight - scroller.clientHeight)
    lastScrollTop.current = scroller.scrollTop
  }, [pages, zoom])

  useEffect(() => {
    if (!pages.length || !stack.current || !area.current) return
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
  }, [pages])

  function savePosition(nextPage: number, scroller: HTMLDivElement) {
    const range = scroller.scrollHeight - scroller.clientHeight
    const progress = range > 0 ? scroller.scrollTop / range : 0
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
      savePosition(elements.length, scroller)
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
    savePosition(first + 1, scroller)
  }

  function goToPage(nextPage: number) {
    const scroller = area.current
    const target = stack.current?.children[nextPage - 1] as HTMLElement | undefined
    if (!scroller || !target) return
    scroller.scrollTop = target.offsetTop
    savePosition(nextPage, scroller)
  }

  function changeZoom(nextZoom: Zoom) {
    reading.current = {...reading.current, zoom: nextZoom}
    onPosition(reading.current)
    setZoom(nextZoom)
  }

  return <>
    <div className="readerTools">
      <button aria-label="上一页" disabled={page <= 1} onClick={() => goToPage(page - 1)}><ChevronLeft/></button>
      <output aria-label="PDF 当前页">{page} / {pages.length || '…'}</output>
      <button aria-label="下一页" disabled={page >= pages.length} onClick={() => goToPage(page + 1)}><ChevronRight/></button>
      <i/>
      <PreviewZoom zoom={zoom} onChange={changeZoom}/>
      {downloadUrl && <a aria-label="下载 PDF" download={source?.name || true} href={downloadUrl}><Download/></a>}
    </div>
    <div ref={area} className="paperArea" role="region" aria-label="PDF 页面预览" tabIndex={0}
      onScroll={event => updateFromScroll(event.currentTarget)}>
      {error ? <div role="alert">{error}</div> : !pages.length
        ? <div className="pdfLoading loadingStatus" role="status">正在加载 PDF…</div>
        : <div ref={stack} className="pdfPages" style={{width: `${zoom === 'auto' ? 100 : zoom}%`}}>
        {pages.map(({source, aspect}, index) => {
          const number = index + 1
          return <div key={number} className="pdfPage" data-pdf-page={number} style={{aspectRatio: aspect}}>
            {source ? nearby.has(number) && <PageCanvas source={source}/> : <span className="pdfPageError">页面渲染失败</span>}
          </div>
        })}
      </div>}
    </div>
  </>
}
