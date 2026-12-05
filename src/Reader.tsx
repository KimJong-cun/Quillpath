import React,{useEffect,useRef,useState} from 'react'
import {getDocument,GlobalWorkerOptions,type PDFDocumentProxy} from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {ChevronLeft,ChevronRight,Minus,Plus,Download} from 'lucide-react'
GlobalWorkerOptions.workerSrc=worker
export function Reader({url,page,onPage}:{url:string,page:number,onPage:(p:number)=>void}){
  const [pdf,setPdf]=useState<PDFDocumentProxy>()
  const [zoom,setZoom]=useState(100),[ready,setReady]=useState(false),[error,setError]=useState('')
  const canvas=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    let active=true
    const task=getDocument(url)
    task.promise.then(doc=>{if(active)setPdf(doc)}).catch(()=>{if(active)setError('无法打开此 PDF')})
    return ()=>{active=false;void task.destroy()}
  },[url])
  useEffect(()=>{
    if(!pdf||!canvas.current)return
    let active=true,job:ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']>|undefined
    setReady(false)
    pdf.getPage(page).then(async p=>{
      if(!active)return
      const el=canvas.current!,viewport=p.getViewport({scale:2*zoom/100})
      el.width=viewport.width;el.height=viewport.height
      job=p.render({canvasContext:el.getContext('2d')!,viewport})
      await job.promise
      if(active)setReady(true)
    }).catch(()=>{if(active)setError('页面渲染失败')})
    return ()=>{active=false;job?.cancel()}
  },[pdf,page,zoom])
  return <><div className="readerTools"><button aria-label="上一页" disabled={page<=1} onClick={()=>onPage(page-1)}><ChevronLeft/></button><span>{page} / {pdf?.numPages||'…'}</span><button aria-label="下一页" disabled={!pdf||page>=pdf.numPages} onClick={()=>onPage(page+1)}><ChevronRight/></button><i/><button aria-label="缩小" disabled={zoom<=50} onClick={()=>setZoom(zoom-10)}><Minus/></button>{zoom}%<button aria-label="放大" disabled={zoom>=200} onClick={()=>setZoom(zoom+10)}><Plus/></button><a aria-label="下载 PDF" download href={url}><Download/></a></div><div className="paperArea">{error||<canvas ref={canvas} aria-label="PDF 页面" data-page={page} data-ready={ready} style={{width:zoom+'%'}}/>}</div></>
}
