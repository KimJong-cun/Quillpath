import {useEffect, useMemo, useRef, useState} from 'react'
import {Maximize2, Minimize2, X} from 'lucide-react'
import {DocumentReview} from './DocumentReview'
import {FilePreview} from './FilePreview'
import {Reader} from './Reader'
import type {DocumentProposal} from './documents'
import {documentFormat,type ComparisonReview,type DocumentComparison,type DocumentReviewOutcome} from './documentComparisons'
import type {Zoom} from './PreviewZoom'
import type {WorkspaceFile} from './workspaceFiles'

export function DocumentIteration({draftSource, reviewedFile, reviewedSource, review, reviewOptions, selectReview, comparison, selectComparisonFiles, pending, error, close, returnToChat, importFile,
  decide, revise, openLink, onComparisonReview}: {
  draftSource?: WorkspaceFile, reviewedFile?: File, reviewedSource?: WorkspaceFile, review?: DocumentProposal,
  reviewOptions: {proposal: DocumentProposal, path?: string}[], selectReview: (proposal: DocumentProposal) => void,
  comparison?: DocumentComparison, selectComparisonFiles: (before: File, after: File) => Promise<boolean>,
  onComparisonReview?: (review: ComparisonReview) => void,
  pending: boolean, error: string,
  close: () => void, returnToChat: () => void, importFile: () => void,
  decide: (apply: boolean, reviewed?: File, outcome?: DocumentReviewOutcome) => void, openLink: (url: string) => void,
  revise: (proposal: DocumentProposal, text: string, instruction: string, original: boolean) => void,
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const resizeStart = useRef({x:0, y:0, width:0, height:0})
  const zoom = useRef<Zoom>('auto')
  const [archive, setArchive] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [choosingFiles,setChoosingFiles]=useState(false)
  const [loadingVersions,setLoadingVersions]=useState(false)
  const [previewVersions,setPreviewVersions]=useState(false)
  const [beforeFile,setBeforeFile]=useState<File>()
  const [afterFile,setAfterFile]=useState<File>()
  const proposal = reviewedFile||comparison ? undefined : review
  const compareOnly = comparison?.before ? {id:comparison.id,before:comparison.before,after:comparison.after} : undefined
  const textProposal=proposal&&documentFormat(proposal.after.name)==='md'
  const versionPanes=compareOnly??(textProposal&&previewVersions?proposal:undefined)
  const chooseFiles=choosingFiles||Boolean(comparison&&!comparison.before)
  const selectedBefore=beforeFile??comparison?.before
  const selectedAfter=afterFile??comparison?.after
  const title = comparison?.path ?? proposal?.after.name ?? reviewedFile?.name ?? draftSource?.name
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
      {!reviewedFile && (!comparison||comparison.before) && <button type="button" aria-expanded={chooseFiles}
        onClick={()=>setChoosingFiles(value=>!value)}>{comparison?'更换原稿':'比较两份文档'}</button>}
      {textProposal&&<button type="button" onClick={()=>setPreviewVersions(value=>!value)}>
        {previewVersions?'返回差异审阅':'并排预览'}
      </button>}
      {reviewedSource && <button type="button" onClick={() => setArchive(value => !value)}>
        {archive ? '查看当前文档' : '查看本轮存档'}
      </button>}
      {!reviewedFile && <button type="button" onClick={() => {dismiss(); returnToChat()}}>返回任务对话</button>}
      <button type="button" className="documentIterationSize" aria-label={sizeAction} title={sizeAction}
        onClick={() => setMaximized(value => !value)}>{maximized ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}</button>
      <button type="button" aria-label="关闭文档迭代" onClick={dismiss}><X/></button>
    </header>
    {error && <p className="documentIterationError" role="alert">{error}</p>}
    {chooseFiles&&<form className="documentComparisonForm" onSubmit={async event=>{
      event.preventDefault()
      if(!selectedBefore||!selectedAfter||loadingVersions)return
      setLoadingVersions(true)
      try{
        if(await selectComparisonFiles(selectedBefore,selectedAfter)){
          setChoosingFiles(false);setBeforeFile(undefined);setAfterFile(undefined)
        }
      }finally{
        setLoadingVersions(false)
      }
    }}>
      <label>迭代前文档<input type="file" accept=".docx,.md,.pdf" disabled={loadingVersions} onChange={event=>setBeforeFile(event.target.files?.[0])}/></label>
      {!comparison&&<label>迭代后文档<input type="file" accept=".docx,.md,.pdf" disabled={loadingVersions} onChange={event=>setAfterFile(event.target.files?.[0])}/></label>}
      {comparison&&<span title={comparison.path}>改良稿 · {comparison.after.name}</span>}
      <button type="submit" disabled={!selectedBefore||!selectedAfter||loadingVersions}>{loadingVersions?'正在读取…':'查看对比'}</button>
    </form>}
    <div className="documentIterationBody">
      {compareOnly&&documentFormat(compareOnly.before.name)==='docx'&&documentFormat(compareOnly.after.name)==='docx'
        ? <DocumentReview key={compareOnly.id} proposal={compareOnly} savedReview={comparison?.review} onReviewChange={onComparisonReview}/>
        : versionPanes ? <div className="documentVersionPanes">
          <VersionPane key={'before-'+versionPanes.id} title="原稿" file={versionPanes.before} onOpen={openLink}/>
          <VersionPane key={'after-'+versionPanes.id} title="AI 改良稿" file={versionPanes.after} onOpen={openLink}/>
        </div>
        : comparison ? <div className="documentVersionPanes"><VersionPane title="AI 改良稿" file={comparison.after} onOpen={openLink}/></div>
        : proposal ? <DocumentReview key={proposal.id ?? 'legacy'} proposal={proposal} decide={decide} revise={revise}/>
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

function VersionPane({title,file,onOpen}:{title:string,file:File,onOpen:(url:string)=>void}){
  const source=useMemo<WorkspaceFile>(()=>({kind:'file',name:file.name,getFile:async()=>file}),[file])
  const pdf=documentFormat(file.name)==='pdf'
  const [url,setUrl]=useState<string>()
  useEffect(()=>{
    if(!pdf)return
    const current=URL.createObjectURL(file)
    setUrl(current)
    return ()=>URL.revokeObjectURL(current)
  },[file,pdf])
  return <section aria-label={title}>
    <h3 title={file.name}>{title} · {file.name}</h3>
    {pdf ? url&&<Reader url={url} onPosition={()=>{}}/> : <FilePreview source={source} onOpen={onOpen} onZoom={()=>{}}/>}
  </section>
}
