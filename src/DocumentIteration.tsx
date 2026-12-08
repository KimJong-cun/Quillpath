import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {X} from 'lucide-react'
import {DocumentReview} from './DocumentReview'
import {FilePreview} from './FilePreview'
import type {Message} from './desktopStorage'
import type {DocumentProposal} from './documents'
import type {Zoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'

export function DocumentIteration({draftSource, reviewedFile, reviewedSource, review, reviewOptions, selectReview, reply, pending, canSubmit, approval, permissions, error, close, importFile,
  submit, stop, decide, openLink, configure}: {
  draftSource?: WorkspaceFile, reviewedFile?: File, reviewedSource?: WorkspaceFile, review?: DocumentProposal,
  reviewOptions: {proposal: DocumentProposal, path?: string}[], selectReview: (proposal: DocumentProposal) => void,
  reply?: Message, pending: boolean, canSubmit: boolean,
  approval?: ReactNode, permissions: ReactNode, error: string,
  close: () => void, importFile: () => void, submit: (text: string) => void, stop: () => void,
  decide: (apply: boolean, reviewed?: File) => void, openLink: (url: string) => void, configure: () => void,
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const resizeStart = useRef({x:0, y:0, width:0, height:0})
  const [text, setText] = useState('')
  const zoom = useRef<Zoom>('auto')
  const [archive, setArchive] = useState(false)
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
    panel.style.width = Math.max(0, width) + 'px'
    panel.style.height = Math.max(0, height) + 'px'
  }

  return <dialog ref={dialog} className="documentIteration" aria-labelledby="document-iteration-title"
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
      <button type="button" aria-label="关闭文档迭代" onClick={dismiss}><X/></button>
    </header>
    <div className="documentIterationBody">
      {proposal ? <DocumentReview key={proposal.id ?? 'legacy'} proposal={proposal} decide={decide}/>
        : source ? <FilePreview source={source} showReadError initialZoom={zoom.current} onZoom={value=>{zoom.current=value}} onOpen={url=>{dismiss();openLink(url)}}/>
          : <p className="empty">导入工作稿，或在下方输入新建文档的要求。</p>}
    </div>
    {!reviewedFile && <form className="documentIterationForm" onSubmit={event => {
      event.preventDefault()
      if (!canSubmit || pending || !text.trim()) return
      submit(text.trim())
      setText('')
    }}>
      {error && <p role="alert">{error}</p>}
      {approval}
      {reply && <p role="status" className="documentIterationReply">
        {reply.working ? reply.stages?.at(-1) : reply.failed ? reply.notice : reply.text}
      </p>}
      <textarea aria-label="文档修改要求" placeholder="输入下一轮修改要求，或指定新文档的文件名和内容"
        value={text} onChange={event => setText(event.target.value)} autoFocus/>
      <footer>
        {permissions}
        {!canSubmit && <button type="button" onClick={()=>{dismiss();configure()}}>配置模型</button>}
        {pending ? <button type="button" onClick={stop}>停止生成</button>
          : <button type="submit" disabled={!canSubmit || !text.trim()}>提交文档要求</button>}
      </footer>
    </form>}
    <button type="button" className="documentIterationResize" aria-label="调整文档窗口大小"
      title="拖动或使用方向键调整窗口大小"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || !dialog.current) return
        const {width, height} = dialog.current.getBoundingClientRect()
        resizeStart.current = {x:event.clientX, y:event.clientY, width, height}
        event.currentTarget.setPointerCapture(event.pointerId)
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
      }}/>
  </dialog>
}
