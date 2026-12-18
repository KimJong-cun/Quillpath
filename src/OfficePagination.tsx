import {useEffect, useState} from 'react'
import type {OfficePdfResult} from './desktopStorage'
import {Reader, type ReadingPosition} from './Reader'
import type {Zoom} from './PreviewZoom'

const exportsInProgress = new WeakMap<File, Promise<OfficePdfResult>>()
const wordErrors: Record<string, string> = {
  unavailable: '无法启动本机 Microsoft Word。请确认桌面版 Word 已安装并可正常打开。',
  'too-large': 'Word 分页预览支持最大 10 MiB 的 DOCX 文件。',
  busy: 'Word 正在生成另一份文档的分页，请稍后重试。',
  timeout: 'Word 排版超时，请重试。',
  conversion: 'Word 无法为此文档生成分页预览。',
}
const presentationErrors: Record<string, string> = {
  unavailable: 'PowerPoint 预览需要 Windows 桌面版 Quillpath 和本机 Microsoft PowerPoint。',
  'too-large': '演示文件或生成的预览超过大小上限。',
  busy: '正在生成另一份演示的预览，请稍后重试。',
  timeout: '生成 PowerPoint 预览超时，请重试。',
  conversion: '无法预览此 PowerPoint 文件。请检查文件是否完整，或下载后用 PowerPoint 打开。',
}

function exportPdf(file: File, presentation: boolean) {
  const pending = exportsInProgress.get(file)
  if (pending) return pending
  const bridge = window.eiagentDesktop
  const render = presentation ? bridge?.previewPresentationPdf : bridge?.previewWordPdf
  const request = render
    ? file.arrayBuffer().then(render)
    : Promise.resolve({error: 'unavailable'})
  const tracked = request.finally(() => exportsInProgress.delete(file))
  exportsInProgress.set(file, tracked)
  return tracked
}

export function OfficePagination({file, presentation = false, initialZoom, onZoom, download}: {
  file: File, presentation?: boolean, initialZoom?: Zoom, onZoom?: (zoom: Zoom) => void,
  download?: React.ReactNode,
}) {
  const errors = presentation ? presentationErrors : wordErrors
  const [preview, setPreview] = useState<{file: File} & ({url: string} | {error: string})>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let url: string | undefined
    const fail = (code: string) => {
      if (active) setPreview({file, error: errors[code] ?? errors.conversion})
    }
    void exportPdf(file, presentation).then(result => {
      if (!active) return
      if ('error' in result) {
        fail(result.error)
        return
      }
      url = URL.createObjectURL(new Blob([result.pdf], {type: 'application/pdf'}))
      setPreview({file, url})
    }).catch(() => fail('conversion'))
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, attempt, presentation, errors])

  if (preview?.file !== file) return <>
    {download && <div className="readerTools">{download}</div>}
    <div className="pdfLoading loadingStatus" role="status">
      {presentation ? '正在生成 PowerPoint 预览…' : '正在使用 Word 生成分页预览…'}
    </div>
  </>
  if ('error' in preview) return <>
    {download && <div className="readerTools">{download}</div>}
    <div className="filePreviewStatus">
      <p role="alert">{preview.error}</p>
      <button type="button" onClick={() => {setPreview(undefined); setAttempt(value => value + 1)}}>
        {presentation ? '重试预览' : '重试 Word 分页'}
      </button>
    </div>
  </>
  const position: ReadingPosition | undefined = initialZoom === undefined
    ? undefined : {page: 1, progress: 0, zoom: initialZoom}
  return <Reader key={preview.url} url={preview.url} presentation={presentation}
    toolbarAction={download} position={position} onPosition={next => onZoom?.(next.zoom)}/>
}
