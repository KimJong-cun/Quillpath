import {cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {createRequire, isBuiltin} from 'node:module'
import path from 'node:path'

const [officeSource, destination] = process.argv.slice(2).map(item => path.resolve(item))
const pi = path.join(officeSource, 'pi-for-excel')
const modules = path.join(pi, 'node_modules')
const piTarget = path.join(destination, 'pi-for-excel')
const ppt = path.join(officeSource, 'ppt-master', 'skills', 'ppt-master')
const pptTarget = path.join(destination, 'ppt-master', 'skills', 'ppt-master')
await mkdir(piTarget, {recursive: true})
await mkdir(pptTarget, {recursive: true})
await cp(path.join(officeSource, 'pi-excel-tools.js'), path.join(destination, 'pi-excel-tools.js'))
await cp(path.join(pi, 'LICENSE'), path.join(piTarget, 'LICENSE'))
await cp(ppt, pptTarget, {
  recursive: true,
  filter: file => !['__pycache__', 'tests'].includes(path.basename(file)),
})

const copied = new Set()
async function copyPackage(name, importer, optional = false) {
  if (isBuiltin(name)) return
  const require = createRequire(importer)
  const manifest = require.resolve.paths(name)
    .map(directory => path.join(directory, name, 'package.json'))
    .find(file => file.startsWith(modules + path.sep) && existsSync(file))
  if (!manifest) {
    if (optional) return
    throw Error(`Required Excel runtime package not found: ${name}`)
  }
  const source = path.dirname(manifest)
  if (copied.has(source)) return
  copied.add(source)
  await cp(source, path.join(piTarget, path.relative(pi, source)), {
    recursive: true,
    filter: file => !['node_modules', '.git', '__tests__'].includes(path.basename(file)),
  })
  const info = JSON.parse(await readFile(manifest, 'utf8'))
  const dependencies = {...info.dependencies, ...info.peerDependencies, ...info.optionalDependencies}
  for (const dependency of Object.keys(dependencies)) {
    await copyPackage(dependency, manifest, Object.hasOwn(info.optionalDependencies ?? {}, dependency)
      || info.peerDependenciesMeta?.[dependency]?.optional === true)
  }
}

for (const name of ['office-addin-dev-certs', 'office-addin-dev-settings']) {
  await copyPackage(name, path.join(pi, 'package.json'))
}
await writeFile(path.join(piTarget, 'package.json'), '{"name":"eiagent-pi-excel-runtime","private":true}\n')
if ((await readdir(path.join(piTarget, 'node_modules'))).length === 0) throw Error('Empty Excel runtime')
console.log(`Excel runtime includes ${copied.size} locked npm packages.`)
