export type ContextMessage = {role: 'system' | 'user' | 'assistant', content: string, pastedImages?: File[]}
export type ContextSummary = {through: number, text: string}

export function summaryMessage(text: string): ContextMessage {
  return {role: 'assistant', content: '先前会话摘要\n'+text}
}

export function estimateTextTokens(text: string) {
  let ascii = 0
  let other = 0
  for (const character of text) {
    if (character.charCodeAt(0) < 128) ascii++
    else other++
  }
  return Math.ceil(ascii / 4 + other)
}

export function estimateMessageTokens(messages: ContextMessage[]) {
  return messages.reduce((sum, message) => sum + 4 + estimateTextTokens(message.content)
    + 1000 * (message.pastedImages?.length ?? 0), 0)
}
