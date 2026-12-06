import assert from 'node:assert/strict'
import { test } from 'node:test'
import { organizePapers } from './literature.ts'

test('按 DOI 去重，保留第一次出现的记录', () => {
  const first = { title: '样例 A', doi: '10.0000/demo-a', year: 2024 }
  const duplicate = { title: '样例 A 的重复记录', doi: ' 10.0000/DEMO-A ', year: 2024 }
  const second = { title: '样例 B', doi: '10.0000/demo-b', year: 2025 }

  assert.deepEqual(organizePapers([first, duplicate, second]), {
    papersWithDoi: [first, second],
    papersWithoutDoi: [],
  })
})

test('缺 DOI 和空白 DOI 的记录都单独保留', () => {
  const first = { title: '样例 C', year: 2024 }
  const second = { title: '样例 D', doi: '   ', year: 2025 }

  assert.deepEqual(organizePapers([first, second]), {
    papersWithDoi: [],
    papersWithoutDoi: [first, second],
  })
})
