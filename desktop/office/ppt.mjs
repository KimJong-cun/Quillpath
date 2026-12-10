import {execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {promisify} from 'node:util'
import {load} from 'cheerio'

const execute = promisify(execFile)
const elements = new Set('svg g rect circle ellipse path line polyline polygon text tspan defs linearGradient radialGradient stop'.split(' '))

function validateSlide(svg) {
  if (typeof svg !== 'string' || svg.length > 150_000 || /<!|<\?/.test(svg)) throw Error('幻灯片 SVG 无效或超过大小限制')
  const $ = load(svg, {xml: true})
  const roots = $.root().children()
  if (roots.length !== 1 || roots[0].name !== 'svg' || roots.attr('xmlns') !== 'http://www.w3.org/2000/svg') throw Error('每页需要一个带 SVG 命名空间的根元素')
  for (const node of $('*').toArray()) {
    if (!elements.has(node.name)) throw Error(`幻灯片 SVG 元素不受支持：${node.name}`)
    for (const [name, value] of Object.entries(node.attribs)) {
      if (/^(?:on|style$|(?:.*:)?href$|src$|xml:base$)/i.test(name) || /\b(?:file|https?|data):/i.test(value) && name !== 'xmlns'
        || /url\s*\(/i.test(value) && !/^url\(#[\w.-]+\)$/.test(value)) throw Error('幻灯片 SVG 只能引用本页图元')
    }
  }
}

export async function runPpt(runtime, operation, args, directory, source, signal) {
  const scripts = path.join(runtime, 'ppt-master', 'skills', 'ppt-master', 'scripts')
  const embeddedPython = path.join(runtime, 'python', 'python.exe')
  const embedded = process.platform === 'win32' && existsSync(embeddedPython)
  const python = embedded ? embeddedPython : path.join(runtime, 'python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  const output = path.join(directory, 'result.pptx')
  const project = path.join(directory, 'project')
  async function run(script, ...parameters) {
    signal.throwIfAborted()
    try {
      const file = path.join(scripts, script + '.py')
      // The Windows embeddable distribution keeps sibling imports off sys.path by default.
      const launch = embedded ? ['-B', '-X', 'utf8', '-c',
        'import runpy, sys; sys.path.append(sys.argv[1]); del sys.argv[:2]; runpy.run_path(sys.argv[0], run_name="__main__")',
        scripts, file] : [file]
      const {stdout} = await execute(python, [...launch, ...parameters], {
        cwd: directory, windowsHide: true, timeout: 90_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8',
        env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8'}, signal,
      })
      return stdout
    } catch (error) {
      signal.throwIfAborted()
      if (error.code === 'ENOENT') throw Error('PPT Master 运行环境未安装')
      throw Error(`PPT Master ${script} 失败：${(error.stderr || error.stdout || error.message).trim().slice(-2200)}`)
    }
  }
  if (operation === 'ppt_create') {
    const {slides} = args
    if (!Array.isArray(slides) || !slides.length || slides.length > 25) throw Error('请提交 1 至 25 页幻灯片')
    slides.forEach(validateSlide)
    const pages = path.join(project, 'svg_output')
    await mkdir(pages, {recursive: true})
    await Promise.all(slides.map((svg, index) => writeFile(path.join(pages, `${String(index + 1).padStart(2, '0')}.svg`), svg, 'utf8')))
    await run('svg_quality_checker', project, '--quick-generate', '--canonical-authoring', '--stage', 'final', '--json')
    await run('svg_to_pptx', project, '--quick-generate', '-o', output)
    return {file: output, changes: [`新建 ${slides.length} 页可编辑幻灯片`]}
  }

  await run('pptx_to_svg', source, '-o', project, '--inheritance-mode', 'both', '--roundtrip')
  const pages = path.join(project, 'authoring-svg-flat')
  const files = (await readdir(pages)).filter(name => /^slide_\d+\.svg$/.test(name)).sort((a, b) => a.localeCompare(b, 'en', {numeric: true}))
  if (operation === 'ppt_read') {
    const first = args.page ?? 1
    if (!Number.isInteger(first) || first < 1 || first > files.length) throw Error('幻灯片页码无效')
    const selected = files.slice(first - 1, args.page ? first : first + 9)
    const slides = await Promise.all(selected.map(async (name, index) => {
      const $ = load(await readFile(path.join(pages, name), 'utf8'), {xml: true})
      return {page: first + index, text: $('text').toArray().map(node => $(node).text()).join('\n').slice(0, 2400)}
    }))
    return {slides, totalPages: files.length, nextPage: first + selected.length <= files.length ? first + selected.length : undefined}
  }

  const {replacements} = args
  if (!Array.isArray(replacements) || !replacements.length || replacements.length > 50) throw Error('请提供 1 至 50 处幻灯片文字修改')
  const changes = []
  for (const {page, before, after} of replacements) {
    if (!Number.isInteger(page) || !files[page - 1] || typeof before !== 'string' || !before || before.length > 2000
      || typeof after !== 'string' || after.length > 2000 || before === after) throw Error('无效的幻灯片文字修改')
    const file = path.join(pages, files[page - 1])
    const $ = load(await readFile(file, 'utf8'), {xml: true})
    const nodes = $('text, tspan').toArray().flatMap(node => node.children.filter(child => child.type === 'text' && child.data.includes(before)))
    if (nodes.length !== 1 || nodes[0].data.split(before).length !== 2) throw Error(`第 ${page} 页需要可唯一定位的同一文本片段：${before}`)
    nodes[0].data = nodes[0].data.replace(before, () => after)
    await writeFile(file, $.xml(), 'utf8')
    changes.push(`第 ${page} 页：${before} → ${after || '（删除）'}`)
  }
  await run('svg_authoring_view', pages, '--refresh-summary')
  await run('svg_quality_checker', project, '--roundtrip', '--json')
  await run('svg_to_pptx', project, '--roundtrip', '-o', output)
  return {file: output, changes}
}
