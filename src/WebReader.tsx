import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,RefreshCw} from 'lucide-react'
import type {BrowserPage} from './browserTools'
import type {Zoom} from './PreviewZoom'

type Guest=HTMLElement & {goBack():void;goForward():void;reload():void;getURL():string;getWebContentsId():number;
  canGoBack():boolean;canGoForward():boolean;getZoomFactor():number;setZoomFactor(factor:number):void}
const zoomLevels=[50,67,75,80,90,100,110,125,150,175,200]
const browserLayoutWidth=1120
export function WebReader({url,partition,active,shared,onPage,onLoadError,onShare}:{
  url:string, partition?:string, active:boolean, shared:boolean, onPage:(page?:BrowserPage,url?:string)=>void,
  onLoadError:()=>void, onShare:()=>void,
}){
  const host=useRef<HTMLDivElement>(null),guest=useRef<Guest|null>(null)
  const [address,setAddress]=useState(url),[error,setError]=useState('')
  const [history,setHistory]=useState({back:false,forward:false})
  const [page,setPage]=useState<BrowserPage>()
  const [zoom,setZoom]=useState<Zoom>('auto')
  const [fit,setFit]=useState(100)
  const desktop=location.protocol==='eiagent:'
  useLayoutEffect(()=>{
    if(active&&error)onLoadError()
  },[active,error,onLoadError])
  useLayoutEffect(()=>{
    if(!active||!page)return
    onPage(page,guest.current?.getURL())
    return ()=>onPage()
  },[active,page,onPage])
  useLayoutEffect(()=>{
    const container=host.current,view=guest.current
    if(!active||!page||!container||!view)return
    const sync=()=>{
      const width=container.clientWidth
      if(!width)return
      const percent=zoom==='auto'?Math.max(50,Math.min(100,Math.floor(width/browserLayoutWidth*100))):zoom
      if(zoom==='auto')setFit(percent)
      if(Math.abs(view.getZoomFactor()-percent/100)>0.001)view.setZoomFactor(percent/100)
    }
    sync()
    if(zoom!=='auto')return
    const observer=new ResizeObserver(sync)
    observer.observe(container)
    return ()=>observer.disconnect()
  },[active,page,zoom])
  useEffect(()=>{
    if(!desktop||!host.current)return
    const view=document.createElement('webview') as Guest
    guest.current=view
    view.setAttribute('partition',partition??'persist:research-web')
    view.setAttribute('src',url)
    let failed=false
    function update(ready:boolean){
      if(failed)return
      const current=view.getURL()
      setAddress(current);setHistory({back:view.canGoBack(),forward:view.canGoForward()})
      if(!window.eiagentDesktop?.browser||!/^https?:\/\//i.test(current)){setPage(undefined);return}
      const origin=new URL(current).origin,id=view.getWebContentsId()
      setPage(previous=>previous?.id===id&&previous.origin===origin?previous:ready?{id,origin}:undefined)
    }
    view.addEventListener('did-finish-load',()=>update(true))
    view.addEventListener('did-navigate',()=>update(false))
    view.addEventListener('did-navigate-in-page',()=>update(false))
    view.addEventListener('did-start-loading',()=>{failed=false;setError('')})
    view.addEventListener('did-fail-load',event=>{
      const failure=event as Event & {isMainFrame:boolean,errorCode:number,errorDescription:string}
      if(failure.isMainFrame&&failure.errorCode!==-3){failed=true;setError(failure.errorDescription);setPage(undefined)}
    })
    view.addEventListener('render-process-gone',()=>{setPage(undefined);setError('网页进程已退出，请刷新。')})
    host.current.appendChild(view)
    return ()=>{guest.current=null;view.remove()}
  },[url,partition,desktop])
  return <div className="webReader" hidden={!active}><div className="webAddress">{desktop&&<>
    <button aria-label="网页后退" title="后退" disabled={!history.back} onClick={()=>guest.current?.goBack()}><ArrowLeft/></button>
    <button aria-label="网页前进" title="前进" disabled={!history.forward} onClick={()=>guest.current?.goForward()}><ArrowRight/></button>
    <button aria-label="刷新网页" title="刷新" onClick={()=>guest.current?.reload()}><RefreshCw/></button></>}
    <span className="webLocation" title={address}>{address}</span>
    {desktop&&<select className="webZoom" aria-label="网页缩放" title="网页缩放" value={zoom}
      onChange={event=>setZoom(event.target.value==='auto'?'auto':Number(event.target.value))}>
      <option value="auto">自动 {fit}%</option>
      {zoomLevels.map(percent=><option key={percent} value={percent}>{percent}%</option>)}
    </select>}
    {desktop&&<button className="webShare" aria-pressed={shared} onClick={onShare} disabled={!page}
      title={shared?'此页已共享。点击停止共享。':'网页读取结果会发送给当前模型供应商。'}>{shared?'停止共享':'共享给 AI'}</button>}
  </div>
    {error&&<p role="alert">网页加载失败：{error}</p>}
    {desktop?<div className="webViewport" data-shared={shared}><div className="guestHost" ref={host}/></div>:<><small className="webAddress">如网站限制嵌入，请使用 Quillpath 桌面版查看原网页。</small>
    <iframe className="webFrame" title={url} src={url} sandbox="allow-scripts allow-forms allow-same-origin" referrerPolicy="no-referrer"/></>}</div>
}
