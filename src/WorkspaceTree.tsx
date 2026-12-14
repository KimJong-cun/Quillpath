import {useEffect, useLayoutEffect, useMemo, useState} from 'react'
import {ChevronDown, ChevronRight, FileText, Folder, FolderOpen} from 'lucide-react'
import type {WorkspaceDirectory, WorkspaceFile} from './workspaceFiles'

const names = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'})
type OpenFile = (file: WorkspaceFile, path: string) => void
type Reveal = {path: string}
type RowsProps = {directory: WorkspaceDirectory, onOpen: OpenFile, prefix: string,
  reveal?: Reveal & {scroll: (button: HTMLButtonElement | null) => void}}

function FolderRow({directory, onOpen, prefix, reveal}: RowsProps) {
  const name = directory.name
  const path = prefix + name
  const current = reveal?.path === path
  const containsTarget = current || Boolean(reveal?.path.startsWith(path + '/'))
  const [expanded, setExpanded] = useState(containsTarget)
  useLayoutEffect(() => {
    if (containsTarget) setExpanded(true)
  }, [containsTarget, reveal])
  return <li>
    <button type="button" className="treeRow treeFolder" title={name} data-entry={path} aria-expanded={expanded}
      aria-current={current || undefined} ref={current ? reveal?.scroll : undefined}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? <><ChevronDown/><FolderOpen/></> : <><ChevronRight/><Folder/></>}
      <span>{name}</span>
    </button>
    {expanded && <DirectoryRows directory={directory} onOpen={onOpen} prefix={path + '/'} reveal={reveal}/>}
  </li>
}

function DirectoryRows({directory, onOpen, prefix, version, reveal}: RowsProps & {version?: number}) {
  const [entries, setEntries] = useState<(WorkspaceDirectory | WorkspaceFile)[]>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    async function read() {
      const children = []
      for await (const entry of directory.values()) {
        if (!active) return
        children.push(entry)
      }
      children.sort((a, b) => a.kind === b.kind ? names.compare(a.name, b.name) : a.kind === 'directory' ? -1 : 1)
      if (active) {
        setEntries(children)
        setError(false)
      }
    }
    void read().catch(() => {if (active) setError(true)})
    return () => {active = false}
  }, [directory, version])

  if (error) return <div className="treeStatus" role="alert">无法读取文件夹</div>
  if (!entries) return <div className="treeStatus loadingStatus" role="status">
    {prefix ? '正在读取文件夹…' : '正在读取工作空间…'}
  </div>
  if (!entries.length) return <div className="treeStatus">空文件夹</div>
  return <ul className="treeChildren">
    {entries.map(entry => entry.kind === 'directory'
      ? <FolderRow key={entry.name} directory={entry} onOpen={onOpen} prefix={prefix} reveal={reveal}/>
      : <li key={entry.name}>
        <button type="button" className="treeRow treeFile" title={entry.name} data-entry={prefix + entry.name}
          aria-current={reveal?.path === prefix + entry.name || undefined}
          ref={reveal?.path === prefix + entry.name ? reveal.scroll : undefined}
          onClick={() => onOpen(entry, prefix + entry.name)}><FileText/><span>{entry.name}</span></button>
      </li>)}
  </ul>
}

export function WorkspaceTree({directory, onOpen, version, reveal}: Omit<RowsProps, 'prefix' | 'reveal'> & {version: number, reveal?: Reveal}) {
  const target = useMemo(() => {
    if (!reveal) return
    let frame: number | undefined
    return {...reveal, scroll(button: HTMLButtonElement | null) {
      if (frame !== undefined) cancelAnimationFrame(frame)
      if (!button) return
      frame = requestAnimationFrame(() => {
        frame = undefined
        const pane = button.closest('aside')
        if (!pane) return
        const row = button.getBoundingClientRect()
        const paneTop = pane.getBoundingClientRect().top + pane.clientTop
        const top = pane.querySelector('.sidehead')?.getBoundingClientRect().bottom ?? paneTop
        const bottom = paneTop + pane.clientHeight
        if (row.top < top || row.bottom > bottom) {
          pane.scrollTop += (row.top + row.bottom - top - bottom) / 2
        }
      })
    }}
  }, [reveal])
  return <div className="tree workspaceTree"><DirectoryRows directory={directory} onOpen={onOpen} prefix="" version={version} reveal={target}/></div>
}
