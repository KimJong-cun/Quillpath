import {useId,useRef,type CSSProperties} from 'react'
import {Shrink} from 'lucide-react'

const format = new Intl.NumberFormat('zh-CN')

export function ContextUsage({windowSize,used,lastUsage,canCompact,compact}:{
  windowSize?: number, used: number, lastUsage?: number, canCompact: boolean, compact: () => void
}) {
  const id = useId()
  const popover = useRef<HTMLDivElement>(null)
  const filled = windowSize ? Math.min(100, 100 * used / windowSize) : 0
  const remaining = windowSize === undefined ? undefined : Math.max(0, windowSize - used)
  const title = remaining === undefined ? '上下文窗口未知' : `预计剩余 ${format.format(remaining)} token`

  return <div className="contextUsage">
    <button className="contextTrigger" type="button" popoverTarget={id} aria-label="上下文用量" title={title}>
      <span className="contextRing" aria-hidden="true" data-near-limit={filled>=90}
        style={{'--context-fill':`${filled}%`} as CSSProperties}/>
    </button>
    <div className="contextDetails" id={id} popover="auto" ref={popover} role="group" aria-label="上下文用量详情">
      {windowSize === undefined ? <strong>上下文窗口未知</strong> :
        <strong>预计剩余 <span data-testid="context-remaining">{format.format(remaining!)}</span> token</strong>}
      <small>预计输入 {format.format(used)}{windowSize===undefined?' token':` / ${format.format(windowSize)} token`}</small>
      {lastUsage!==undefined&&<small>上次回复已用 {format.format(lastUsage)} token</small>}
      <button type="button" disabled={!canCompact} title={canCompact?undefined:'没有可压缩的会话记录，或正在生成'}
        onClick={()=>{popover.current?.hidePopover();compact()}}><Shrink/>压缩上下文</button>
    </div>
  </div>
}
