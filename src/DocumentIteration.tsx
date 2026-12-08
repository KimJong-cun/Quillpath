import {useEffect, useMemo, useRef, useState} from 'react'
import {Maximize2, Minimize2, X} from 'lucide-react'
import {DocumentReview} from './DocumentReview'
import {FilePreview} from './FilePreview'
import type {DocumentProposal} from './documents'
import type {Zoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'

export function DocumentIteration({draftSource, reviewedFile, reviewedSource, review, reviewOptions, selectReview, pending, error, close, returnToChat, importFile,
  decide, revise, openLink}: {
  draftSource?: WorkspaceFile, reviewedFile?: File, reviewedSource?: WorkspaceFile, review?: DocumentProposal,
  reviewOptions: {proposal: DocumentProposal, path?: string}[], selectReview: (proposal: DocumentProposal) => void,
  pending: boolean, error: string,
  close: () => void, returnToChat: () => void, importFile: () => void,
  decide: (apply: boolean, reviewed?: File) => void, openLink: (url: string) => void,
  revise: (proposal: DocumentProposal, text: string, instruction: string, original: boolean) => void,
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const resizeStart = useRef({x:0, y:0, width:0, height:0})
  const zoom = useRef<Zoom>('auto')
  const [archive, setArchive] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const proposal = reviewedFile ? undefined : review
  const title = proposal?.after.name ?? reviewedFile?.name ?? draftSource?.name
  const archivedSource = useMemo<WorkspaceFile | undefined>(() => reviewedFile
    ? {name: reviewedFile.name, kind: 'file', getFile: async () => reviewedFile}
    : undefined, [reviewedFile])
  const source = reviewedFile ? (!archive && reviewedSource || archivedSource) : draftSource
  useEffect(() => {dialog.current?.showModal()}, [])
  function dismiss() {
    dialog.current?.close()
    close()
  }
  function resize(width: number, height: number) {
    const panel = dialog.current
    if (!panel) return
    panel.style.setProperty('--iteration-width', Math.max(0, width) + 'px')
    panel.style.setProperty('--iteration-height', Math.max(0, height) + 'px')
  }

  const sizeAction = maximized ? '恢复文档窗口' : '最大化文档窗口'
  return <dialog ref={dialog} className="documentIteration" data-maximized={maximized} aria-labelledby="document-iteration-title"
    onCancel={event => {event.preventDefault(); dismiss()}}>
    <header>
      <h2 id="document-iteration-title">{reviewedFile ? '文档版本' : '文档迭代'}</h2>
      {proposal && reviewOptions.length > 1
        ? <select aria-label="选择待审阅文档" value={proposal.id ?? 'legacy'} onChange={event => {
          const option = reviewOptions.find(({proposal}) => (proposal.id ?? 'legacy') === event.target.value)
          if (option) selectReview(option.proposal)
        }}>{reviewOptions.map(({proposal, path}) => <option key={proposal.id ?? 'legacy'} value={proposal.id ?? 'legacy'}>
          {path ?? proposal.after.name}
        </option>)}</select>
        : <span title={title}>{title}</span>}
      {!reviewedFile && <button type="button" disabled={pending} onClick={importFile}>导入文档或模板</button>}
      {reviewedSource && <button type="button" onClick={() => setArchive(value => !value)}>
        {archive ? '查看当前文档' : '查看本轮存档'}
      </button>}
      {!reviewedFile && <button type="button" onClick={() => {dismiss(); returnToChat()}}>返回任务对话</button>}
      <button type="button" className="documentIterationSize" aria-label={sizeAction} title={sizeAction}
        onClick={() => setMaximized(value => !value)}>{maximized ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}</button>
      <button type="button" aria-label="关闭文档迭代" onClick={dismiss}><X/></button>
    </header>
    {error && <p className="documentIterationError" role="alert">{error}</p>}
    <div className="documentIterationBody">
      {proposal ? <DocumentReview key={proposal.id ?? 'legacy'} proposal={proposal} decide={decide} revise={revise}/>
        : source ? <FilePreview source={source} showReadError initialZoom={zoom.current} onZoom={value=>{zoom.current=value}} onOpen={url=>{dismiss();openLink(url)}}/>
          : <p className="empty">导入工作稿，或在任务对话中提出新建文档的要求。</p>}
    </div>
    {!maximized && <button type="button" className="documentIterationResize" aria-label="调整文档窗口大小"
      title="拖动或使用方向键调整窗口大小，双击恢复默认"
      onDoubleClick={event => {
        dialog.current?.style.removeProperty('--iteration-width')
        dialog.current?.style.removeProperty('--iteration-height')
      }}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || !dialog.current) return
        const {width, height} = dialog.current.getBoundingClientRect()
        resizeStart.current = {x:event.clientX, y:event.clientY, width, height}
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.focus()
        event.preventDefault()
      }}
      onPointerMove={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        const start = resizeStart.current
        // The dialog stays centered, so each edge moves half the size change.
        resize(start.width + 2 * (event.clientX - start.x), start.height + 2 * (event.clientY - start.y))
      }}
      onKeyDown={event => {
        if (!dialog.current) return
        const {width, height} = dialog.current.getBoundingClientRect()
        switch (event.key) {
          case 'ArrowLeft': resize(width - 24, height); break
          case 'ArrowRight': resize(width + 24, height); break
          case 'ArrowUp': resize(width, height - 24); break
          case 'ArrowDown': resize(width, height + 24); break
          default: return
        }
        event.preventDefault()
      }}/>}
  </dialog>
}
