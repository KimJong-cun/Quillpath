import {lstat, readdir, readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {parse} from 'smol-toml'

const configLimit = 1024 * 1024
const skillLimit = 64 * 1024

export async function localText(file, limit) {
  const stat = await lstat(file)
  if (!stat.isFile() || stat.size > limit) throw Error('本机配置或 Skill 文件不可读取，或超过大小限制。')
  const contents = await readFile(file)
  if (contents.length > limit) throw Error('本机文件超过大小限制。')
  return contents.toString('utf8').replace(/^\uFEFF/, '')
}

async function directories(directory) {
  try {
    return (await readdir(directory, {withFileTypes:true}))
      .filter(entry => entry.isDirectory() && !entry.isSymbolicLink())
      .map(entry => join(directory, entry.name)).sort()
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return []
    throw error
  }
}

async function savedOpenAIKey(codexHome) {
  try {
    const auth = JSON.parse(await localText(join(codexHome,'auth.json'),configLimit))
    if (auth?.auth_mode !== 'apikey' && (auth?.auth_mode || auth?.tokens)) return undefined
    return typeof auth?.OPENAI_API_KEY === 'string' ? auth.OPENAI_API_KEY.trim() : undefined
  } catch {
    return undefined
  }
}

export async function discoverCodexProvider(codexHome, env = process.env) {
  let config
  try {
    config = parse(await localText(join(codexHome, 'config.toml'), configLimit))
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('未找到本机 Codex config.toml。')
    throw Error('无法读取本机 Codex 配置，请检查 config.toml。')
  }
  const id = typeof config.model_provider === 'string' ? config.model_provider : 'openai'
  const builtin = id === 'openai'
  const provider = builtin ? {} : Object.hasOwn(config.model_providers??{}, id) ? config.model_providers[id] : undefined
  if (!provider || typeof provider !== 'object') throw Error('Codex 当前供应商缺少可导入的配置。')
  const address = builtin ? 'https://api.openai.com/v1' : provider.base_url
  if (typeof address !== 'string') throw Error('Codex 当前供应商未配置可导入的 API 基础地址。')
  let url
  try {url = new URL(address)} catch {throw Error('Codex 当前供应商的 API 地址无效。')}
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if (!(url.protocol === 'https:' || local && url.protocol === 'http:') ||
      url.username || url.password || url.search || url.hash) throw Error('Codex API 地址需要 HTTPS，本机服务可使用 HTTP。')
  const variable = provider.env_key
  const configuredKey = typeof variable === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(variable) && Object.hasOwn(env,variable)
    ? env[variable]?.trim() : undefined
  const inlineKey = typeof provider.experimental_bearer_token === 'string' ? provider.experimental_bearer_token.trim() : undefined
  const key = builtin
    ? env.CODEX_API_KEY?.trim() || env.OPENAI_API_KEY?.trim() || await savedOpenAIKey(codexHome)
    : configuredKey || inlineKey
  return {
    name: typeof provider.name === 'string' && provider.name.trim() ? provider.name.trim() : builtin ? 'OpenAI' : id,
    base: url.href.replace(/\/+$/, ''),
    model: typeof config.model === 'string' ? config.model.trim() : '',
    responses: provider.wire_api === 'responses',
    key,
  }
}

export async function codexSkillRoots(userHome, codexHome) {
  const roots = [join(userHome, '.agents', 'skills'), join(codexHome,'skills'), join(codexHome,'skills','.system')]
  for (const market of await directories(join(codexHome,'plugins','cache'))) {
    for (const plugin of await directories(market)) {
      for (const version of (await directories(plugin)).reverse()) roots.push(join(version,'skills'))
    }
  }
  return roots
}

export async function discoverSkills(roots, limit = skillLimit) {
  const names = new Set()
  const found = []
  for (const root of roots) {
    for (const folder of await directories(root)) {
      const file = join(folder, 'SKILL.md')
      try {
        const stat = await lstat(file)
        if (!stat.isFile() || stat.size > limit) continue
      } catch (error) {
        if (error.code === 'ENOENT') continue
        throw error
      }
      const name = folder.slice(root.length + 1)
      if (names.has(name)) continue
      names.add(name)
      found.push({name,file})
    }
  }
  return found.sort((left,right)=>left.name.localeCompare(right.name))
}

export async function skillResource(roots,skill,resource){
  const item=(await discoverSkills(roots)).find(s=>s.name===skill.name)
  if(!item|| (await localText(item.file,skillLimit)).trim()!==skill.text.trim())throw Error('本地 Skill 缺失或已更改，请重新导入')
  const parts=typeof resource==='string'?resource.split('/'):[]
  if(!['references','resources','assets','templates','scripts'].includes(parts[0])||
     !parts.every(p=>p&&!p.startsWith('.')&&!/[\\:\x00-\x1f]|[. ]$/.test(p))||
     !/\.(md|txt|json|ya?ml|csv|tex|py|js|mjs|ts)$/i.test(resource))throw Error('无效 Skill 资源路径')
  let current=resolve(item.file,'..')
  for(const part of parts){
    current=join(current,part)
    const info=await lstat(current).catch(()=>null)
    if(!info||info.isSymbolicLink())throw Error('缺少或禁止读取关联资源：'+resource)
  }
  return localText(current,skillLimit)
}

export function registerCodexImport(ipc, checkSender, sealKey) {
  const userHome = homedir()
  const codexHome = resolve(process.env.CODEX_HOME || join(userHome, '.codex'))
  let skills = []
  ipc.handle('codex:provider', async event => {
    checkSender(event)
    const {key, ...provider} = await discoverCodexProvider(codexHome)
    return {...provider, encryptedKey:key ? sealKey(event,key) : undefined}
  })
  ipc.handle('codex:skills', async event => {
    checkSender(event)
    skills = await discoverSkills(await codexSkillRoots(userHome,codexHome))
    return skills.map(({name},id)=>({name,id}))
  })
  ipc.handle('codex:resource',async(event,skill,resource)=>{
    checkSender(event)
    return skillResource(await codexSkillRoots(userHome,codexHome),skill,resource)
  })
  ipc.handle('codex:skill', async (event, id) => {
    checkSender(event)
    if (!Number.isSafeInteger(id) || !skills[id]) throw Error('请重新扫描本机 Skill。')
    return localText(skills[id].file,skillLimit)
  })
}
