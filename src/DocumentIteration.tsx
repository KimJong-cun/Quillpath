import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {X} from 'lucide-react'
import {DocumentReview} from './DocumentReview'
import {FilePreview} from './FilePreview'
import type {Message} from './desktopStorage'
import type {DocumentDraft, DocumentProposal} from './documents'
import type {Zoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'

export function DocumentIteration({draft, reviewedFile, review, reviewOptions, selectReview, reply, pending, canSubmit, approval, permissions, error, close, importFile,
  submit, stop, decide, openLink, configure}: {
  draft?: DocumentDraft, reviewedFile?: File, review?: DocumentProposal,
  reviewOptions: {proposal: DocumentProposal, path?: string}[], selectReview: (proposal: DocumentProposal) => void,
  reply?: Message, pending: boolean, canSubmit: boolean,
  approval?: ReactNode, permissions: ReactNode, error: string,
  close: () => void, importFile: () => void, submit: (text: string) => void, stop: () => void,
  decide: (apply: boolean, reviewed?: File) => void, openLink: (url: string) => void, configure: () => void,
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const zoom = useRef<Zoom>('auto')
  const file = reviewedFile ?? draft?.file
  const proposal = reviewedFile ? undefined : review
  const title = proposal?.after.name ?? file?.name
  const source = useMemo<WorkspaceFile | undefined>(() => file
    ? {name: file.name, kind: 'file', getFile: async () => file}
    : undefined, [file])
  useEffect(() => {dialog.current?.showModal()}, [])
  function dismiss() {
    dialog.current?.close()
    close()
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
      <button type="button" aria-label="关闭文档迭代" onClick={dismiss}><X/></button>
    </header>
    <div className="documentIterationBody">
      {proposal ? <DocumentReview key={proposal.id ?? 'legacy'} proposal={proposal} decide={decide}/>
        : source ? <FilePreview source={source} initialZoom={zoom.current} onZoom={value=>{zoom.current=value}} onOpen={url=>{dismiss();openLink(url)}}/>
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
  </dialog>
}
