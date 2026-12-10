import {tools} from './pi-excel-tools.js'

const status = document.querySelector('p')
const endpoint = new URL('./job', location.href)

async function reply(data) {
  const response = await fetch(endpoint, {method: 'POST', cache: 'no-store', body: JSON.stringify(data)})
  if (!response.ok) throw Error('EIagent 已结束这次任务')
}

try {
  if (typeof Office === 'undefined') throw Error('无法连接 Microsoft Office.js CDN')
  const {host} = await Office.onReady()
  if (host !== Office.HostType.Excel) throw Error('请在 Excel 中打开工作簿')
  const response = await fetch(endpoint, {cache: 'no-store'})
  if (!response.ok) throw Error('EIagent 已结束这次任务')
  const job = await response.json()
  const documentUrl = decodeURIComponent(Office.context.document.url || '')
  if (documentUrl.split(/[/\\]/).at(-1) !== job.name) throw Error('当前工作簿与 EIagent 副本不匹配')
  const results = []
  for (const [index, {tool, ...args}] of job.operations.entries()) {
    const result = await tools.find(entry => entry.name === tool).execute(String(index), args)
    const text = result.content.filter(block => block.type === 'text').map(block => block.text).join('\n').slice(0, 12_000)
    const details = result.details
    // These pinned Pi readers return Office errors as text without isError.
    const readError = tool === 'read_range' && text.startsWith('Error reading "')
      || tool === 'get_workbook_overview' && text.startsWith('Error getting workbook overview:')
    if (readError || result.isError || details?.blocked || details?.verification === 'failed' || details?.notWrittenCount || details?.formulaErrorCount) {
      throw Error(text || 'Excel 回读校验失败')
    }
    results.push({text, changes: details?.changes})
  }
  if (job.save) {
    await Excel.run(async context => {
      context.workbook.save(Excel.SaveBehavior.save)
      await context.sync()
    })
  }
  await reply({results})
  status.textContent = '已完成，可以关闭此工作簿。'
} catch (error) {
  status.textContent = error.message
  await reply({error: error.message}).catch(() => {})
}
