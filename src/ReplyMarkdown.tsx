import {useEffect, useState, type ComponentProps} from 'react'
import {Check, Copy} from 'lucide-react'
import Markdown, {type ExtraProps} from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function ReplyMarkdown({text,onOpen}:{text:string,onOpen:(url:string)=>void}){
  return <div className="markdown"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a:({href,children})=>href&&/^https?:\/\//i.test(href)
      ? <a href={href} onClick={event=>{event.preventDefault();onOpen(href)}}>{children}</a>
      : <span>{children}</span>,
    pre:CodeBlock,
    p:({children})=><p>{Array.isArray(children)?children.map(renderTitle):renderTitle(children)}</p>
  }}>{text}</Markdown></div>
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
