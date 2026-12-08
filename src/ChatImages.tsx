import {useEffect, useState} from 'react'
import {X} from 'lucide-react'

export const maxChatImages = 4
const maxImageBytes = 5 * 1024 * 1024
const formats = new Set(['image/png', 'image/jpeg', 'image/webp'])

export function clipboardImages(clipboard: DataTransfer, count: number) {
  const images: File[] = []
  let issue = ''
  for (const file of Array.from(clipboard.files)) {
    if (!file.type.startsWith('image/')) continue
    if (!formats.has(file.type)) issue = '支持粘贴 PNG、JPEG 和 WebP 图片。'
    else if (!file.size || file.size > maxImageBytes) issue = '图片须小于或等于 5 MiB，且不能为空。'
    else if (count + images.length >= maxChatImages) issue = '每条消息最多添加 4 张图片。'
    else images.push(new File([file], `剪贴板图片 ${count + images.length + 1}.${file.type.split('/')[1]}`, {type:file.type}))
  }
  return {images, issue}
}

function Thumbnail({file, remove}: {file:File, remove?:()=>void}) {
  const [url,setUrl] = useState('')
  useEffect(()=>{
    const url = URL.createObjectURL(file)
    setUrl(url)
    return ()=>URL.revokeObjectURL(url)
  },[file])
  return <div className="chatImage">
    {url&&<img src={url} alt={file.name}/>}
    {remove&&<button type="button" aria-label={'移除 '+file.name} title="移除图片" onClick={remove}><X aria-hidden="true"/></button>}
  </div>
}

export function ChatImages({files, remove}: {files:readonly File[], remove?:(index:number)=>void}) {
  if (!files.length) return null
  return <div className="chatImages" role="group" aria-label={remove?'待发送图片':'消息图片'}>
    {files.map((file,index)=><Thumbnail key={index} file={file} remove={remove&&(()=>remove(index))}/>)}
  </div>
}
