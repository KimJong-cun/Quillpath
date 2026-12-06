import {Minus, Plus} from 'lucide-react'

export type Zoom = number | 'auto'

export function PreviewZoom({zoom, fit = 100, onChange}: {zoom: Zoom, fit?: number, onChange: (zoom: Zoom) => void}) {
  const percent = zoom === 'auto' ? fit : zoom
  return <>
    <button type="button" aria-pressed={zoom === 'auto'} title="适合预览栏宽度" onClick={() => onChange('auto')}>自动</button>
    <button type="button" aria-label="缩小" disabled={percent <= 50} onClick={() => onChange(Math.max(50, percent - 10))}><Minus/></button>
    <button type="button" className="zoomReset" aria-label="重置缩放" title="重置为 100%"
      disabled={zoom === 100} onClick={() => onChange(100)}>{percent}%</button>
    <button type="button" aria-label="放大" disabled={percent >= 200} onClick={() => onChange(Math.min(200, Math.max(50, percent + 10)))}><Plus/></button>
  </>
}
