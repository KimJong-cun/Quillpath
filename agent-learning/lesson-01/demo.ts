import { organizePapers, type Paper } from './literature.ts'

const topic = '基于 YOLO 的火灾烟雾检测'
const samplePapers: Paper[] = [
  { title: '样例 A：烟雾检测', doi: '10.0000/demo-a', year: 2024 },
  { title: '样例 A：重复记录', doi: ' 10.0000/DEMO-A ', year: 2024 },
  { title: '样例 B：火焰检测', doi: '10.0000/demo-b', year: 2025 },
  { title: '样例 C：早期告警', year: 2025 },
]

const { papersWithDoi, papersWithoutDoi } = organizePapers(samplePapers)

console.log('研究主题', topic)
console.log('有 DOI 的记录')
console.table(papersWithDoi)
console.log('缺 DOI 的记录')
console.table(papersWithoutDoi)
