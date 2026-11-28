import prisma from '../db/prisma.js'
import { getCompanionPreferences } from './companionService.js'
import { generatePatientInteractionReply } from './aiService.js'
import { buildGameConversationContext } from './gameConversationContext.js'
import {
  createPatientInteractionInput,
  sessionConversationMemoryOutputSchema,
} from '../validation/aiSchemas.js'

const ACTIVE_SESSION = 'ACTIVE'
const MAX_RECENT_TURNS = 10
const generations = new Map()

export async function cancelSessionInteraction(user, sessionId, clientRequestId) {
  assertPatient(user)
  const session = await prisma.trainingSession.findFirst({ where: { id: sessionId, userId: user.id } })
  if (!session) throw new AiInteractionError(404, 'SESSION_NOT_FOUND', '会话不存在')
  await prisma.$transaction(async tx => {
    const existing = await tx.aiInteraction.findUnique({ where: { sessionId_clientRequestId: { sessionId, clientRequestId } } })
    if (!existing) await tx.aiInteraction.create({ data: { sessionId, clientRequestId, status: 'CANCELLED', context: 'CHAT', trigger: 'USER_MESSAGE' } })
    else await tx.aiInteraction.updateMany({ where: { id: existing.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED' } })
  })
  generations.get(`${sessionId}:${clientRequestId}`)?.abort()
}

export class AiInteractionError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function json(value) {
  return value === undefined ? null : JSON.stringify(value)
}

function parseJson(value, fallback = null) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function parsePreviousSessionMemory(value) {
  const parsed = sessionConversationMemoryOutputSchema.safeParse(parseJson(value, null))
  return parsed.success ? parsed.data : null
}

function assertPatient(user) {
  if (user.role !== 'PATIENT') {
    throw new AiInteractionError(403, 'PATIENT_ROLE_REQUIRED', '仅患者可以进行训练互动')
  }
}

function assertActiveSession(session) {
  if (!session) {
    throw new AiInteractionError(404, 'SESSION_NOT_FOUND', '训练会话不存在')
  }
  if (session.status !== ACTIVE_SESSION) {
    throw new AiInteractionError(409, 'SESSION_NOT_ACTIVE', '训练会话已经结束，不能继续互动')
  }
}

function serializeInteraction(interaction) {
  const result = parseJson(interaction.resultJson, null)
  return {
    id: interaction.id,
    status: interaction.status,
    reply: result?.reply ?? null,
    emotion: result?.emotion ?? null,
    output: result,
    provider: interaction.provider,
    model: interaction.model,
    prompt: {
      id: 'patient-interaction',
      version: interaction.promptVersion,
    },
    promptVersion: interaction.promptVersion,
  }
}

async function assertGameRun(sessionId, gameRunId) {
  if (!gameRunId) return
  const gameRun = await prisma.gameRun.findFirst({
    where: { id: gameRunId, sessionId },
    select: { id: true },
  })
  if (!gameRun) {
    throw new AiInteractionError(400, 'INVALID_GAME_RUN', '游戏轮次不属于该训练会话')
  }
}

async function createConversationTurn(tx, sessionId, data) {
  const updated = await tx.trainingSession.update({
    where: { id: sessionId },
    data: { nextConversationSequence: { increment: 1 } },
    select: { nextConversationSequence: true },
  })
  return tx.conversationTurn.create({
    data: {
      sessionId,
      sequence: updated.nextConversationSequence - 1,
      ...data,
    },
  })
}

async function getRecentConversation(sessionId) {
  const turns = await prisma.conversationTurn.findMany({
    where: { sessionId },
    orderBy: { sequence: 'desc' },
    take: MAX_RECENT_TURNS,
    select: { role: true, content: true, context: true },
  })

  return turns.reverse().map((turn) => ({
    role: turn.role === 'USER' ? 'user' : 'assistant',
    content: turn.content,
    context: turn.context,
  }))
}

export async function createSessionInteraction(user, sessionId, input) {
  assertPatient(user)
  const session = await prisma.trainingSession.findFirst({ where: { id: sessionId, userId: user.id } })
  if (!session) throw new AiInteractionError(404, 'SESSION_NOT_FOUND', '训练会话不存在')

  const existing = await prisma.aiInteraction.findUnique({
    where: {
      sessionId_clientRequestId: {
        sessionId,
        clientRequestId: input.clientRequestId,
      },
    },
  })
  if (existing?.status === 'READY') return serializeInteraction(existing)
  if (existing && !(existing.status === 'FAILED' && input.retryFailed)) {
    throw new AiInteractionError(
      409,
      'AI_INTERACTION_NOT_READY',
      '该互动请求正在处理或已失败，请使用新的请求 ID 重试',
    )
  }

  assertActiveSession(session)
  await assertGameRun(sessionId, input.gameRunId)
  let gameState = null
  if (input.context !== 'CHAT') {
    if (!input.gameRunId) throw new AiInteractionError(400, 'GAME_RUN_REQUIRED', '请先开始游戏再提问')
    const run = await prisma.gameRun.findFirst({ where: { id: input.gameRunId, sessionId } })
    const question = input.questionId ? await prisma.gameRunQuestion.findFirst({
      where: { id: input.questionId, gameRunId: run.id },
    }) : null
    if (input.questionId && !question) throw new AiInteractionError(400, 'INVALID_QUESTION', '题目不属于当前游戏')
    try {
      gameState = buildGameConversationContext(run, question, input.context)
    } catch {
      throw new AiInteractionError(400, 'INVALID_GAME_CONTEXT', '游戏场景不匹配')
    }
  }

  const interaction = await prisma.$transaction(async (tx) => {
    const busy = await tx.aiInteraction.findFirst({ where: { sessionId, status: 'PENDING', clientRequestId: { not: input.clientRequestId } } })
    if (busy && Date.now() - busy.updatedAt.getTime() < 90000) throw new AiInteractionError(409, 'SESSION_BUSY', '另一轮回复正在生成，请稍后继续')
    if (busy) {
      await tx.aiInteraction.update({ where: { id: busy.id }, data: { status: 'CANCELLED', errorMessage: '生成已超时，请重新发言' } })
      generations.get(`${sessionId}:${busy.clientRequestId}`)?.abort()
    }
    if (existing && input.retryFailed) {
      const claimed = await tx.aiInteraction.updateMany({ where: { id: existing.id, status: 'FAILED' }, data: { status: 'PENDING', errorMessage: null } })
      if (!claimed.count) throw new AiInteractionError(409, 'AI_INTERACTION_NOT_READY', '该请求正在重试')
      return tx.aiInteraction.findUniqueOrThrow({ where: { id: existing.id } })
    }
    const created = await tx.aiInteraction.create({
      data: {
        sessionId,
        clientRequestId: input.clientRequestId,
        gameRunId: input.gameRunId,
        trigger: input.trigger,
        context: input.context,
        requestJson: json({
          schemaVersion: 'ai-interaction-request.v1',
          clientRequestId: input.clientRequestId,
          trigger: input.trigger,
          context: input.context,
          gameRunId: input.gameRunId ?? null,
          userText: input.userText ?? null,
          inputMethod: input.inputMethod,
          gameState: input.gameState ?? null,
        }),
      },
    })

    if (!input.userText) return created

    const userTurn = await createConversationTurn(tx, sessionId, {
      role: 'USER',
      context: input.context,
      content: input.userText,
      inputMethod: input.inputMethod,
      isUserInitiated: input.context === 'CHAT',
      metadataJson: json({ aiInteractionId: created.id, trigger: input.trigger }),
    })
    return tx.aiInteraction.update({
      where: { id: created.id },
      data: { userTurnId: userTurn.id },
    })
  })

  const controller = new AbortController()
  const generationKey = `${sessionId}:${input.clientRequestId}`
  generations.set(generationKey, controller)
  try {
    const generationStartedAt = Date.now()
    const preferences = await getCompanionPreferences(user.id)
    const llmInput = createPatientInteractionInput({
      trigger: input.trigger,
      context: input.context,
      gameState,
      gameRunId: input.gameRunId,
      userText: input.userText,
      inputMethod: input.inputMethod,
      previousSessionMemory:
        preferences.memoryEnabled && session.rememberConversation && session.nextConversationSequence === 1
          ? parsePreviousSessionMemory(session.previousConversationMemoryJson)
          : null,
      recentConversation: await getRecentConversation(sessionId),
      physiologicalContext: input.physiologicalContext ?? null,
      patientPreferences: { preferredName: preferences.preferredName, communicationNotes: preferences.communicationNotes },
      device: input.device ?? 'PHONE',
    })
    const generated = await generatePatientInteractionReply(llmInput, { signal: controller.signal })
    await prisma.aiInteraction.updateMany({
      where: { id: interaction.id, status: 'PENDING' },
      data: {
        requestJson: json({
          ...llmInput,
          prompt: generated.prompt,
        }),
      },
    })
    const completed = await prisma.$transaction(async (tx) => {
      const claim = await tx.aiInteraction.updateMany({ where: { id: interaction.id, status: 'PENDING' }, data: { status: 'COMPLETING' } })
      if (!claim.count) throw new AiInteractionError(409, 'INTERACTION_CANCELLED', '本轮回复已停止')
      const activeSession = await tx.trainingSession.findFirst({
        where: { id: sessionId, userId: user.id },
      })
      assertActiveSession(activeSession)
      const assistantTurn = await createConversationTurn(tx, sessionId, {
        role: 'ASSISTANT',
        context: input.context,
        content: generated.output.reply,
        inputMethod: 'SYSTEM',
        responseLatencyMs: Date.now() - generationStartedAt,
        isUserInitiated: false,
        metadataJson: json({
          aiInteractionId: interaction.id,
          emotion: generated.output.emotion,
          trigger: input.trigger,
        }),
      })
      return tx.aiInteraction.update({
        where: { id: interaction.id },
        data: {
          status: 'READY',
          provider: generated.provider,
          model: generated.model,
          promptVersion: generated.prompt.version,
          resultJson: json(generated.output),
          assistantTurnId: assistantTurn.id,
          errorMessage: null,
        },
      })
    })
    return serializeInteraction(completed)
  } catch (error) {
    await prisma.aiInteraction.updateMany({
      where: { id: interaction.id, status: 'PENDING' },
      data: {
        status: 'FAILED',
        errorMessage: '互动回复生成失败，请稍后重试',
      },
    })
    if (error instanceof AiInteractionError) throw error
    if (error.code === 'AI_NOT_CONFIGURED') throw new AiInteractionError(error.status, error.code, error.message)
    throw new AiInteractionError(502, 'AI_INTERACTION_FAILED', '互动回复生成失败，请稍后重试')
  } finally {
    if (generations.get(generationKey) === controller) generations.delete(generationKey)
  }
}
