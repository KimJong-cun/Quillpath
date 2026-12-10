import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:https'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {access, readFile, writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import {load} from 'cheerio'

const extensionParts = 'xl/webextensions/'
const extensionTypes = ['application/vnd.ms-office.webextensiontaskpanes+xml', 'application/vnd.ms-office.webextension+xml']
const relationshipType = 'http://schemas.microsoft.com/office/2011/relationships/webextensiontaskpanes'
const rangePattern = /^(?:.{1,100}!)?\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(?::\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?$/i

function editOperations(args) {
  if (!Array.isArray(args.operations) || !args.operations.length || args.operations.length > 20) throw Error('请提供 1 至 20 项 Excel 修改')
  const validCell = value => value === null || (typeof value === 'boolean' || Number.isFinite(value)) || typeof value === 'string' && value.length <= 4000
  const formula = value => typeof value === 'string' && value[0] === '=' && value.length <= 2000
    && !/[\[\]|]/.test(value) && !/\b(?:WEBSERVICE|RTD|HYPERLINK|IMAGE|STOCKHISTORY|FILTERXML|PY|CALL|REGISTER(?:\.ID)?)\s*\(/i.test(value)
  return args.operations.map(operation => {
    const {tool, start_cell, range, values, allow_overwrite} = operation ?? {}
    const address = tool === 'write_cells' ? start_cell : range
    if (typeof address !== 'string' || !address.includes('!') || !rangePattern.test(address)
      || (allow_overwrite !== undefined && typeof allow_overwrite !== 'boolean')) throw Error('Excel 修改需要包含工作表名称的 A1 地址')
    if (tool === 'fill_formula' && formula(operation.formula)) return {tool, range, formula: operation.formula, allow_overwrite}
    if (tool === 'write_cells' && !start_cell.split('!').at(-1).includes(':') && Array.isArray(values) && values.length && values.length <= 1000
      && values.every(row => Array.isArray(row) && row.length && row.length <= 100 && row.every(value => validCell(value)
        && (typeof value !== 'string' || value[0] !== '=' || formula(value))))) {
      return {tool, start_cell, values, allow_overwrite}
    }
    throw Error('无效的 Excel 写入或公式参数')
  })
}

async function amendWorkbook(bytes, template, id) {
  const zip = await JSZip.loadAsync(bytes)
  if (!zip.file('xl/workbook.xml')) throw Error('文件不是有效的 XLSX 工作簿')
  const rels = '_rels/.rels'
  const types = '[Content_Types].xml'
  const readXml = async name => load(await zip.file(name).async('string'), {xml: true})
  const relations = await readXml(rels)
  const contentTypes = await readXml(types)
  const taskPane = relations('Relationship').filter((_, node) => node.attribs.Type === relationshipType)
  if (template) {
    if (taskPane.length || zip.file(/^xl\/webextensions\//i).length) throw Error('该工作簿已有 Office 加载项，请选择不含加载项的工作簿副本')
    for (const entry of template.file(/^xl\/webextensions\//)) {
      zip.file(entry.name, (await entry.async('string')).replaceAll('00000000-0000-0000-0000-000000000000', id))
    }
    relations('Relationships').append(`<Relationship Type="${relationshipType}" Target="/${extensionParts}taskpanes.xml" Id="R${id.replaceAll('-', '')}"/>`)
    for (const [index, name] of ['taskpanes.xml', 'webextension.xml'].entries()) {
      contentTypes('Types').append(`<Override PartName="/${extensionParts}${name}" ContentType="${extensionTypes[index]}"/>`)
    }
  } else {
    taskPane.remove()
    contentTypes('Override').filter((_, node) => node.attribs.PartName?.startsWith('/' + extensionParts)).remove()
    contentTypes('Default').filter((_, node) => extensionTypes.includes(node.attribs.ContentType)).remove()
    zip.remove(extensionParts.slice(0, -1))
  }
  zip.file(rels, relations.xml())
  zip.file(types, contentTypes.xml())
  return zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'})
}

async function excelExecutable() {
  for (const root of [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
    const exe = path.join(root, 'Microsoft Office', 'root', 'Office16', 'EXCEL.EXE')
    if (await access(exe).then(() => true, () => false)) return exe
  }
  throw Error('找不到 Microsoft Excel 桌面版')
}

function manifest(id, url) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="TaskPaneApp">
<Id>${id}</Id><Version>1.0.0.0</Version><ProviderName>EIagent</ProviderName><DefaultLocale>en-US</DefaultLocale>
<DisplayName DefaultValue="EIagent Excel"/><Description DefaultValue="Runs Pi for Excel on a temporary workbook copy."/>
<Hosts><Host Name="Workbook"/></Hosts><DefaultSettings><SourceLocation DefaultValue="${url}"/></DefaultSettings>
<Permissions>ReadWriteDocument</Permissions></OfficeApp>`
}

export async function runExcel(runtime, operation, args, directory, source, signal, confirmSetup) {
  if (process.platform !== 'win32') throw Error('Pi for Excel 桥需要 Windows 版 Microsoft Excel')
  const save = operation === 'excel_edit'
  if (!save && args.range !== undefined && (typeof args.range !== 'string' || !rangePattern.test(args.range))) throw Error('请使用 A1 单元格或矩形区域地址')
  const operations = save ? editOperations(args) : args.range ? [{tool: 'read_range', range: args.range, mode: 'detailed'}]
    : [{tool: 'get_workbook_overview'}]
  const exe = await excelExecutable()
  const require = createRequire(path.join(runtime, 'pi-for-excel', 'package.json'))
  const certDir = path.join(homedir(), '.office-addin-dev-certs')
  const certs = async () => {
    const {verifyCertificates, getHttpsServerOptions} = require('office-addin-dev-certs')
    if (!verifyCertificates()) {
      if (!confirmSetup || !await confirmSetup()) throw Error('Excel 加载项需要信任本机证书，请在允许后重试')
      signal.throwIfAborted()
      const {cert, key} = await getHttpsServerOptions()
      return [cert, key]
    }
    return Promise.all(['localhost.crt', 'localhost.key'].map(name => readFile(path.join(certDir, name))))
  }
  const [bundle, taskpane, templateBytes, [cert, key]] = await Promise.all([
    readFile(path.join(runtime, 'pi-excel-tools.js')),
    readFile(new URL('./pi-taskpane.js', import.meta.url)),
    Promise.resolve().then(() => readFile(require.resolve('office-addin-dev-settings/templates/ExcelWorkbookWithTaskPane.xlsx'))),
    certs(),
  ])
  const id = randomUUID()
  const name = `${id}.xlsx`
  const workbook = path.join(directory, name)
  const manifestPath = path.join(directory, 'manifest.xml')
  const template = await JSZip.loadAsync(templateBytes)
  if (source) await writeFile(workbook, await amendWorkbook(await readFile(source), template, id))
  else {
    const name = extensionParts + 'webextension.xml'
    template.file(name, (await template.file(name).async('string')).replaceAll('00000000-0000-0000-0000-000000000000', id))
    await writeFile(workbook, await template.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'}))
  }
  signal.throwIfAborted()

  let resolveResult, rejectResult
  const result = new Promise((resolve, reject) => {resolveResult = resolve; rejectResult = reject})
  result.catch(() => {})
  const prefix = '/' + randomUUID() + '/'
  let host
  let handedOff = false
  let stage = '等待 Excel 打开副本'
  const server = createServer({cert, key}, async (request, response) => {
    const requestPath = request.url?.split('?', 1)[0]
    if (process.env.EIAGENT_DEBUG_OFFICE) console.error('Excel bridge', request.method, requestPath?.split('/').at(-1))
    if (request.headers.host !== host || !requestPath?.startsWith(prefix)) {
      response.writeHead(404).end()
      return
    }
    response.setHeader('Cache-Control', 'no-store')
    const route = requestPath.slice(prefix.length)
    if (request.method === 'GET') {
      if (route === 'index.html') {
        stage = '等待 Office.js 初始化'
        response.setHeader('Content-Type', 'text/html; charset=utf-8').end('<!doctype html><meta charset="utf-8"><title>EIagent · Excel</title><script src="https://officeapis.public.onecdn.static.microsoft/1/office.js"></script><p>EIagent 正在处理工作簿副本。</p><script type="module" src="taskpane.js"></script>')
      }
      else if (route === 'taskpane.js') response.setHeader('Content-Type', 'text/javascript; charset=utf-8').end(taskpane)
      else if (route === 'pi-excel-tools.js') response.setHeader('Content-Type', 'text/javascript; charset=utf-8').end(bundle)
      else if (route === 'job' && !handedOff) {
        stage = '等待 Pi for Excel 执行及回读'
        handedOff = true
        response.setHeader('Content-Type', 'application/json').end(JSON.stringify({name, operations, save}))
      } else response.writeHead(404).end()
    } else if (route === 'job' && request.method === 'POST' && request.headers.origin === `https://${host}`) {
      try {
        const parts = []
        let size = 0
        for await (const chunk of request) {
          size += chunk.length
          if (size > 384_000) throw Error('Excel 返回结果超过限制')
          parts.push(chunk)
        }
        const message = JSON.parse(Buffer.concat(parts).toString('utf8'))
        if (typeof message.error === 'string') rejectResult(Error(message.error))
        else if (handedOff && Array.isArray(message.results) && message.results.length === operations.length) resolveResult(message.results)
        else throw Error('Excel 返回结果无效')
        response.writeHead(204).end()
      } catch (error) {
        rejectResult(error)
        if (!response.destroyed) response.writeHead(400).end()
      }
    } else response.writeHead(404).end()
  })
  if (process.env.EIAGENT_DEBUG_OFFICE) server.on('tlsClientError', error => console.error('Excel bridge TLS:', error.message))

  const settings = require('office-addin-dev-settings')
  let child
  let registered = false
  const cancel = () => rejectResult(signal.reason)
  const deadline = setTimeout(() => rejectResult(Error(`Excel 加载项未响应（${stage}），请检查 Excel 窗口、加载项与 Office.js 网络连接`)), 90_000)
  signal.addEventListener('abort', cancel, {once: true})
  let results
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    host = `localhost:${server.address().port}`
    await writeFile(manifestPath, manifest(id, `https://${host}${prefix}index.html`), 'utf8')
    await settings.registerAddIn(manifestPath)
    registered = true
    signal.throwIfAborted()
    child = spawn(exe, ['/x', workbook], {windowsHide: true, stdio: 'ignore'})
    child.once('error', rejectResult)
    child.once('exit', () => rejectResult(Error('Excel 在加载项返回前已关闭')))
    results = await result
  } finally {
    clearTimeout(deadline)
    signal.removeEventListener('abort', cancel)
    server.close()
    server.closeAllConnections()
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit', {signal: AbortSignal.timeout(5000)})
      child.kill()
      await exited.catch(() => {})
    }
    if (registered) await settings.unregisterAddIn(manifestPath).catch(console.error)
  }
  if (!save) return {results}
  signal.throwIfAborted()
  const file = path.join(directory, 'result.xlsx')
  await writeFile(file, await amendWorkbook(await readFile(workbook)))
  const summaries = results.flatMap(({changes}, index) => changes ? [
    `第 ${index + 1} 项：${changes.changedCount} 个单元格变更`,
    ...changes.sample.map(cell => `${cell.address}：${cell.beforeFormula || cell.beforeValue || '（空）'} → ${cell.afterFormula || cell.afterValue || '（空）'}`),
    ...(changes.truncated ? ['可打开副本查看完整变更范围'] : []),
  ] : [])
  return {file, changes: summaries.length ? summaries : ['工作簿已执行写入和回读校验'], results: results.map(({text}) => text)}
}
