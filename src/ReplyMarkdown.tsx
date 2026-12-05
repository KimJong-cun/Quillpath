import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function ReplyMarkdown({text,onOpen}:{text:string,onOpen:(url:string)=>void}){
  return <div className="markdown"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a:({href,children})=>href&&/^https?:\/\//i.test(href)
      ? <a href={href} onClick={event=>{event.preventDefault();onOpen(href)}}>{children}</a>
      : <span>{children}</span>,
    p:({children})=><p>{Array.isArray(children)?children.map(renderTitle):renderTitle(children)}</p>
  }}>{text}</Markdown></div>
}

// Some providers pad standalone bold titles with spaces inside the delimiters.
function renderTitle(child:React.ReactNode){
  if(typeof child!=='string')return child
  return child.split(/^(\*\*[^*\n]+\*\*)[ \t]*$/gm).map((part,i)=>
    i%2 ? <strong key={i}>{part.slice(2,-2).trim()}</strong> : part)
}
