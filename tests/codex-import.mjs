import assert from 'node:assert/strict'
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
import {discoverCodexProvider} from '../desktop/codex-import.mjs'

const root = await mkdtemp(join(tmpdir(), 'eiagent-codex-import-'))
const home = join(root, 'codex')
const skill = join(home, 'skills', 'local-writing')
const endpoint = 'https://codex-import.example/v1'
const key = 'fixture-codex-key'
let app
try {
  await mkdir(skill, {recursive:true})
  const config = join(home, 'config.toml')
  const auth = join(home, 'auth.json')
  await writeFile(config, 'model = "builtin-model"\n', 'utf8')
  await writeFile(auth, JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:key}}),'utf8')
  assert.equal((await discoverCodexProvider(home,{})).key,undefined)
  await writeFile(auth, JSON.stringify({auth_mode:'apikey',OPENAI_API_KEY:key}),'utf8')
  assert.equal((await discoverCodexProvider(home,{})).key,key)
  await writeFile(config, `model_provider = "fixture"
[model_providers.fixture]
base_url = "${endpoint}"
experimental_bearer_token = "${key}"
`, 'utf8')
  assert.equal((await discoverCodexProvider(home,{})).key,key)
  await writeFile(join(home, 'config.toml'), `model_provider = "fixture"
model = "fixture-model"
[model_providers.fixture]
name = "本机测试供应商"
base_url = "${endpoint}"
env_key = "EIAGENT_CODEX_FIXTURE_KEY"
wire_api = "responses"
`, 'utf8')
  assert.equal((await discoverCodexProvider(home,{OPENAI_API_KEY:key})).key,undefined)
  await writeFile(join(skill, 'SKILL.md'), '---\nname: local-writing\ndescription: 论文写作\n---\n使用固定的论文检查流程。\n', 'utf8')
  const pluginSkill = join(home,'plugins','cache','fixture-market','fixture-plugin','1.0','skills','fixture-plugin-skill')
  await mkdir(pluginSkill,{recursive:true})
  await writeFile(join(pluginSkill,'SKILL.md'),'插件 Skill 测试。','utf8')
  app = await _electron.launch({
    args:['desktop/main.mjs', '--user-data-dir=' + join(root, 'app')],
    env:{...process.env,CODEX_HOME:home,EIAGENT_CODEX_FIXTURE_KEY:key},
    timeout:20_000,
  })
  const page = await app.firstWindow()
  await page.getByRole('button',{name:'配置模型'}).click()
  const settings = page.getByRole('dialog',{name:'设置',exact:true})
  await settings.getByRole('button',{name:'导入本机 Codex 供应商'}).click()
  await expect(settings.getByLabel('模型 ID',{exact:true})).toHaveValue('fixture-model')
  await expect(settings.getByLabel('API 基础地址')).toHaveValue(endpoint)
  await expect(settings.getByLabel('API 密钥',{exact:true})).toHaveValue('')
  await expect(settings.getByText('已识别本机 API 密钥')).toBeVisible()
  await settings.getByLabel('系统提示词').fill('使用中文回答。')
  const openSkills = () => settings.getByRole('button',{name:'Skills',exact:true}).click()
  const search = settings.getByRole('searchbox',{name:'搜索 Skill'})
  const localWriting = settings.getByRole('button',{name:/^local-writing/})
  const toggle = () => settings.getByRole('checkbox',{name:'在此供应商中启用 local-writing'})
  await openSkills()
  await expect(settings.getByRole('button',{name:/^fixture-plugin-skill/})).toBeVisible()
  await search.fill('missing-fixture')
  await expect(settings.getByText('没有匹配的 Skill。')).toBeVisible()
  await search.fill('LOCAL-WRITING')
  await search.press('Enter')
  await expect(settings).toBeVisible()
  await expect(settings.getByRole('button',{name:/^fixture-plugin-skill/})).toHaveCount(0)
  await localWriting.press('Enter')
  await expect(settings.getByText(/使用固定的论文检查流程/)).toBeVisible()
  await expect(toggle()).not.toBeChecked()
  await toggle().check()
  await expect(localWriting).toContainText('已启用')
  await search.fill('')
  await settings.getByRole('button',{name:/^fixture-plugin-skill/}).click()
  await settings.getByRole('checkbox',{name:'在此供应商中启用 fixture-plugin-skill'}).check()
  await settings.getByRole('button',{name:'模型供应商',exact:true}).click()
  await expect(settings.getByLabel('系统提示词')).toHaveValue('使用中文回答。')
  await openSkills()
  await settings.getByRole('button',{name:'保存并启用'}).click()
  await expect(settings.getByText('供应商已保存并启用')).toBeVisible()
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes(key))
  await settings.getByRole('button',{name:'关闭设置'}).click()
  const received = []
  await page.route(endpoint+'/chat/completions',async route=>{
    const request = route.request()
    received.push({authorization:request.headers().authorization,system:request.postDataJSON().messages.find(m=>m.role==='system'&&m.content.includes('使用中文回答。'))})
    await route.fulfill({json:{choices:[{message:{content:'导入测试通过'}}]}})
  })
  await page.getByLabel('消息',{exact:true}).fill('检查导入')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('导入测试通过',{exact:true})).toBeVisible()
  assert.equal(received[0].authorization,'Bearer '+key)
  assert.equal(received[0].system.role,'system')
  assert.match(received[0].system.content,/^使用中文回答。/)
  assert.doesNotMatch(received[0].system.content,/使用固定的论文检查流程。|插件 Skill 测试/)
  assert.match(received[0].system.content,/论文写作/)
  assert.match(received[0].system.content,/fixture-plugin-skill/)
  await rm(join(skill,'SKILL.md'))
  await page.reload()
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await openSkills()
  await localWriting.click()
  await expect(toggle()).toBeChecked()
  await expect(settings.getByText(/使用固定的论文检查流程/)).toBeVisible()
  await toggle().uncheck()
  await settings.getByRole('button',{name:'保存并启用'}).click()
  await expect(settings).toHaveCount(0)
  await page.getByLabel('消息',{exact:true}).fill('检查停用')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByText('导入测试通过',{exact:true})).toHaveCount(2)
  assert.match(received[1].system.content,/fixture-plugin-skill/)
  assert.doesNotMatch(received[1].system.content,/local-writing|插件 Skill 测试/)
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await settings.getByRole('button',{name:'导入本机 Codex 供应商'}).click()
  await expect(settings.getByText('已识别本机 API 密钥')).toBeVisible()
  await settings.getByLabel('API 基础地址').fill('https://different.example/v1')
  await settings.getByRole('button',{name:'测试对话'}).click()
  await expect(settings.getByRole('alert')).toContainText('请填写模型 ID 和 API 密钥')
  console.log('Local Codex provider and Skill import passed')
} finally {
  try {await app?.close()} finally {await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
}
