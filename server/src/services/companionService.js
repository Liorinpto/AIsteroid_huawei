import prisma from '../db/prisma.js'

export async function getCompanionPreferences(userId) {
  return await prisma.companionPreferences.findUnique({ where: { userId } }) ?? {
    memoryEnabled: true, preferredName: '', communicationNotes: '',
  }
}

// Explicit continuation copies recent turns, never grants one device another device's credential.
export async function continuationMemory(userId, sessionId) {
  const preferences = await getCompanionPreferences(userId)
  if (!preferences.memoryEnabled) throw Object.assign(new Error('已关闭跨会话记忆，无法接续历史话题'), { status: 409, code: 'MEMORY_DISABLED' })
  const session = await prisma.trainingSession.findFirst({ where: { id: sessionId, userId, rememberConversation: true },
    include: { conversationTurns: { orderBy: { sequence: 'desc' }, take: 6 } } })
  if (!session) throw Object.assign(new Error('该话题不可接续或已关闭记忆'), { status: 404, code: 'CONTINUATION_NOT_FOUND' })
  const summary = session.conversationTurns.reverse().map(t => `${t.role === 'USER' ? '患者' : '小星'}：${t.content}`).join('\n').slice(-950)
  return JSON.stringify({ schemaVersion: 'session-conversation-memory-output.v1', summary: summary || '暂无历史发言', continuityNotes: [] })
}

export async function forgetMemories(userId) {
  await prisma.$transaction(async tx => {
    // In-flight generations cannot become future memory after deletion.
    await tx.trainingSession.updateMany({ where: { userId }, data: { previousConversationMemoryJson: null, rememberConversation: false } })
    await tx.sessionConversationMemory.deleteMany({ where: { session: { userId } } })
    await tx.companionPreferences.upsert({ where: { userId }, create: { userId, preferredName: '', communicationNotes: '' },
      update: { preferredName: '', communicationNotes: '' } })
  })
}
