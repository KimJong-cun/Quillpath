import {cp} from 'node:fs/promises'
import path from 'node:path'

const [officeSource, destination] = process.argv.slice(2).map(item => path.resolve(item))
const skill = path.join('ppt-master', 'skills', 'ppt-master')
await cp(path.join(officeSource, skill), path.join(destination, skill), {
  recursive: true,
  filter: file => !['__pycache__', 'tests'].includes(path.basename(file)),
})
