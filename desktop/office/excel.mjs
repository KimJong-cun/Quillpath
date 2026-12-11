import {spawn} from 'node:child_process'
import {readFile, writeFile} from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'

const script = new URL('./excel-com.ps1', import.meta.url)
const rangePattern = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})(?::\$?([A-Z]{1,3})\$?([1-9]\d{0,6}))?$/i
const maxCells = 100_000

function parseRange(value, requireSheet = false) {
  if (typeof value !== 'string' || value.length > 132) throw Error('请输入有效的 Excel A1 地址')
  const separator = value.lastIndexOf('!')
  const sheet = separator < 0 ? undefined : value.slice(0, separator).replace(/^'(.*)'$/, '$1').replaceAll("''", "'")
  const address = value.slice(separator + 1)
  const match = rangePattern.exec(address)
  if (!match || ((requireSheet || separator >= 0) && !sheet)) throw Error('请输入有效的 Excel A1 地址，写入时须指定工作表')
  const [, firstColumn, firstRow, lastColumn = firstColumn, lastRow = firstRow] = match
  const column = name => Array.from(name.toUpperCase()).reduce((number, char) => number * 26 + char.charCodeAt(0) - 64, 0)
  const rowCount = Math.abs(Number(lastRow) - Number(firstRow)) + 1
  const columnCount = Math.abs(column(lastColumn) - column(firstColumn)) + 1
  if (Math.max(Number(firstRow), Number(lastRow)) > 1_048_576 || Math.max(column(firstColumn), column(lastColumn)) > 16_384
    || rowCount * columnCount > maxCells) throw Error('Excel 地址超出范围')
  return {sheet, address}
}

function editOperations(operations) {
  if (!Array.isArray(operations) || !operations.length || operations.length > 20) throw Error('请提供 1 至 20 项 Excel 修改')
  const formula = value => typeof value === 'string' && value.startsWith('=') && value.length <= 2000
    && !/[\[\]|]/.test(value)
    && !/\b(?:WEBSERVICE|RTD|HYPERLINK|IMAGE|STOCKHISTORY|FILTERXML|PY|CALL|REGISTER(?:\.ID)?)\s*\(/i.test(value)
  const validCell = value => value === null || typeof value === 'boolean' || Number.isFinite(value)
    || typeof value === 'string' && value.length <= 4000 && (!value.startsWith('=') || formula(value))
  return operations.map(operation => {
    const {tool, start_cell, range, values, allow_overwrite, formula: expression} = operation ?? {}
    if (allow_overwrite !== undefined && typeof allow_overwrite !== 'boolean') throw Error('无效的 Excel 覆盖选项')
    if (tool === 'fill_formula' && formula(expression)) {
      return {tool, ...parseRange(range, true), formula: expression, allow_overwrite}
    }
    if (tool === 'write_cells' && typeof start_cell === 'string' && !start_cell.split('!').at(-1).includes(':')
      && Array.isArray(values) && values.length && values.length <= 1000
      && values.every(row => Array.isArray(row) && row.length && row.length <= 100 && row.every(validCell))) {
      return {tool, ...parseRange(start_cell, true), values, allow_overwrite}
    }
    throw Error('无效的 Excel 写入或公式参数')
  })
}

async function checkedWorkbook(source) {
  let zip
  try { zip = await JSZip.loadAsync(await readFile(source)) }
  catch { throw Error('请选择有效且未加密的 XLSX 工作簿') }
  if (!zip.file('xl/workbook.xml')) throw Error('请选择有效的 XLSX 工作簿')
  if (zip.file(/^xl\/(?:vbaProject\.bin$|macrosheets\/|externalLinks\/|connections\.xml$|queryTables\/|activex\/|embeddings\/|webextensions\/)/i).length) {
    throw Error('工作簿包含宏、外部连接或嵌入式加载项，请先在 Excel 中另存为普通 XLSX 副本')
  }
}

async function runWorker(job, directory, signal) {
  const cancelFile = path.join(directory, 'cancel-excel')
  const jobFile = path.join(directory, 'excel-job.json')
  await writeFile(jobFile, JSON.stringify({...job, cancelFile}), 'utf8')
  const source = await readFile(script, 'utf8')
  signal.throwIfAborted()
  const command = Buffer.from(source, 'utf16le').toString('base64')
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', command], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: {...process.env, EIAGENT_EXCEL_JOB: jobFile},
  })
  const stdout = [], stderr = []
  child.stdout.on('data', chunk => stdout.push(chunk))
  child.stderr.on('data', chunk => stderr.push(chunk))
  let forced, failure
  function stop(reason) {
    if (failure) return
    failure = reason
    void writeFile(cancelFile, '').catch(() => {})
    forced = setTimeout(() => child.kill(), 7_000)
  }
  const cancel = () => stop(signal.reason ?? Error('Excel 操作已取消'))
  const timeout = setTimeout(() => stop(Error('Excel 操作超过 90 秒')), 90_000)
  signal.addEventListener('abort', cancel, {once: true})
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', resolve)
    })
    if (failure) throw failure
    signal.throwIfAborted()
    const text = Buffer.concat(stdout).toString('utf8').trim()
    const result = text ? JSON.parse(text) : null
    if (!result?.ok || code !== 0) {
      if (!result?.error || process.env.EIAGENT_DEBUG_OFFICE) console.error('Excel worker:', Buffer.concat(stderr).toString('utf8').trim())
      throw Error(result?.error || '本机 Excel 未能完成操作')
    }
    return result
  } finally {
    clearTimeout(timeout)
    clearTimeout(forced)
    signal.removeEventListener('abort', cancel)
  }
}

export async function runExcel(operation, args, directory, source, signal) {
  if (process.platform !== 'win32') throw Error('Excel 工具需要 Windows 版 Microsoft Excel')
  if (source) await checkedWorkbook(source)
  const edit = operation === 'excel_edit'
  const output = edit ? path.join(directory, 'result.xlsx') : undefined
  const result = await runWorker({
    source, output, range: !edit && args.range !== undefined ? parseRange(args.range) : undefined,
    operations: edit ? editOperations(args.operations) : undefined,
  }, directory, signal)
  return edit ? {file: output, changes: result.changes, results: result.results} : {results: [{text: result.text}]}
}
