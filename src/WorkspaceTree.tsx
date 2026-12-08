import {useEffect, useState} from 'react'
import {ChevronDown, ChevronRight, FileText, Folder, FolderOpen} from 'lucide-react'
import type {WorkspaceDirectory, WorkspaceFile} from './workspaceFiles'

const names = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'})
type OpenFile = (file: WorkspaceFile, path: string) => void
type RowsProps = {directory: WorkspaceDirectory, onOpen: OpenFile, prefix: string}

function FolderRow({directory, onOpen, prefix}: RowsProps) {
  const [expanded, setExpanded] = useState(false)
  const name = directory.name
  return <li>
    <button type="button" className="treeRow treeFolder" title={name} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? <><ChevronDown/><FolderOpen/></> : <><ChevronRight/><Folder/></>}
      <span>{name}</span>
    </button>
    {expanded && <DirectoryRows directory={directory} onOpen={onOpen} prefix={prefix + name + '/'}/>}
  </li>
}

function DirectoryRows({directory, onOpen, prefix, version}: RowsProps & {version?: number}) {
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
      ? <FolderRow key={entry.name} directory={entry} onOpen={onOpen} prefix={prefix}/>
      : <li key={entry.name}>
        <button type="button" className="treeRow treeFile" title={entry.name}
          onClick={() => onOpen(entry, prefix + entry.name)}><FileText/><span>{entry.name}</span></button>
      </li>)}
  </ul>
}

export function WorkspaceTree({directory, onOpen, version}: Omit<RowsProps, 'prefix'> & {version: number}) {
  return <div className="tree workspaceTree"><DirectoryRows directory={directory} onOpen={onOpen} prefix="" version={version}/></div>
}
