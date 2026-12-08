import {useEffect, useState} from 'react'
import type {WordPdfResult} from './desktopStorage'
import {Reader} from './Reader'

const exportsInProgress = new WeakMap<File, Promise<WordPdfResult>>()
const errors: Record<string, string> = {
  'unavailable': '无法启动本机 Microsoft Word。请确认桌面版 Word 已安装并可正常打开。',
  'too-large': 'Word 分页预览支持最大 10 MiB 的 DOCX 文件。',
  'busy': 'Word 正在生成另一份文档的分页，请稍后重试。',
  'timeout': 'Word 排版超时，请重试。',
}

function exportPdf(file: File) {
  const pending = exportsInProgress.get(file)
  if (pending) return pending
  const bridge = window.eiagentDesktop
  const request = bridge
    ? file.arrayBuffer().then(bytes => bridge.previewWordPdf(bytes))
    : Promise.resolve({error: 'unavailable'})
  const tracked = request.finally(() => exportsInProgress.delete(file))
  exportsInProgress.set(file, tracked)
  return tracked
}

export function WordPagination({file}: {file: File}) {
  const [preview, setPreview] = useState<{file: File} & ({url: string} | {error: string})>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let url: string | undefined
    const fail = (code: string) => {
      if (active) setPreview({file, error: errors[code] ?? 'Word 无法为此文档生成分页预览。'})
    }
    void exportPdf(file).then(result => {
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
  }, [file, attempt])

  if (preview?.file !== file) return <div className="pdfLoading loadingStatus" role="status">正在使用 Word 生成分页预览…</div>
  if ('error' in preview) return <div className="filePreviewStatus">
    <p role="alert">{preview.error}</p>
    <button type="button" onClick={() => {setPreview(undefined); setAttempt(value => value + 1)}}>重试 Word 分页</button>
  </div>
  return <Reader key={preview.url} url={preview.url} onPosition={() => {}}/>
}
