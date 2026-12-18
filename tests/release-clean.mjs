import assert from 'node:assert/strict'
import {checkFile} from '../scripts/release-clean.mjs'
for(const name of ['desktop/.env','dist/tests/sample.js','dist/mock.json','desktop/test.mjs','dist/assets/sample.png','dist/data.csv','dist/Cache/a','dist/Local Storage/db','dist/test.docx','dist/trace.log','app/History','dist/data.sqlite','dist/a.js.map','dist/截图.png.bak']){
  assert.throws(()=>checkFile(name,Buffer.alloc(0)),name)
}
for(const value of ['C:\\Users\\tester\\Desktop','desktop-test-secret','sk-'+'x'.repeat(40),'ghp_'+'x'.repeat(36)]){
  assert.throws(()=>checkFile('dist/app.js',Buffer.from(value)))
}
checkFile('dist/assets/app.js',Buffer.from('Quillpath'))
console.log('release filter tests passed')
