import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Check, ChevronDown, FileText, Globe, X} from 'lucide-react'

type Tab = {id: number, name: string, label: string, web?: boolean}
type Props = {
  tabs: Tab[]
  active: number
  onSelect: (id: number) => void
  onClose: (id: number) => void
}

export function PreviewTabs({tabs, active, onSelect, onClose}: Props) {
  const list = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const focusTab = useRef(false)
  const [capacity, setCapacity] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const hasTabs = tabs.length > 0
  const index = tabs.findIndex(tab => tab.id === active)
  const start = Math.max(0, Math.min(tabs.length - capacity, index - Math.floor(capacity / 2)))

  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    const updateCapacity = () => setCapacity(Math.max(1, Math.floor(element.clientWidth / 104)))
    updateCapacity()
    const observer = new ResizeObserver(updateCapacity)
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasTabs])

  useLayoutEffect(() => {
    if (!focusTab.current) return
    focusTab.current = false
    const tab = list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
    if (tab) tab.focus()
    else bar.current?.closest('.preview')?.querySelector<HTMLInputElement>('input')?.focus()
  }, [active, expanded])

  useEffect(() => {
    if (!expanded) return
    menu.current?.querySelector<HTMLButtonElement>('button[aria-current="true"]')?.focus()
    function dismiss(event: PointerEvent) {
      if (!bar.current?.contains(event.target as Node)) setExpanded(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setExpanded(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded])

  function select(id: number, focus = false) {
    focusTab.current = focus && (id !== active || expanded)
    setExpanded(false)
    onSelect(id)
  }

  function close(id: number) {
    focusTab.current = id === active
    onClose(id)
    if (id !== active) list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
  }

  if (!hasTabs) return null
  return <div className="previewTabs" ref={bar} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
  }}>
    <div className="tabs" ref={list} role="tablist" aria-label="预览标签">
      {tabs.slice(start, start + capacity).map(({id, name, label, web}) => {
        const Icon = web ? Globe : FileText
        const selected = id === active
        return <div key={id} role="presentation" className={'tab' + (selected ? ' active' : '')}>
          <button type="button" className="previewTab" role="tab" id={`preview-tab-${id}`}
            aria-controls={selected ? 'preview-panel' : undefined} aria-selected={selected}
            tabIndex={selected ? 0 : -1} title={label} onClick={() => select(id)}
            onKeyDown={event => {
              const targets: Record<string, number> = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
              }
              if (event.key === 'Delete') {
                event.preventDefault()
                close(id)
              } else if (Object.hasOwn(targets, event.key)) {
                event.preventDefault()
                select(tabs[targets[event.key]].id, true)
              }
            }}>
            <Icon aria-hidden="true"/><span>{name}</span>
          </button>
          <button type="button" className="closePreviewTab" title={'关闭 ' + name} tabIndex={-1}
            aria-label={'关闭 ' + name} onClick={() => close(id)}><X/></button>
        </div>
      })}
    </div>
    <button type="button" className="allPreviewTabs" ref={trigger} aria-label="全部预览标签"
      aria-haspopup="dialog" aria-expanded={expanded} title={`全部预览标签（${tabs.length}）`}
      onClick={() => setExpanded(!expanded)}><ChevronDown/></button>
    {expanded && <div className="previewTabMenu" ref={menu} role="dialog" aria-label="全部预览标签">
      {tabs.map(({id, label, web}) => {
        const Icon = web ? Globe : FileText
        return <button type="button" key={id} aria-current={id === active ? 'true' : undefined}
          onClick={() => select(id, true)}><Icon aria-hidden="true"/><span>{label}</span>
          {id === active && <Check aria-hidden="true"/>}</button>
      })}
    </div>}
  </div>
}
