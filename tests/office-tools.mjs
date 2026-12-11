import assert from 'node:assert/strict'
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import {officeSession} from '../desktop/office/session.mjs'

const root = await mkdtemp(path.join(tmpdir(), 'ei-office-test-'))
const office = officeSession()
const delivery = name => path.join(root, '交付文档', name)
const hasFile = async name => readFile(delivery(name)).then(() => true, () => false)
const slide = index => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#F8F6F1"/><text x="90" y="120" font-family="Arial" font-size="42" fill="#242622">实验结果 ${index}</text></svg>`

try {
  const output = '实验结果.pptx'
  await assert.rejects(office.run(root, 'task', 'ppt_create', {output: '../outside.pptx', slides: [slide(1)]}))
  await assert.rejects(office.run(root, 'task', 'ppt_create', {output, slides: ['<svg><image href="file:///other.png"/></svg>']}))
  const stopped = office.run(root, 'task', 'ppt_create', {output, slides: [slide(1)]}, 'stopped')
  office.cancel(root, 'task', 'stopped')
  await assert.rejects(stopped, {name: 'AbortError'})
  assert.deepEqual(await office.list(root, 'task'), [])
  const first = await office.run(root, 'task', 'ppt_create', {output, slides: Array.from({length: 5}, (_, index) => slide(index + 1))})
  assert.equal(await hasFile(output), false)
  await assert.rejects(office.decide(root, 'other-task', first.proposal.id, true))
  await office.decide(root, 'task', first.proposal.id, false)
  assert.equal(await hasFile(output), false)
  const second = await office.run(root, 'task', 'ppt_create', {output, slides: Array.from({length: 5}, (_, index) => slide(index + 1))})
  assert.throws(() => office.presentationPath(root, 'other-task', second.proposal.id), /不属于当前任务/)
  assert.throws(() => office.presentationPath(path.dirname(root), 'task', second.proposal.id), /不属于当前任务/)
  const reviewed = await readFile(office.presentationPath(root, 'task', second.proposal.id))
  assert.equal(second.proposal.path, '交付文档/' + output)
  await mkdir(delivery(''))
  await writeFile(delivery(output), 'existing')
  await assert.rejects(office.decide(root, 'task', second.proposal.id, true))
  assert.equal(await readFile(delivery(output), 'utf8'), 'existing')
  await rm(delivery(output))
  const preview = await office.preview(root, 'task', second.proposal.id)
  assert.equal(path.basename(preview), output)
  await writeFile(preview, 'preview edited independently')
  assert.equal(await office.decide(root, 'task', second.proposal.id, true), second.proposal.path)
  const bytes = await readFile(delivery(output))
  assert.deepEqual(bytes, reviewed)
  assert.throws(() => office.presentationPath(root, 'task', second.proposal.id), /不存在/)
  const zip = await JSZip.loadAsync(bytes)
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length, 5)
  assert.match(await zip.file('ppt/slides/slide1.xml').async('string'), /<a:t>实验结果 1<\/a:t>/)
  const proposal = await office.run(root, 'task', 'ppt_edit', {source: second.proposal.path, output: '实验修订.pptx', delivery_folder: '实验复核', replacements: [{page: 2, before: '实验结果 2', after: '修订结果 2'}]})
  assert.deepEqual(await readFile(delivery(output)), bytes)
  await office.decide(root, 'task', proposal.proposal.id, true)
  const revised = await JSZip.loadAsync(await readFile(delivery('实验复核/实验修订.pptx')))
  assert.match(await revised.file('ppt/slides/slide2.xml').async('string'), /<a:t>修订结果 2<\/a:t>/)
  assert.equal(await revised.file('ppt/slides/slide1.xml').async('string'), await zip.file('ppt/slides/slide1.xml').async('string'))
  if (process.env.EIAGENT_TEST_EXCEL === '1') {
    const sourceName = '原始实验数据.xlsx'
    const source = '交付文档/' + sourceName
    const created = await office.run(root, 'task', 'excel_edit', {output: sourceName, operations: [
      {tool: 'write_cells', start_cell: 'Sheet1!A1', values: [['样品', '得分'], ['A', 2], ['B', 3]]},
    ]})
    await office.decide(root, 'task', created.proposal.id, true)
    const original = await readFile(path.join(root, source))
    const raw = await office.run(root, 'task', 'excel_read', {source, range: 'Sheet1!A1:B3'})
    assert.match(raw.results[0].text, /样品/)
    await assert.rejects(office.run(root, 'task', 'excel_read', {source, range: 'Missing!A1'}), /工作表不存在/)
    await assert.rejects(office.run(root, 'task', 'excel_edit', {source, output: '实验数据.xlsx', operations: [
      {tool: 'write_cells', start_cell: 'Sheet1!B2', values: [[9]]},
    ]}), /已有内容/)
    const workbook = await office.run(root, 'task', 'excel_edit', {source, output: '实验数据.xlsx', operations: [
      {tool: 'write_cells', start_cell: 'Sheet1!C2', values: [['001', true], ['+02', false], [0, true]]},
      {tool: 'fill_formula', range: 'Sheet1!B4', formula: '=SUM(B2:B3)'},
      {tool: 'fill_formula', range: 'Sheet1!E2:E3', formula: '=B2*2'},
    ]})
    assert.match(workbook.proposal.changes.join('\n'), /B4.*SUM\(B2:B3\)/)
    assert.equal(await hasFile('实验数据.xlsx'), false)
    assert.match(workbook.proposal.changes.join('\n'), /D3.*→ False/i)
    assert.match(workbook.proposal.changes.join('\n'), /C4.*→ 0/)
    const report = await office.run(root, 'task', 'excel_read', {draft: workbook.proposal.id, range: 'Sheet1!A1:B4'})
    assert.match(JSON.stringify(report), /SUM\(B2:B3\)/)
    assert.match(JSON.stringify(report), /\b5\b/)
    await office.decide(root, 'task', workbook.proposal.id, true)
    assert.deepEqual(await readFile(path.join(root, source)), original)
    const xlsx = await JSZip.loadAsync(await readFile(delivery('实验数据.xlsx')))
    assert.equal(xlsx.file(/^xl\/webextensions\//).length, 0)
    const sheet = await xlsx.file('xl/worksheets/sheet1.xml').async('string')
    assert.match(sheet, /r="B4"[^>]*><f>SUM\(B2:B3\)<\/f><v>5<\/v>/)
    assert.match(sheet, /r="E2"[^>]*><f(?: [^>]*)?>B2\*2<\/f><v>4<\/v>/)
    assert.match(sheet, /r="E3"[^>]*><f(?: [^>]*)?(?:\/>|>B3\*2<\/f>)<v>6<\/v>/)
    assert.match(await xlsx.file('xl/sharedStrings.xml').async('string'), /<t>001<\/t>.*<t>\+02<\/t>/s)
    const overview = await office.run(root, 'task', 'excel_read', {source: workbook.proposal.path})
    assert.match(overview.results[0].text, /Sheet1/)
    const combined = await office.run(root, 'task', 'ppt_create', {output: '实验汇报.pptx', slides: [
      '实验概况', '样品 A：2 分', '样品 B：3 分', '总分：5 分', '样品得分汇总',
    ].map((title, index) => slide(index + 1).replace(`实验结果 ${index + 1}`, title))})
    await office.decide(root, 'task', combined.proposal.id, true)
    const deck = await JSZip.loadAsync(await readFile(delivery('实验汇报.pptx')))
    assert.equal(deck.file(/^ppt\/slides\/slide\d+\.xml$/).length, 5)
    assert.match(await deck.file('ppt/slides/slide4.xml').async('string'), /<a:t>总分：5 分<\/a:t>/)
  }
  console.log('Office tool acceptance passed')
} finally {
  await office.close()
  await rm(root, {recursive: true, force: true})
}
