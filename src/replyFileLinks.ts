import type {Element, Parent, Root} from 'hast'
import type {WorkspaceFileReference} from './workspaceFiles'

type Delivery = WorkspaceFileReference & {position: number, alias?: string, folder?: boolean}

export function workspaceFileHref(path: string) {
  return './' + path.split('/').map(encodeURIComponent).join('/')
}

export function indexReplyFiles(deliveries: Delivery[]) {
  const references = new Map<string, Delivery[]>()
  const mentionKeys = new Set<string>()
  for (const file of deliveries) {
    const mention = file.alias ?? file.path.split('/').at(-1)!
    mentionKeys.add(mention)
    if (!file.alias) mentionKeys.add(file.path)
    for (const key of new Set([file.path, mention])) {
      const indexed = references.get(key) ?? []
      indexed.push(file)
      references.set(key, indexed)
    }
  }
  const patterns = [...mentionKeys].sort((a,b)=>b.length-a.length)
    .map(path=>path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[/\\\\]'))
  const mentions = patterns.length ? new RegExp('(?<![a-zA-Z0-9_.%:/\\\\-])(?:\\.[/\\\\])?(?:'+patterns.join('|')+')'+
    '(?![a-zA-Z0-9_%/\\\\-]|\\.[a-zA-Z0-9_])', 'g') : undefined

  function resolve(raw: string, position: number, encoded = false) {
    let key = raw
    if (encoded) {
      try {key = decodeURIComponent(raw)} catch {return}
    }
    key = key.replaceAll('\\','/').replace(/^\.\//,'')
    const possible = references.get(key)
    if (!possible) return
    const available = new Map<string, Delivery>()
    const sameReply = new Map<string, Delivery>()
    for (const delivery of possible) {
      if (delivery.position > position) continue
      const id = delivery.workspace + '\0' + delivery.path
      available.set(id, delivery)
      if (delivery.position === position) sameReply.set(id,delivery)
    }
    if (sameReply.size === 1) return sameReply.values().next().value
    if (available.size === 1) return available.values().next().value
  }

  function decorate(position: number) {
    function walk(parent: Parent) {
      parent.children = parent.children.flatMap(child=>{
        if (child.type === 'text' && mentions) {
          let cursor=0
          const pieces: Parent['children'] = []
          for (const match of child.value.matchAll(mentions)) {
            const file = resolve(match[0], position)
            if (!file) continue
            const index = match.index
            if (index > cursor) pieces.push({type:'text', value:child.value.slice(cursor,index)})
            pieces.push(fileLink(file, {type:'text',value:match[0]}))
            cursor=index+match[0].length
          }
          if (!pieces.length) return [child]
          if (cursor < child.value.length) pieces.push({type:'text', value:child.value.slice(cursor)})
          return pieces
        }
        if (child.type !== 'element' || ['a','pre','script','style'].includes(child.tagName)) return [child]
        if (child.tagName === 'code') {
          const content = child.children[0]
          const file = child.children.length === 1 && content.type === 'text' ? resolve(content.value, position) : undefined
          return [file ? fileLink(file, child) : child]
        }
        walk(child)
        return [child]
      })
    }
    return () => (tree: Root) => {if (references.size) walk(tree)}
  }

  return {resolve, decorate}
}

function fileLink(file: Delivery, child: Element['children'][number]): Element {
  return {type:'element',tagName:'a',properties:{href:workspaceFileHref(file.path),dataReplyPath:Boolean(file.alias)},children:[child]}
}
