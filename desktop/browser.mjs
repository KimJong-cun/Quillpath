import {randomUUID} from 'node:crypto'
import {ipcMain} from 'electron'

const world = 1021

// Run in a separate world of the guest document, using only application-owned code.
function pageTool(origin, name, args, prefix) {
  if (location.origin !== origin || !document.body) return {error:'共享页面已切换，请重新共享。'}

  function available(element) {
    return element instanceof HTMLElement && element.isConnected && !element.matches(':disabled,[aria-disabled=true]')
      && !element.closest('[inert],[aria-hidden=true]') && element.getClientRects().length > 0
      && getComputedStyle(element).visibility === 'visible'
  }

  function canType(element) {
    if (element.readOnly) return false
    return element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement
      && ['text','search','email','url','tel','number'].includes(element.type)
  }

  if (name === 'browser_read') {
    const targets = new Map()
    const elements = []
    for (const element of document.querySelectorAll('a[href],button,input,textarea,summary,[role=button],[role=link]')) {
      if (!available(element) || element instanceof HTMLInputElement && ['password','file','hidden'].includes(element.type)) continue
      const label = (element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText
        || element.getAttribute('placeholder') || element.getAttribute('title') || element.name || '').trim().slice(0, 160)
      const ref = `${prefix}:${elements.length + 1}`
      targets.set(ref, element)
      elements.push({ref, label, action:canType(element) ? 'type' : 'click'})
      if (elements.length === 80) break
    }
    globalThis.eiagentBrowserTargets = targets
    return {title:document.title.slice(0, 300), url:location.origin + location.pathname, text:document.body.innerText.slice(0, 10000), elements}
  }

  if (args.action === 'scroll') {
    window.scrollBy({top:args.pixels, behavior:'instant'})
    return {scrolled:true}
  }
  const element = globalThis.eiagentBrowserTargets?.get(args.ref)
  if (!available(element) || element instanceof HTMLInputElement && ['password','file','hidden'].includes(element.type)) {
    return {error:'网页元素已变化，请重新读取页面。'}
  }
  if (args.action === 'type' && !canType(element)) return {error:'此元素不支持填写。'}
  element.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'})
  if (args.action === 'click') {
    element.click()
    return {clicked:true}
  }
  element.focus({preventScroll:true})
  const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, args.text)
  element.dispatchEvent(new Event('input', {bubbles:true}))
  element.dispatchEvent(new Event('change', {bubbles:true}))
  return {typed:true}
}

function validatedArgs(name, args) {
  if (name === 'browser_read') return {}
  if (name !== 'browser_action' || !args || typeof args !== 'object') throw Error('未知网页工具。')
  const {action, ref, text, pixels} = args
  if (action === 'scroll' && Number.isInteger(pixels) && Math.abs(pixels) <= 1200 && pixels !== 0) return {action,pixels}
  if (typeof ref === 'string' && /^[a-f\d-]{36}:\d{1,2}$/.test(ref)) {
    if (action === 'click') return {action,ref}
    if (action === 'type' && typeof text === 'string' && text.length <= 4000) return {action,ref,text}
  }
  throw Error('网页操作参数无效。')
}

export function registerBrowserTools(win, checkSender) {
  const guests = new Map()
  win.webContents.on('did-attach-webview', (_, guest) => {
    const id = guest.id
    guests.set(id, guest)
    guest.once('destroyed', () => guests.delete(id))
  })
  ipcMain.handle('browser:tool', async (event, page, name, args) => {
    checkSender(event)
    const guest = guests.get(page?.id)
    if (!guest || guest.isDestroyed()) throw Error('共享网页已关闭。')
    if (guest.isLoadingMainFrame()) throw Error('网页正在加载，请稍后重新读取。')
    const url = new URL(guest.getURL())
    if (!['http:','https:'].includes(url.protocol) || url.origin !== page.origin) throw Error('网页来源已更改，请重新共享。')
    const input = [url.origin,name,validatedArgs(name,args),randomUUID()]
    const result = await guest.executeJavaScriptInIsolatedWorld(world, [{code:`(${pageTool.toString()})(...${JSON.stringify(input)})`}])
    if (!result || result.error) throw Error(result?.error || '未能读取共享网页。')
    return result
  })
}
