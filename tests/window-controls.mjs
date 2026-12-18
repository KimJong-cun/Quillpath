import { _electron, expect } from 'playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const profile=mkdtempSync(join(tmpdir(),'quillpath-window-'))
const app=await _electron.launch({args:['desktop/main.mjs','--user-data-dir='+profile],timeout:15000})
try {
  const page=await app.firstWindow({timeout:15000})
  page.setDefaultTimeout(5000)
  const win=await app.browserWindow(page)
  const controls=page.locator('.windowControls')
  await expect(controls.locator('button')).toHaveCount(3)
  for(const button of await controls.locator('button').all()){
    await expect(button).toHaveCSS('border-top-width','0px')
    expect(await button.evaluate(el=>getComputedStyle(el,'::before').borderRadius)).toBe('50%')
  }
  await controls.hover()
  await expect(controls.locator('svg').first()).toHaveCSS('opacity','1')
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('最大化窗口')
  await expect.poll(()=>win.evaluate(w=>w.isMaximized())).toBe(true)
  await click('还原窗口')
  await expect.poll(()=>win.evaluate(w=>w.isMaximized())).toBe(false)
  await win.evaluate(w=>w.setSize(360,640))
  await expect.poll(()=>page.evaluate(()=>innerWidth)).toBeLessThanOrEqual(360)
  expect(await page.locator('.bar').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await click('最小化窗口')
  await expect.poll(()=>win.evaluate(w=>w.isMinimized())).toBe(true)
  await win.evaluate(w=>w.restore())
  await Promise.all([page.waitForEvent('close'),click('关闭窗口')])
} finally { await app.close() }
