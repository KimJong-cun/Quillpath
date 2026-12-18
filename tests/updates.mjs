import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {createUpdates} from '../desktop/updater.mjs'
const client=new EventEmitter()
let installs=0, checks=0
client.checkForUpdates=async()=>{checks++;return {isUpdateAvailable:true,updateInfo:{version:'1.1.0',releaseNotes:'修复'}}}
client.downloadUpdate=async()=>{client.emit('download-progress',{percent:45,bytesPerSecond:2000})}
client.quitAndInstall=()=>installs++
const states=[]
const run=createUpdates(client,'1.0.0',s=>states.push(s))
assert.equal(client.autoDownload,false)
assert.equal(client.autoInstallOnAppQuit,false)
await run('install')
assert.equal(installs,0)
await Promise.all([run('check'),run('check')])
assert.equal(checks,1)
assert.equal((await run('status')).notes,'修复')
assert.equal((await run('download')).phase,'ready')
assert.ok(states.some(s=>s.percent===45))
await run('install')
await run('install')
assert.equal(installs,1)
const retry=createUpdates(client,'1',()=>{})
client.checkForUpdates=async()=>{throw Error('offline')}
assert.equal((await retry('check')).phase,'error')
client.checkForUpdates=async()=>({isUpdateAvailable:false})
assert.equal((await retry('check')).phase,'latest')
console.log('update checks passed')
