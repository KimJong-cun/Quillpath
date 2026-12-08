import {join} from 'node:path'
import {Annotation, Command, END, START, StateGraph, interrupt} from '@langchain/langgraph'
import {SqliteSaver} from '@langchain/langgraph-checkpoint-sqlite'

const approvalState = Annotation.Root({
  checkpoint: Annotation(),
  decision: Annotation(),
})
const isId = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)

export function registerWordApproval(ipc, checkSender, dataDirectory) {
  let checkpointer, graph
  const operations = new Map()
  function handle(action, handler) {
    ipc.handle('word-approval:' + action, (event, task, ...args) => {
      checkSender(event)
      if (!isId(task)) throw Error('无效的任务 ID')
      const config = {configurable: {thread_id: task}, durability: 'sync'}
      const result = (operations.get(task) ?? Promise.resolve()).catch(() => {}).then(async () => {
        if (!graph) {
          checkpointer = SqliteSaver.fromConnString(join(dataDirectory, 'word-approvals.sqlite'))
          graph = new StateGraph(approvalState)
            .addNode('approve', state => ({decision: interrupt(state.checkpoint.id)}))
            .addEdge(START, 'approve').addEdge('approve', END).compile({checkpointer})
        }
        return handler(config, ...args)
      })
      operations.set(task, result)
      return result.finally(() => { if (operations.get(task) === result) operations.delete(task) })
    })
  }
  async function read(config) {
    const state = await graph.getState(config)
    const {checkpoint, decision} = state.values
    if (!checkpoint) return null
    return {checkpoint, decision: typeof decision === 'boolean' ? decision : null}
  }
  handle('read', read)
  handle('save', async (config, checkpoint) => {
    if (!isId(checkpoint?.id) || !Number.isSafeInteger(checkpoint.position) || checkpoint.position < 1
      || checkpoint.cursor?.calls?.[checkpoint.cursor.index]?.function?.name !== 'write_document') {
      throw Error('无效的 Word 审批检查点')
    }
    // A thread only needs its latest outstanding approval.
    const previous = await read(config)
    if (previous?.checkpoint.id === checkpoint.id) return
    if (previous) await checkpointer.deleteThread(config.configurable.thread_id)
    const result = await graph.invoke({checkpoint, decision: null}, config)
    if (!result.__interrupt__?.some(entry => entry.value === checkpoint.id)) throw Error('未能保存 Word 审批')
  })
  handle('decide', async (config, id, decision) => {
    const current = await read(config)
    if (!current || current.checkpoint.id !== id || typeof decision !== 'boolean') throw Error('Word 审批已变更')
    if (current.decision !== null) return current.decision
    return (await graph.invoke(new Command({resume: decision}), config)).decision
  })
  handle('clear', async (config, id) => {
    const current = await read(config)
    if (current && (id === undefined || current.checkpoint.id === id)) {
      await checkpointer.deleteThread(config.configurable.thread_id)
    }
  })
}
