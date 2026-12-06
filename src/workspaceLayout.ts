import {useEffect, useRef, useState} from 'react'

export const defaultVisibility = [true, true, true]
const defaultWidths = [19, 42, 39]
const visibilityKey = 'eiagent.layout.visibility'
const widthsKey = 'eiagent.layout.widths'

function read(key: string): unknown {
  try {return JSON.parse(localStorage.getItem(key) ?? 'null')}
  catch {return null}
}

function write(key: string, value: unknown) {
  try {localStorage.setItem(key, JSON.stringify(value))}
  catch { /* Layout still works when local storage is unavailable. */ }
}

function readVisibility() {
  const saved = read(visibilityKey)
  return Array.isArray(saved) && saved.length === 3 && saved.every(value => typeof value === 'boolean')
    ? saved as boolean[] : defaultVisibility
}

export function useWorkspaceLayout() {
  const [visible, setVisible] = useState(readVisibility)
  const [revision, setRevision] = useState(0)
  const widths = useRef<Record<string, number[]>>(null)
  if (!widths.current) {
    const saved = read(widthsKey)
    widths.current = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, number[]> : {}
  }
  const savedWidths = widths.current
  const combination = visible.map(value => value ? '1' : '0').join('')
  const defaults = defaultWidths.filter((_, index) => visible[index])
  const total = defaults.reduce((sum, width) => sum + width, 0)
  const saved = savedWidths[combination]
  const sizes = Array.isArray(saved) && saved.length === defaults.length
    && saved.every(width => Number.isFinite(width) && width > 0) ? saved : defaults.map(width => width * 100 / total)

  useEffect(() => write(visibilityKey, visible), [visible])

  function remember(layout: number[]) {
    if (!layout.length || layout.length !== defaults.length) return
    savedWidths[combination] = layout
    write(widthsKey, savedWidths)
  }

  function reset() {
    widths.current = {}
    write(widthsKey, widths.current)
    setVisible(defaultVisibility)
    setRevision(value => value + 1)
  }

  return {visible, setVisible, sizes, remember, reset, revision}
}
