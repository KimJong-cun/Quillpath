import {useEffect, useMemo, useRef, useState, type ComponentProps} from 'react'
import {Check, Copy} from 'lucide-react'
import Markdown, {type ExtraProps} from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import './replyMath.css'
import remarkGfm from 'remark-gfm'
import {indexReplyFiles, workspaceFileHref} from './replyFileLinks'
import {replyFolderFiles, replyWorkspacePaths, type ReplyWorkspacePath} from './replyWorkspacePaths'
import type {WorkspaceDirectory, WorkspaceFileReference} from './workspaceFiles'

// Normalize only for display. Preserve code examples and the original copy text.
function mathDelimiters(text:string){
  if(!text.includes('\\(')&&!text.includes('\\['))return text
  return text.replace(/^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))|(`+)[^\n]*?\2|\$\$[\s\S]*?\$\$|(?<!\\)\\\((.+?)\\\)|(?<!\\)\\\[([\s\S]+?)\\\]/gm,
    (raw,_fence,_ticks,inline,block)=>inline!==undefined?'$$'+inline+'$$':
      block!==undefined?'\n\n$$\n'+block.trim()+'\n$$\n\n':raw)
}

const noPaths: ReplyWorkspacePath[] = []

export function ReplyMarkdown({text,onOpen,onCitation,onOpenFile,onOpenFolder,files,position,directory,replyWorkspace,workspaceVersion}:{text:string,onOpen:(url:string)=>void,
  onCitation?:(path:string,page:number)=>void,onOpenFile:(file:WorkspaceFileReference)=>void,onOpenFolder:(folder:WorkspaceFileReference)=>void,
  files:ReturnType<typeof indexReplyFiles>,position:number,
  directory?:WorkspaceDirectory,replyWorkspace?:string,workspaceVersion:number}){
  const [lookup,setLookup]=useState<{directory:WorkspaceDirectory,text:string,paths:ReplyWorkspacePath[]}>()
  const [selected,setSelected]=useState<string|null>()
  const [listing,setListing]=useState<{folder:ReplyWorkspacePath,files?:WorkspaceFileReference[]}>()
  useEffect(()=>{
    setSelected(undefined)
  },[text,directory])
  useEffect(()=>{
    if(!directory?.localPath||!text)return
    const controller=new AbortController()
    void replyWorkspacePaths(text,directory,replyWorkspace,controller.signal).then(paths=>{
      if(!controller.signal.aborted)setLookup({directory,text,paths})
    }).catch(()=>{
      if(!controller.signal.aborted)setLookup({directory,text,paths:noPaths})
    })
    return ()=>controller.abort()
  },[text,directory,replyWorkspace,workspaceVersion])
  const paths=lookup&&lookup.directory===directory&&lookup.text===text?lookup.paths:noPaths
  const rooted=useMemo(()=>indexReplyFiles(paths.map(path=>({...path,position}))),[paths,position])
  const folder=paths.find(path=>path.folder&&(selected===undefined?path.absolute:path.path===selected))
  useEffect(()=>{
    if(!directory||!folder)return
    let active=true
    void replyFolderFiles(directory,folder).then(files=>{
      if(active)setListing({folder,files})
    }).catch(()=>{
      if(active)setListing({folder})
    })
    return ()=>{active=false}
  },[directory,folder])
  const dialog=useRef<HTMLDialogElement>(null)
  const [formula,setFormula]=useState('')
  const [copyNotice,setCopyNotice]=useState('')
  return <div className="markdown">
    {formula&&<dialog className="formulaView" ref={dialog} aria-label="公式预览" onClose={()=>setFormula('')}>
      <Markdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex,{trust:false,maxSize:20}]]} skipHtml>{'$$\n'+formula+'\n$$'}</Markdown>
      <footer><span role="status">{copyNotice}</span>
        <button onClick={async()=>{
          try{await navigator.clipboard.writeText(formula);setCopyNotice('已复制')}
          catch{setCopyNotice('无法访问剪贴板')}
        }}>复制 LaTeX</button>
        <button onClick={()=>dialog.current?.close()}>关闭</button>
      </footer>
    </dialog>}
    <Markdown remarkPlugins={[remarkGfm,[remarkMath,{singleDollarTextMath:false}]]} rehypePlugins={[rooted.decorate(position),files.decorate(position),[rehypeKatex,{trust:false,maxSize:20}]]} skipHtml components={{
    span:({node,children,...props})=>{
      if(!props.className?.split(' ').includes('katex'))return <span {...props}>{children}</span>
      return <span {...props} role="button" tabIndex={0} title="放大公式并复制 LaTeX"
        onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.currentTarget.click()}}}
        onClick={event=>{
          const source=event.currentTarget.querySelector('annotation')?.textContent
          if(!source)return
          setCopyNotice('')
          setFormula(source)
          requestAnimationFrame(()=>dialog.current?.showModal())
        }}>{children}</span>
    },
    a:({href,children,node})=>{
      if(href&&/^https?:\/\//i.test(href)){
        return <a href={href} onClick={event=>{event.preventDefault();onOpen(href)}}>{children}</a>
      }
      const citation=href?.match(/^(.+\.pdf)#page=([1-9]\d*)$/i)
      if(citation&&onCitation&&directory){
        let path
        try{path=decodeURIComponent(citation[1]).replace(/^\.\//,'')}catch{return <span>{children}</span>}
        return <a href={href} onClick={event=>{event.preventDefault();onCitation(path,Number(citation[2]))}}>{children}</a>
      }
      const index=node?.properties.dataReplyPath?rooted:files
      const file=href?index.resolve(href,position,true):undefined
      if(file?.folder)return <a className="replyFileLink" href={workspaceFileHref(file.path)} title={file.path}
        aria-expanded={folder?.path===file.path}
        onClick={event=>{
          event.preventDefault()
          setSelected(folder?.path===file.path?null:file.path)
          onOpenFolder(file)
        }}>{children}</a>
      return file?<a className="replyFileLink" href={workspaceFileHref(file.path)} title={file.path}
        onClick={event=>{event.preventDefault();onOpenFile(file)}}>{children}</a>:<span>{children}</span>
    },
    pre:CodeBlock,
    p:({children})=><p>{Array.isArray(children)?children.map(renderTitle):renderTitle(children)}</p>
  }}>{mathDelimiters(text)}</Markdown>
    {folder&&listing?.folder===folder&&(listing.files?.length?<ul aria-label={folder.path}>
      {listing.files.map(file=><li key={file.path}>
        <a className="replyFileLink" href={workspaceFileHref(file.path)} title={file.path}
          onClick={event=>{event.preventDefault();onOpenFile(file)}}>{file.path.split('/').at(-1)}</a>
      </li>)}
    </ul>:<p role="status">{listing.files?'该文件夹中没有文件。':'无法读取该文件夹。'}</p>)}
  </div>
}

function CodeBlock({node, children, ...props}:ComponentProps<'pre'>&ExtraProps){
  const code=node?.children[0]
  if(code?.type!=='element'||code.tagName!=='code')return <pre {...props}>{children}</pre>
  const classNames=code.properties.className
  const language=Array.isArray(classNames)
    ? classNames.find(name=>typeof name==='string'&&name.startsWith('language-'))
    : undefined
  // The Markdown renderer adds one newline after the original code body.
  const text=code.children.map(child=>child.type==='text'?child.value:'').join('').replace(/\n$/,'')
  return <div className="codeBlock">
    <div className="codeBlockToolbar">
      <span className="codeBlockLanguage">{typeof language==='string'?language.slice('language-'.length):'代码'}</span>
      <CopyText text={text} label="复制代码" title="复制此代码块" feedbackDuration={2500}/>
    </div>
    <pre {...props}>{children}</pre>
  </div>
}

export function CopyReply({text}:{text:string}){
  return <CopyText text={text} label="复制回复" title="复制 Markdown 原文"/>
}

function CopyText({text,label,title,feedbackDuration}:{text:string,label:string,title:string,feedbackDuration?:number}){
  const [feedback,setFeedback]=useState<{copied:boolean}>()
  useEffect(()=>{
    if(!feedback?.copied||!feedbackDuration)return
    const timer=window.setTimeout(()=>setFeedback(undefined),feedbackDuration)
    return ()=>window.clearTimeout(timer)
  },[feedback,feedbackDuration])
  async function copy(){
    try{
      await navigator.clipboard.writeText(text)
      setFeedback({copied:true})
    }catch{
      setFeedback({copied:false})
    }
  }
  const confirmed=Boolean(feedbackDuration&&feedback?.copied)
  return <div className="copyReply">
    <button type="button" aria-label={label} title={title} disabled={!text} onClick={copy}>
      {confirmed?<><Check/>已复制</>:<><Copy/>复制</>}
    </button>
    <small role="status" className={confirmed?'codeCopyAnnouncement':undefined}>
      {feedback&&(feedback.copied?'已复制':'复制失败，请选择文本后手动复制')}
    </small>
  </div>
}

// Some providers pad standalone bold titles with spaces inside the delimiters.
function renderTitle(child:React.ReactNode){
  if(typeof child!=='string')return child
  return child.split(/^(\*\*[^*\n]+\*\*)[ \t]*$/gm).map((part,i)=>
    i%2 ? <strong key={i}>{part.slice(2,-2).trim()}</strong> : part)
}
