type Unchanged = {same: string[], oldStart: number, newStart: number}
type Change = {old: string[], new: string[], oldStart: number, newStart: number}
export type Comparison = {groups: (Unchanged | Change)[], word: boolean}
export function compareFiles(before: File, after: File): Promise<Comparison>
export function decodeText(bytes: ArrayBuffer): string
export function nearestParagraph(element: Element): Element | undefined
export function paragraphText(paragraph: Element): string
export function openWord(bytes: ArrayBuffer): Promise<{
  zip: import('jszip'), document: XMLDocument, body: Element, paragraphs: Element[]
}>
