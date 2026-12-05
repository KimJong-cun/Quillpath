import {Minus, Plus} from 'lucide-react'

export function PreviewZoom({zoom, onChange}: {zoom: number, onChange: (zoom: number) => void}) {
  return <>
    <button type="button" aria-label="缩小" disabled={zoom <= 50} onClick={() => onChange(zoom - 10)}><Minus/></button>
    <button type="button" className="zoomReset" aria-label="重置缩放" title="重置为 100%"
      disabled={zoom === 100} onClick={() => onChange(100)}>{zoom}%</button>
    <button type="button" aria-label="放大" disabled={zoom >= 200} onClick={() => onChange(zoom + 10)}><Plus/></button>
  </>
}
