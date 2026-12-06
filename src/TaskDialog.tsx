import {useEffect, useRef, useState} from 'react'

export function TaskDialog({action, name, onConfirm, onClose}: {
  action: 'rename' | 'delete'
  name: string
  onConfirm: (name: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(name)
  const rename = action === 'rename'
  const title = rename ? '重命名任务' : '删除任务'
  useEffect(() => {dialog.current?.showModal()}, [])

  return <dialog className="taskDialog" ref={dialog} onCancel={onClose} aria-label={title}>
    <form onSubmit={event => {
      event.preventDefault()
      if (!rename || value.trim()) onConfirm(value.trim())
    }}>
      <h2>{title}</h2>
      {rename
        ? <label>任务名称<input autoFocus value={value} onFocus={event => event.currentTarget.select()} onChange={event => setValue(event.target.value)} maxLength={100} /></label>
        : <p>确定删除「{name}」及其对话、草稿和专属附件吗？</p>}
      <footer>
        <button type="button" onClick={onClose} autoFocus={!rename}>取消</button>
        <button className={rename ? 'confirmRename' : 'confirmDelete'} disabled={rename && !value.trim()}>
          {rename ? '保存名称' : '确认删除'}
        </button>
      </footer>
    </form>
  </dialog>
}
