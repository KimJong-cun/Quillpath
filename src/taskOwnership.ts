import type {Task} from './desktopStorage'

export function ownerOf(task:Task):string {
  if(task.projectId)return task.projectId==='unassigned'?'temporary':task.projectId
  const roots=new Set<string>()
  for(const work of [task.document,...task.document?.other??[]]){
    if(work?.source?.workspace)roots.add(work.source.workspace)
  }
  for(const message of task.messages){
    for(const image of message.images??[])if(image.workspace)roots.add(image.workspace)
    if(message.replyWorkspace)roots.add(message.replyWorkspace)
    for(const output of message.workspaceOutputs??[])roots.add(output.workspace)
  }
  return roots.size===1?[...roots][0]:'temporary'
}

export function reusable(task:Task){
  return !task.pinned&&!task.completed&&!task.archived&&!task.named&&!task.draft&&!task.draftImages?.length&&!task.document&&!task.messages.length
}
