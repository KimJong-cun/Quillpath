import {existsSync} from 'node:fs'
import {join} from 'node:path'

const resources = process.resourcesPath && join(process.resourcesPath, 'eiagent-runtime')
export const packagedRuntime = resources && existsSync(join(resources, 'python', 'python.exe')) ? resources : undefined
