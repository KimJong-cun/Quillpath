import type {ReadingPosition} from './Reader'
import type {Zoom} from './PreviewZoom'
import {workspaceFileEntry, type WorkspaceDirectory} from './workspaceFiles'

export type PreviewBookmark = {
  path:string
  active:boolean
  reading?:ReadingPosition
  zoom?:Zoom
}

const key = (identity:string) => 'eiagent.preview.v1.'+identity
const validZoom = (zoom:unknown) => zoom==='auto'||(typeof zoom==='number'&&zoom>=50&&zoom<=200)

export function savePreview(identity:string, bookmarks:PreviewBookmark[]){
  try{
    if(bookmarks.length)localStorage.setItem(key(identity),JSON.stringify(bookmarks))
    else localStorage.removeItem(key(identity))
  }catch{
    // Preview state is optional and must not block saving a conversation.
  }
}

export function readPreview(identity:string):PreviewBookmark[]{
  try{
    const items:unknown=JSON.parse(localStorage.getItem(key(identity))??'[]')
    if(!Array.isArray(items))return []
    const seen=new Set<string>()
    const result:PreviewBookmark[]=[]
    for(const item of items){
      const path=item?.path
      if(typeof path!=='string'||seen.has(path)||path.includes('\\')||path.includes(':')||
        path.split('/').some(part=>!part||part==='.'||part==='..'))continue
      seen.add(path)
      const reading=item.reading
      result.push({path,active:item.active===true,zoom:validZoom(item.zoom)?item.zoom:undefined,
        reading:reading&&Number.isSafeInteger(reading.page)&&reading.page>0&&validZoom(reading.zoom)&&
          Number.isFinite(reading.progress)&&reading.progress>=0&&reading.progress<=1?reading:undefined})
    }
    return result
  }catch{return []}
}

export async function resolvePreview(directory:WorkspaceDirectory,bookmarks:PreviewBookmark[]){
  return Promise.all(bookmarks.map(async bookmark=>{
    const source=await workspaceFileEntry(directory,bookmark.path).catch(()=>undefined)
    return {...bookmark,source}
  }))
}
