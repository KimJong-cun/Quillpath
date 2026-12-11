import {stat} from 'node:fs/promises'
import {delimiter, isAbsolute, join, resolve} from 'node:path'
import {homedir} from 'node:os'
import {parse} from 'smol-toml'
import {codexSkillRoots, discoverSkills, localText} from './codex-import.mjs'

const configLimit = 1024 * 1024

async function configFile(file, decode, warnings, label) {
  try {
    return decode(await localText(file, configLimit))
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') warnings.push(`无法读取${label}配置。`)
    return undefined
  }
}

async function executable(command) {
  if (typeof command !== 'string' || !command.trim()) return undefined
  if (isAbsolute(command)) return command
  if (!/^[\w.-]+$/.test(command)) return undefined
  const names = process.platform === 'win32' && !command.includes('.') ? [command+'.exe',command+'.cmd'] : [command]
  for (const directory of (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
    for (const name of names) {
      const path = join(directory, name)
      if ((await stat(path).catch(()=>undefined))?.isFile()) return path
    }
  }
}

export async function localImageConfig(workspace, skillLimit) {
  const home = homedir()
  const codex = resolve(process.env.CODEX_HOME || join(home,'.codex'))
  const claude = resolve(process.env.CLAUDE_CONFIG_DIR || join(home,'.claude'))
  const warnings = []
  const skillSources = [
    ['Codex', await codexSkillRoots(home,codex)],
    ['Claude Code', [join(claude,'skills')]],
  ]
  if (workspace) skillSources.push(
    ['Codex（工作区）',[join(workspace,'.agents','skills'),join(workspace,'.codex','skills')]],
    ['Claude Code（工作区）',[join(workspace,'.claude','skills')]],
  )
  const skills = (await Promise.all(skillSources.map(async ([source, roots])=>
    (await discoverSkills(roots,skillLimit)).map(skill=>({...skill, source}))))).flat()
  const [codexConfig, claudeConfig, projectConfig, codexProjectConfig] = await Promise.all([
    configFile(join(codex,'config.toml'),parse,warnings,' Codex '),
    configFile(process.env.CLAUDE_CONFIG_DIR ? join(claude,'.claude.json') : join(home,'.claude.json'),JSON.parse,warnings,' Claude Code '),
    workspace && configFile(join(workspace,'.mcp.json'),JSON.parse,warnings,'工作区 .mcp.json '),
    workspace && configFile(join(workspace,'.codex','config.toml'),parse,warnings,'工作区 Codex '),
  ])
  const sources = [
    ['Codex',codexConfig?.mcp_servers],
    ['Codex（工作区）',codexProjectConfig?.mcp_servers],
    ['Claude Code',claudeConfig?.mcpServers],
    ['Claude Code（工作区）',projectConfig?.mcpServers],
    ['Claude Code（本地项目）',workspace && claudeConfig?.projects?.[workspace]?.mcpServers],
  ]
  const servers = []
  for (const [source, entries] of sources) {
    for (const [name, config] of Object.entries(entries ?? {})) {
      if (!config || config.enabled === false) continue
      if (typeof config.url === 'string' && (!config.type || config.type === 'http')) {
        if (!/\$\{/.test(config.url)) servers.push({name,source,server:{transport:'http',url:config.url}})
      } else if (!config.type || config.type === 'stdio') {
        const command = await executable(config.command)
        if (command && (config.args === undefined || Array.isArray(config.args) && config.args.every(arg=>typeof arg === 'string'))) {
          const inherited = Array.isArray(config.env_vars) ? config.env_vars.filter(
            key=>typeof key==='string' && Object.hasOwn(process.env,key) && process.env[key]!==undefined) : []
          const env = {...Object.fromEntries(inherited.map(key=>[key,process.env[key]])),...config.env}
          servers.push({name,source,server:{transport:'stdio',command,args:config.args ?? []},env})
        }
      }
    }
  }
  return {skills,servers,warnings}
}

export function redactImageSkill(text) {
  return text.replace(/^.*\b(?:[\w-]*(?:api[_-]?key|token|secret|password)|credential)\s*[:=]\s*[`'"]?\S+.*$/gim,'')
    .replace(/\bsk-[\w-]{8,}\b/g,'[已移除密钥]')
}
