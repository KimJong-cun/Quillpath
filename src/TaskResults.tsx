import type {Task} from './desktopStorage'
import type {DocumentComparison} from './documentComparisons'
import type {WorkspaceFileReference} from './workspaceFiles'

function category(path:string){
  if(/\.(bib|ris|enw|nbib)$/i.test(path))return '参考文献'
  if(/\.(png|jpe?g|svg|webp|gif|bmp)$/i.test(path))return '图片'
  if(/\.(xlsx?|csv|tsv|json|mat|parquet|np[yz])$/i.test(path))return '实验数据'
  if(/\.(py|m|js|tsx?|ipynb|cpp|c|r|java|sh)$/i.test(path))return '程序代码'
  if(/\.(docx?|md|pdf|tex|pptx)$/i.test(path))return '论文与文档'
  return '其他文件'
}

export function TaskResults({task,open,reveal,compare,origin,draft}:{task:Task,open:(file:WorkspaceFileReference)=>void,
  reveal:(file:WorkspaceFileReference)=>void,compare:(item:DocumentComparison)=>void,origin:(position:number)=>void,draft:()=>void}){
  const files=new Map<string,{file:WorkspaceFileReference,position:number}>()
  const versions=task.messages.flatMap((message,position)=>{
    for(const file of [...message.workspaceOutputs??[],...message.images??[],...message.deliveries??[]]){
      files.set(file.workspace+'\0'+file.path,{file,position})
    }
    return (message.documentComparisons??[]).map(item=>({item,position}))
  })
  const groups=new Map<string,{file:WorkspaceFileReference,position:number}[]>()
  for(const entry of [...files.values()].reverse()){
    const name=category(entry.file.path)
    if(!groups.has(name))groups.set(name,[])
    groups.get(name)!.push(entry)
  }
  return <section className="taskResults" aria-label="任务成果">
    <h2>任务成果</h2>
    {task.document?.file&&<button onClick={draft}>工作稿 · {task.document.file.name}</button>}
    {!files.size&&!versions.length&&!task.document?.file&&<><p>暂无成果</p><p>此任务生成的文件和文档版本会显示在这里。</p></>}
    {[...groups].map(([title,rows])=><section key={title}>
      <h3>{title} · {rows.length}</h3>
      {rows.map(({file,position})=><div key={file.workspace+file.path}>
        <button className="resultName" title={file.path} onClick={()=>open(file)}>{file.path}</button>
        <button onClick={()=>reveal(file)}>定位</button>
        <button onClick={()=>origin(position)}>来源</button>
      </div>)}
    </section>)}
    {!!versions.length&&<section><h3>历史版本 · {versions.length}</h3>
      {versions.reverse().map(({item,position})=><div key={item.id}>
        <button className="resultName" onClick={()=>compare(item)}>{item.path}</button>
        <button onClick={()=>compare(item)}>{item.before?'前后对比':'补选原稿'}</button>
        <button onClick={()=>origin(position)}>来源</button>
      </div>)}
    </section>}
  </section>
}
