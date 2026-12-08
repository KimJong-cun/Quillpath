import {useEffect, useRef, useState} from 'react'
import {compareFiles} from '../demos/file-diff/compare.js'
import {showTextReview} from '../demos/fused-diff/text-review.js'
import type {DocumentDraft} from './documents'
import {WordPagination} from './WordPagination'

type ReviewProps = {
  proposal: NonNullable<DocumentDraft['proposal']>,
  decide: (apply: boolean, reviewed?: File) => void,
}

export function DocumentReview(props: ReviewProps) {
  return /\.docx$/i.test(props.proposal.after.name) ? <WordReview {...props}/> : <TextReview {...props}/>
}

function WordReview({proposal, decide}: ReviewProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [pagination, setPagination] = useState<{result: File, original: boolean}>()
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return
      const {type, apply, file} = event.data ?? {}
      if (type === 'eiagent-word-pagination' && file instanceof File && file.name === proposal.after.name) {
        setPagination({result: file, original: false})
      }
      if (type !== 'eiagent-word-decision') return
      if (apply === false) decide(false)
      if (apply === true && file instanceof File && file.name === proposal.after.name) decide(true, file)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [proposal, decide])
  return <div className="documentReview">
    <iframe ref={frame} className="wordReview" title="docx-diff Word 审阅" hidden={Boolean(pagination)}
    src="/word-review/index.html" sandbox="allow-scripts allow-same-origin allow-downloads"
    onLoad={event => event.currentTarget.contentWindow?.postMessage({
      type: 'eiagent-word-review', before: proposal.before, after: proposal.after,
      canPaginate: Boolean(window.eiagentDesktop),
    }, window.location.origin)}/>
    {pagination && <>
      <div className="readerTools fileTools">
        <button onClick={() => setPagination(undefined)}>返回差异审阅</button>
        <button aria-pressed={pagination.original}
          onClick={() => setPagination({...pagination, original: true})}>查看原稿</button>
        <button aria-pressed={!pagination.original}
          onClick={() => setPagination({...pagination, original: false})}>查看审阅结果</button>
      </div>
      <WordPagination file={pagination.original ? proposal.before : pagination.result}/>
    </>}
  </div>
}

function TextReview({proposal, decide}: ReviewProps) {
  const changes = useRef<HTMLDivElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let current = true
    setReady(false)
    const target = status.current!
    target.textContent = '正在比较…'
    void compareFiles(proposal.before, proposal.after).then(comparison => {
      if (!current) return
      showTextReview(comparison, changes.current!, result.current!, target)
      setReady(true)
    }).catch(error => {
      if (current) target.textContent = error.message
    })
    return () => {current = false}
  }, [proposal])
  return <div className="documentReview">
    <div className="readerTools fileTools">
      <button disabled={!ready} onClick={() => decide(true)}>应用建议</button>
      <button onClick={() => decide(false)}>放弃建议</button>
    </div>
    <div className="filePreview">
      <p ref={status} role="status"/>
      <section aria-label="差异审阅">
        <div ref={changes}/>
      </section>
      <details>
        <summary>审阅结果</summary>
        <div ref={result}/>
      </details>
    </div>
  </div>
}
