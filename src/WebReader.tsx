import {useEffect,useRef,useState} from 'react'

type Guest=HTMLElement & {goBack():void;goForward():void;reload():void;getURL():string;canGoBack():boolean;canGoForward():boolean}
export function WebReader({url}:{url:string}){
  const host=useRef<HTMLDivElement>(null),guest=useRef<Guest|null>(null)
  const [address,setAddress]=useState(url),[error,setError]=useState('')
  const [history,setHistory]=useState({back:false,forward:false})
  const desktop=location.protocol==='eiagent:'
  useEffect(()=>{
    if(!desktop||!host.current)return
    const view=document.createElement('webview') as Guest
    guest.current=view
    view.setAttribute('partition','persist:research-web')
    view.setAttribute('src',url)
    function update(){
      setAddress(view.getURL());setHistory({back:view.canGoBack(),forward:view.canGoForward()})
    }
    view.addEventListener('dom-ready',update)
    view.addEventListener('did-navigate',update)
    view.addEventListener('did-navigate-in-page',update)
    view.addEventListener('did-start-loading',()=>setError(''))
    view.addEventListener('did-fail-load',event=>{
      const failure=event as Event & {isMainFrame:boolean,errorCode:number,errorDescription:string}
      if(failure.isMainFrame&&failure.errorCode!==-3)setError(failure.errorDescription)
    })
    host.current.appendChild(view)
    return ()=>{guest.current=null;view.remove()}
  },[url,desktop])
  return <><div className="webAddress">{desktop&&<>
    <button aria-label="网页后退" disabled={!history.back} onClick={()=>guest.current?.goBack()}>←</button>
    <button aria-label="网页前进" disabled={!history.forward} onClick={()=>guest.current?.goForward()}>→</button>
    <button aria-label="刷新网页" onClick={()=>guest.current?.reload()}>↻</button></>}{address}</div>
    {error&&<p role="alert">网页加载失败：{error}</p>}
    {desktop?<div className="guestHost" ref={host}/>:<><small className="webAddress">如网站限制嵌入，请使用 EIagent 桌面版查看原网页。</small>
    <iframe className="webFrame" title={url} src={url} sandbox="allow-scripts allow-forms allow-same-origin" referrerPolicy="no-referrer"/></>}</>
}
