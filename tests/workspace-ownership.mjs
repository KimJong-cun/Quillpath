import assert from 'node:assert/strict'
import {ownerOf, reusable} from '../src/taskOwnership.ts'

assert.equal(ownerOf({projectId:'unassigned'}),'temporary')
const legacy = {name:'旧记录', draft:'', messages:[{replyWorkspace:'A', attachments:[0]}]}
assert.equal(ownerOf(legacy), 'A')
assert.equal(ownerOf({...legacy, messages:[]}), 'temporary')
assert.equal(ownerOf({...legacy, messages:[...legacy.messages, {workspaceOutputs:[{workspace:'B', path:'x'}]}]}), 'temporary')
assert.equal(ownerOf({...legacy, projectId:'temporary'}), 'temporary')
assert.equal(ownerOf({...legacy, projectId:ownerOf(legacy)}), 'A')
assert.deepEqual(legacy.messages[0].attachments,[0])
assert.equal(reusable({...legacy,messages:[],draft:'草稿'}), false)
assert.equal(reusable({...legacy,messages:[],draftImages:[{}]}), false)
assert.equal(reusable({...legacy,messages:[]}), true)
console.log('PASS ownership, ambiguous history, attachment, reuse')
